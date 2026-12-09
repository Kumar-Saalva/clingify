// speak(text, emotion) — the single entry point for every voice line.
// Engines, tried in order from the selected one:
//   clips   → /voice/manifest.json pre-recorded / pre-generated MP3s
//   cloud   → POST /api/tts (ElevenLabs/OpenAI), cached in memory + on server disk
//   browser → speechSynthesis with the most human voice we can find
// Queue max 2 (older dropped); urgent lines interrupt. Music ducks to 30%.
import { state, bus, moodEmotion, note } from './state.js';
import { speechify, lineKey } from './speechify.js';
import { play as playSfx, sfxDuration } from './sfx.js';
import { player } from './player.js';
import { $, toast, sleep, rand, clamp } from './ui.js';

export const ENGINES = ['clips', 'cloud', 'browser'];
const CLOUD_TIMEOUT = 5000;
// Per-emotion delivery for browser voices. Neural voices sound robotic when
// pitch is pushed far from 1, so the base offsets are small; the emotion comes
// from how rate/pitch move across the line (arc), pauses between sentences
// (gap) and loudness, the way a real person's delivery changes mid-sentence.
//   arc: change per sentence (sad slows and drops, angry speeds up, desperate climbs)
const EMOTION_VOICE = {
  sweet: { pitch: 1.07, rate: 0.97, volume: 0.92, gap: [260, 420], arc: { rate: 0, pitch: -0.01 } },
  sad: { pitch: 0.93, rate: 0.86, volume: 0.78, gap: [420, 650], arc: { rate: -0.03, pitch: -0.02 } },
  angry: { pitch: 0.98, rate: 1.08, volume: 1, gap: [90, 200], arc: { rate: 0.03, pitch: 0.02 } },
  desperate: { pitch: 1.1, rate: 1.03, volume: 0.95, gap: [160, 300], arc: { rate: 0.02, pitch: 0.03 } },
  sarcastic: { pitch: 0.96, rate: 0.9, volume: 0.9, gap: [380, 600], arc: { rate: -0.015, pitch: -0.015 } },
  smug: { pitch: 1.02, rate: 0.93, volume: 0.95, gap: [300, 480], arc: { rate: 0, pitch: 0.01 } },
};

/** Rate/pitch/volume for one sentence, shaped by its punctuation and position in the line. */
function prosody(seg, i, n, base) {
  const t = seg.text.trim();
  const words = t.split(/\s+/).length;
  let pitch = base.pitch + base.arc.pitch * i;
  let rate = base.rate + base.arc.rate * i;
  let volume = base.volume;
  if (/\?$/.test(t)) pitch += 0.06; // questions lift
  if (/!$/.test(t)) {
    rate += 0.04;
    pitch += 0.03;
    volume = Math.min(1, volume + 0.08);
  }
  if (seg.emphatic) {
    // was written in CAPS: a bit slower and louder, like leaning on the words
    rate -= 0.05;
    pitch += 0.03;
    volume = 1;
  }
  if (seg.pauseAfter) rate -= 0.06; // trailing off into "..."
  if (words <= 3) rate -= 0.07; // "wow. okay." lands slowly
  if (n > 1 && i === n - 1) rate -= 0.03; // settle at the end of the thought
  pitch += rand(-0.025, 0.025);
  rate += rand(-0.025, 0.025);
  return { pitch: clamp(pitch, 0.75, 1.3), rate: clamp(rate, 0.7, 1.3), volume: clamp(volume, 0.5, 1) };
}

let manifest = { byId: {}, byText: {} };
const cloudCache = new Map();
const clipAudio = new Audio();
let queue = [];
let processing = false;
let gen = 0;
let cancelCurrent = null;
let voiceOverride = null;
let chosenVoice = null;

export async function initVoice() {
  try {
    const r = await fetch('/voice/manifest.json', { cache: 'no-store' });
    if (r.ok) manifest = { byId: {}, byText: {}, ...(await r.json()) };
  } catch {
    /* no clips */
  }
  const n = Object.keys(manifest.byText || {}).length;
  note(`voice: ${n} pre-recorded clips`);
  if ('speechSynthesis' in window) {
    speechSynthesis.getVoices();
    speechSynthesis.addEventListener?.('voiceschanged', () => (chosenVoice = null));
  }
  $('#btn-voice')?.addEventListener('click', toggleMute);
}

// ---------------------------------------------------------------- queue
/**
 * cloudOnly: never fall back to the browser voice (used for AI-generated chat
 * replies). If the cloud voice is out of credit, the line just stays as text.
 * Ignored when no cloud provider is configured at all.
 */
export function speak(text, emotion, { urgent = false, id, cloudOnly = false } = {}) {
  if (state.killed || state.voiceMuted || !text) return Promise.resolve();
  const item = { text: Array.isArray(text) ? text.join('. ') : String(text), emotion: emotion || moodEmotion(), id, cloudOnly };
  const p = new Promise((r) => (item.done = r));
  if (urgent) {
    queue.forEach((q) => q.done());
    queue = [item];
    interrupt();
  } else {
    queue.push(item);
    while (queue.length > 2) queue.shift().done();
  }
  pump();
  return p;
}

function interrupt() {
  gen++;
  cancelCurrent?.();
  cancelCurrent = null;
}

export function stopAllVoice() {
  queue.forEach((q) => q.done());
  queue = [];
  interrupt();
  try { speechSynthesis.cancel(); } catch { /* none */ }
  clipAudio.pause();
  endSpeaking();
}

async function pump() {
  if (processing) return;
  processing = true;
  while (queue.length && !state.killed) {
    const item = queue.shift();
    try {
      await speakItem(item, gen);
    } catch (e) {
      state.lastError = `voice: ${e.message}`;
    }
    item.done();
  }
  processing = false;
  endSpeaking();
}

function startSpeaking() {
  player.duck(true);
  document.body.classList.add('she-speaking');
  bus.emit('voice:start');
}
function endSpeaking() {
  player.duck(false);
  document.body.classList.remove('she-speaking');
  bus.emit('voice:end');
}

async function speakItem(item, myGen) {
  const sp = speechify(item.text);
  if (!sp.say) return;
  startSpeaking();
  // A cue-capable cloud voice (Groq Orpheus) sobs/sighs/laughs itself, so the
  // synthesised sound effects are only played around the other engines.
  const cueVoice = (engine) => (engine === 'cloud' && state.serverHealth?.ttsCues) || (engine === 'clips' && manifest.cues);
  let beforeDone = false;
  let used = null;
  const start = Math.max(0, ENGINES.indexOf(state.voiceEngine));
  for (const engine of ENGINES.slice(start)) {
    if (myGen !== gen) return;
    if (engine === 'clips' && !clipUrl(item)) continue;
    if (engine === 'browser' && item.cloudOnly && state.serverHealth?.tts && state.serverHealth.tts !== 'none') break;
    if (sp.before && !beforeDone && !cueVoice(engine)) {
      beforeDone = true;
      playSfx(sp.before, { volume: 0.55 });
      await sleep(Math.min(1100, sfxDuration(sp.before) * 0.8));
      if (myGen !== gen) return;
    }
    const t0 = performance.now();
    const ok = await tryEngine(engine, item, sp, myGen);
    if (ok) {
      used = engine;
      state.voiceEngineUsed = engine;
      if (engine === 'cloud') state.ttsLatency = Math.round(performance.now() - t0);
      break;
    }
  }
  if (sp.after && myGen === gen && !cueVoice(used)) playSfx(sp.after, { volume: 0.5 });
}

const clipUrl = (item) => (item.id && manifest.byId?.[item.id]) || manifest.byText?.[lineKey(item.text)];

function tryEngine(engine, item, sp, myGen) {
  if (engine === 'clips') {
    const url = clipUrl(item);
    return url ? playUrl(url, myGen) : Promise.resolve(false);
  }
  if (engine === 'cloud') return cloud(item, sp, myGen);
  return browserSpeak(sp, item.emotion, myGen);
}

function playUrl(url, myGen) {
  return new Promise((resolve) => {
    if (myGen !== gen) return resolve(true);
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      clipAudio.onended = clipAudio.onerror = null;
      resolve(ok);
    };
    cancelCurrent = () => {
      clipAudio.pause();
      done(true);
    };
    clipAudio.onended = () => done(true);
    clipAudio.onerror = () => done(false);
    clipAudio.src = url;
    clipAudio.play().catch(() => done(false));
  });
}

async function cloud(item, sp, myGen) {
  if (!state.serverHealth || state.serverHealth.tts === 'none') return false;
  const cues = { before: sp.before, after: sp.after };
  const key = `${item.emotion}|${sp.say}|${cues.before}|${cues.after}`;
  let url = cloudCache.get(key);
  if (!url) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), CLOUD_TIMEOUT);
      const r = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: sp.say, emotion: item.emotion, cues }),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (!r.ok) throw new Error(`tts ${r.status}`);
      url = URL.createObjectURL(await r.blob());
      cloudCache.set(key, url);
    } catch (e) {
      state.lastError = `cloud tts: ${e.name === 'AbortError' ? 'timeout' : e.message}`;
      return false;
    }
  }
  if (myGen !== gen) return true;
  return playUrl(url, myGen);
}

// ---------------------------------------------------------------- browser speechSynthesis
export function listVoices() {
  return 'speechSynthesis' in window ? speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang)) : [];
}
export function setVoiceOverride(name) {
  voiceOverride = name || null;
  chosenVoice = null;
}
export function currentVoiceName() {
  return pickVoice()?.name ?? 'none';
}

function pickVoice() {
  if (chosenVoice) return chosenVoice;
  const all = 'speechSynthesis' in window ? speechSynthesis.getVoices() : [];
  if (!all.length) return null;
  if (voiceOverride) {
    const v = all.find((x) => x.name === voiceOverride);
    if (v) return (chosenVoice = v);
  }
  // Prefer US/UK neural voices; Indian-English voices are only a last resort.
  const en = all.filter((v) => /^en/i.test(v.lang) && !/en-IN/i.test(v.lang));
  const natural = (v) => /natural|online/i.test(v.name);
  const favourites = ['Ava', 'Aria', 'Jenny', 'Emma', 'Michelle', 'Sonia', 'Libby', 'Natasha', 'Clara'];
  const fem = /female|ava|aria|jenny|emma|michelle|sonia|libby|natasha|clara|zira|samantha|susan|hazel/i;
  chosenVoice =
    favourites.map((n) => en.find((v) => natural(v) && v.name.includes(n))).find(Boolean) ||
    en.find((v) => natural(v) && fem.test(v.name)) ||
    en.find(natural) ||
    en.find((v) => /google/i.test(v.name) && /female|us english/i.test(v.name)) ||
    en.find((v) => /google/i.test(v.name)) ||
    en.find((v) => fem.test(v.name)) ||
    en[0] ||
    all.find((v) => /^en/i.test(v.lang)) ||
    all[0];
  return chosenVoice;
}

async function browserSpeak(sp, emotion, myGen) {
  if (!('speechSynthesis' in window)) return false;
  const voice = pickVoice();
  const base = EMOTION_VOICE[emotion] || EMOTION_VOICE.sweet;
  let cancelled = false;
  cancelCurrent = () => {
    cancelled = true;
    speechSynthesis.cancel();
  };
  const segs = sp.segments.length ? sp.segments : [{ text: sp.say, pauseAfter: 0 }];
  for (let i = 0; i < segs.length; i++) {
    if (cancelled || myGen !== gen) return true;
    const seg = segs[i];
    await new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(seg.text);
      if (voice) u.voice = voice;
      u.lang = voice?.lang || 'en-US';
      const p = prosody(seg, i, segs.length, base);
      u.pitch = p.pitch;
      u.rate = p.rate;
      u.volume = p.volume;
      const words = seg.text.split(/\s+/).length;
      const safety = setTimeout(resolve, words * 480 + 2500); // Chrome sometimes never fires onend
      u.onend = u.onerror = () => {
        clearTimeout(safety);
        resolve();
      };
      speechSynthesis.speak(u);
    });
    if (i < segs.length - 1) await sleep(rand(base.gap[0], base.gap[1]) + seg.pauseAfter);
  }
  return true;
}

// ---------------------------------------------------------------- controls
export function toggleMute() {
  state.voiceMuted = !state.voiceMuted;
  if (state.voiceMuted) stopAllVoice();
  const b = $('#btn-voice');
  if (b) b.textContent = state.voiceMuted ? '🔇' : '🔊';
  toast(state.voiceMuted ? 'Muted her voice. She noticed. 🙄' : 'Her voice is back 🔊');
}

export function cycleEngine() {
  const i = ENGINES.indexOf(state.voiceEngine);
  state.voiceEngine = ENGINES[(i + 1) % ENGINES.length];
  toast(`Voice engine: ${state.voiceEngine} (falls back automatically)`);
}
