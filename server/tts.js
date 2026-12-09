// Cloud TTS (ElevenLabs or OpenAI) with an on-disk cache in server/cache/.
// Used by POST /api/tts and by scripts/gen-voice.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CACHE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cache');

// ElevenLabs: lower stability = more expressive / unstable delivery.
const ELEVEN_SETTINGS = {
  sweet: { stability: 0.6, similarity_boost: 0.8, style: 0.35 },
  sad: { stability: 0.35, similarity_boost: 0.8, style: 0.6 },
  angry: { stability: 0.25, similarity_boost: 0.75, style: 0.8 },
  desperate: { stability: 0.2, similarity_boost: 0.75, style: 0.9 },
  sarcastic: { stability: 0.45, similarity_boost: 0.8, style: 0.6 },
  smug: { stability: 0.5, similarity_boost: 0.8, style: 0.55 },
};

// OpenAI gpt-4o-mini-tts takes free-form tone instructions.
const BASE_TONE = 'young woman, neutral American accent, natural and conversational, like a dramatic ex in a comedy';
const OPENAI_TONE = {
  sweet: `${BASE_TONE}; sweet, warm, a little breathy and lovey-dovey`,
  sad: `${BASE_TONE}; sad, sniffling, voice cracking slightly, slow`,
  angry: `${BASE_TONE}; angry, sharp, exasperated, slightly fast`,
  desperate: `${BASE_TONE}; sniffling, whiny, desperate, pleading, close to tears, slightly sarcastic`,
  sarcastic: `${BASE_TONE}; dry, sarcastic, eye-rolling, deadpan pauses`,
  smug: `${BASE_TONE}; smug, teasing, playful, a little laugh in the voice`,
};

// Groq Orpheus: emotion comes from inline vocal cues in the text itself.
// Sound effects the client would otherwise play around a line (sob, sigh…)
// become real cues spoken by the voice.
const groqKey = () => process.env.GROQ_API_KEY || (/groq\.com/.test(process.env.LLM_BASE_URL || '') ? process.env.LLM_API_KEY : '');
// Two kinds of cue, both checked by generating clips and transcribing them
// with Whisper (neither gets read out as words):
//   [direction] changes the whole delivery ([angry] came out ~30% faster, [sad] slower and softer)
//   <sound>     a non-verbal sound performed in the voice (<chuckle> adds a real laugh)
const ORPHEUS_CUE = { sob: '<cry>', sniffle: '<sniffle>', sigh: '<sigh>', 'short-laugh': '<chuckle>' };
const ORPHEUS_DIRECTION = { sad: '[sad]', desperate: '[crying]', angry: '[angry]', sarcastic: '[sarcastic]', smug: '[sarcastic]', sweet: '' };

function orpheusText(text, emotion, cues = {}) {
  const direction = ORPHEUS_DIRECTION[emotion] || '';
  const before = ORPHEUS_CUE[cues.before] || '';
  const after = ORPHEUS_CUE[cues.after] || '';
  return `${direction} ${before} ${text} ${after}`.replace(/\s+/g, ' ').trim();
}

// Free tier: ~100 lines/day. When Groq says no, stop asking until the window
// resets so the app falls back to the browser voice instantly.
let groqBlockedUntil = 0;
function parseReset(s) {
  const m = String(s || '').match(/(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?/);
  if (!m) return 60;
  return (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)) || 60;
}

export function ttsProvider() {
  const p = (process.env.TTS_PROVIDER || 'none').toLowerCase();
  if (p === 'groq' && groqKey()) return 'groq';
  if (p === 'elevenlabs' && process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID) return 'elevenlabs';
  if (p === 'openai' && process.env.OPENAI_API_KEY) return 'openai';
  return 'none';
}

/** Whether the provider speaks emotion cues itself (so the client skips its sound effects). */
export const ttsSpeaksCues = () => ttsProvider() === 'groq';
export const ttsMime = () => (ttsProvider() === 'groq' ? 'audio/wav' : 'audio/mpeg');
const ttsExt = () => (ttsProvider() === 'groq' ? 'wav' : 'mp3');

function cacheKey(provider, text, emotion) {
  const voice = { elevenlabs: process.env.ELEVENLABS_VOICE_ID, openai: process.env.OPENAI_TTS_VOICE, groq: process.env.GROQ_TTS_VOICE }[provider];
  return crypto.createHash('sha1').update(`${provider}|${voice}|${emotion}|${text}`).digest('hex');
}

async function groq(text, emotion, signal, cues) {
  if (Date.now() < groqBlockedUntil) throw new Error(`groq tts rate-limited for ${Math.ceil((groqBlockedUntil - Date.now()) / 60000)} more min`);
  const res = await fetch('https://api.groq.com/openai/v1/audio/speech', {
    method: 'POST',
    signal,
    headers: { Authorization: `Bearer ${groqKey()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.GROQ_TTS_MODEL || 'canopylabs/orpheus-v1-english',
      voice: process.env.GROQ_TTS_VOICE || 'hannah',
      input: orpheusText(text, emotion, cues),
      response_format: 'wav',
    }),
  });
  if (res.status === 429) {
    const daily = res.headers.get('x-ratelimit-remaining-requests') === '0';
    const wait = parseReset(daily ? res.headers.get('x-ratelimit-reset-requests') : res.headers.get('retry-after') || res.headers.get('x-ratelimit-reset-tokens'));
    groqBlockedUntil = Date.now() + wait * 1000;
    throw new Error(`groq tts rate limit (${daily ? 'daily' : 'per-minute'}), pausing ${Math.ceil(wait / 60)} min`);
  }
  if (!res.ok) throw new Error(`groq tts ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return Buffer.from(await res.arrayBuffer());
}

async function elevenlabs(text, emotion, signal) {
  const id = process.env.ELEVENLABS_VOICE_ID;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${id}?output_format=mp3_44100_128`, {
    method: 'POST',
    signal,
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({
      text,
      model_id: process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2',
      voice_settings: { ...(ELEVEN_SETTINGS[emotion] || ELEVEN_SETTINGS.sweet), use_speaker_boost: true },
    }),
  });
  if (!res.ok) throw new Error(`elevenlabs ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return Buffer.from(await res.arrayBuffer());
}

async function openai(text, emotion, signal) {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    signal,
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts',
      voice: process.env.OPENAI_TTS_VOICE || 'coral',
      input: text,
      instructions: OPENAI_TONE[emotion] || OPENAI_TONE.sweet,
      response_format: 'mp3',
    }),
  });
  if (!res.ok) throw new Error(`openai tts ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Returns an audio Buffer (MP3, or WAV for Groq — see ttsMime()), or throws.
 * cues: {before, after} sound-effect names the provider may voice itself.
 * Results are cached on disk.
 */
export async function synthesize(text, emotion = 'sweet', { timeoutMs = 15000, cues = {} } = {}) {
  const provider = ttsProvider();
  if (provider === 'none') throw new Error('TTS_PROVIDER is none or keys missing');
  const clean = String(text).slice(0, 400).trim();
  if (!clean) throw new Error('empty text');

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const cueKey = provider === 'groq' ? `|${cues.before || ''}|${cues.after || ''}` : '';
  const file = path.join(CACHE_DIR, `${cacheKey(provider, clean + cueKey, emotion)}.${ttsExt()}`);
  if (fs.existsSync(file)) return fs.readFileSync(file);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const buf =
      provider === 'groq' ? await groq(clean, emotion, ctrl.signal, cues)
      : provider === 'elevenlabs' ? await elevenlabs(clean, emotion, ctrl.signal)
      : await openai(clean, emotion, ctrl.signal);
    fs.writeFileSync(file, buf);
    return buf;
  } finally {
    clearTimeout(timer);
  }
}
