// npm run gen-voice
// Runs every fixed fallback line through the configured cloud TTS and saves
// MP3s + manifest.json into /public/voice, so offline lines sound human too.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { allSpokenLines } from '../src/data/fallbacks.js';
import { speechify, lineKey } from '../src/speechify.js';
import { synthesize, ttsProvider, ttsMime } from '../server/tts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'voice');
const manifestPath = path.join(outDir, 'manifest.json');

if (ttsProvider() === 'none') {
  console.error('No TTS provider configured. Set TTS_PROVIDER=groq|elevenlabs|openai and the matching keys in .env');
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
manifest.byId ??= {};
manifest.byText ??= {};

// Groq's free tier allows ~100 lines/day, so only pre-record her key-moment lines there.
const lines = ttsProvider() === 'groq' ? allSpokenLines().filter((l) => l.id) : allSpokenLines();
console.log(`provider: ${ttsProvider()} — ${lines.length} lines`);
const seen = new Set();
let made = 0;
let skipped = 0;
let failed = 0;

for (const { text, emotion, id } of lines) {
  const key = lineKey(text);
  if (!key || seen.has(key)) continue;
  seen.add(key);
  const { say, before, after } = speechify(text);
  if (!say) continue;
  const ext = ttsMime() === 'audio/wav' ? 'wav' : 'mp3';
  const file = `${crypto.createHash('sha1').update(`${ttsProvider()}|${emotion}|${say}`).digest('hex').slice(0, 16)}.${ext}`;
  const url = `/voice/${file}`;
  const dst = path.join(outDir, file);
  if (!fs.existsSync(dst)) {
    try {
      // Per-minute limits: wait it out and retry. Daily limit: falls through to the stop below.
      let buf;
      for (let attempt = 0; ; attempt++) {
        try {
          buf = await synthesize(say, emotion, { cues: { before, after } });
          break;
        } catch (e) {
          if (!/per-minute/.test(e.message) || attempt >= 5) throw e;
          console.log('  (per-minute limit — waiting 65 s…)');
          await new Promise((r) => setTimeout(r, 65000));
        }
      }
      fs.writeFileSync(dst, buf);
      made++;
      process.stdout.write(`✓ ${say}\n`);
    } catch (e) {
      failed++;
      console.warn(`✗ ${say} — ${e.message}`);
      if (/daily/i.test(e.message)) {
        console.warn('Hit the provider rate limit — saving progress. Run npm run gen-voice again later to continue.');
        break;
      }
      continue;
    }
  } else {
    skipped++;
  }
  manifest.byText[key] = url;
  if (id) manifest.byId[id] = url;
}

manifest.cues = ttsProvider() === 'groq'; // clips already contain sobs/sighs, so the app skips its sound effects
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
console.log(`\nDone. generated ${made}, cached ${skipped}, failed ${failed}. Manifest: public/voice/manifest.json`);
