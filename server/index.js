// Clingify backend: a tiny Express server that keeps API keys off the client.
//   POST /api/llm  {task, context}  -> {ok, data} | {ok:false, error}
//   POST /api/tts  {text, emotion}  -> audio/mpeg  | 501/502
//   GET  /api/health                -> what is configured
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { buildMessages, TASK_NAMES } from './prompts.js';
import { synthesize, ttsProvider, ttsMime, ttsSpeaksCues } from './tts.js';

const app = express();
app.set('trust proxy', 1); // behind a host's proxy, req.ip is the visitor's address
app.use(express.json({ limit: '256kb' }));

// Per-visitor rate limits, so a public deployment can't drain the API keys.
// When a visitor is over the limit, the client's canned fallbacks take over.
function rateLimit(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const list = (hits.get(req.ip) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) {
      res.status(429).json({ ok: false, error: 'slow down' });
      return;
    }
    list.push(now);
    hits.set(req.ip, list);
    if (hits.size > 5000) hits.clear();
    next();
  };
}
const llmLimit = rateLimit(Number(process.env.LLM_LIMIT_PER_10MIN) || 60, 10 * 60 * 1000);
const ttsLimit = rateLimit(Number(process.env.TTS_LIMIT_PER_HOUR) || 25, 60 * 60 * 1000);

const PORT = Number(process.env.PORT) || 8787;
const LLM_BASE_URL = (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const LLM_MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';
const llmConfigured = () => Boolean(process.env.LLM_API_KEY);

// Some providers reject response_format; remember that and stop sending it.
let supportsJsonMode = true;

const EMOTIONS = ['sweet', 'sad', 'angry', 'desperate', 'sarcastic', 'smug'];
const ACTIONS = ['none', 'setVolume', 'startVolumeNegotiation', 'pauseSong', 'playOurSong', 'renamePlaylist', 'showTimeline', 'addEvidence', 'triggerFakeNotification'];
const DEMANDS = ['eyeContact', 'smile', 'compliment', 'sayPhrase', 'promise', 'none'];

const str = (v, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v, lo, hi) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, Number(v))) : null);
const emo = (v) => (EMOTIONS.includes(v) ? v : 'sarcastic');

function parseJson(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch { /* fall through */ }
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

// Normalises model output into the exact schema each task promises.
function validate(task, d, context) {
  if (!d || typeof d !== 'object') return null;
  switch (task) {
    case 'chat': {
      let reply = Array.isArray(d.reply) ? d.reply.map((r) => str(r, 240)).filter(Boolean).slice(0, 3) : str(d.reply, 300);
      if (!reply || (Array.isArray(reply) && !reply.length)) return null;
      const a = d.action && typeof d.action === 'object' ? d.action : {};
      const type = ACTIONS.includes(a.type) ? a.type : 'none';
      return { reply, emotion: emo(d.emotion), action: { type, value: a.value ?? null }, moodShift: ['up', 'down', 'none'].includes(d.moodShift) ? d.moodShift : 'none' };
    }
    case 'bargain': {
      const reply = str(d.reply, 300);
      if (!reply) return null;
      const dm = d.demand && typeof d.demand === 'object' ? d.demand : {};
      return {
        reply,
        emotion: emo(d.emotion),
        agreedVolume: num(d.agreedVolume, 0, 100),
        counterOffer: num(d.counterOffer, 0, 100),
        demand: { type: DEMANDS.includes(dm.type) ? dm.type : 'none', seconds: num(dm.seconds, 2, 25), phrase: str(dm.phrase, 120) || null },
        patience: num(d.patience, 0, 100) ?? 50,
        stormedOff: Boolean(d.stormedOff),
      };
    }
    case 'guilt': return str(d.line) ? { line: str(d.line, 240), emotion: emo(d.emotion) } : null;
    case 'compliment': return str(d.line) ? { sincere: Boolean(d.sincere), line: str(d.line, 240), emotion: emo(d.emotion) } : null;
    case 'breakupGrade': {
      if (!str(d.critique)) return null;
      // The bit: the first three breakups are always rejected, the fourth always accepted.
      const attempt = Number(context?.attempt) || 1;
      return { score: num(d.score, 0, 10) ?? 3, critique: str(d.critique, 300), accepted: attempt >= 4, emotion: emo(d.emotion) };
    }
    case 'lyrics': {
      const lines = Array.isArray(d.lines)
        ? d.lines.map((l) => ({ t: Number(l?.t), text: str(l?.text, 90) })).filter((l) => Number.isFinite(l.t) && l.text)
        : [];
      return lines.length >= 4 ? { lines: lines.sort((a, b) => a.t - b.t).slice(0, 120) } : null;
    }
    case 'timeline': {
      const events = Array.isArray(d.events) ? d.events.map((e) => ({ time: str(e?.time, 20), text: str(e?.text, 120) })).filter((e) => e.text).slice(0, 6) : [];
      return events.length >= 3 ? { events } : null;
    }
    case 'excuse': return str(d.line) ? { line: str(d.line, 80) } : null;
    default: return null;
  }
}

async function callLlm(messages, maxTokens, timeoutMs, temperature = 0.9) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const body = { model: LLM_MODEL, messages, temperature, max_tokens: maxTokens };
    // Reasoning models (gpt-oss) spend tokens thinking first: keep it short and leave room for the reply.
    if (/gpt-oss/i.test(LLM_MODEL)) {
      body.reasoning_effort = 'low';
      body.max_tokens = maxTokens + 500;
    }
    if (supportsJsonMode) body.response_format = { type: 'json_object' };
    let res = await fetch(`${LLM_BASE_URL}/chat/completions`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.LLM_API_KEY}` },
      body: JSON.stringify(body),
    });
    if (res.status === 400 && supportsJsonMode) {
      supportsJsonMode = false;
      delete body.response_format;
      res = await fetch(`${LLM_BASE_URL}/chat/completions`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.LLM_API_KEY}` },
        body: JSON.stringify(body),
      });
    }
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j = await res.json();
    return j?.choices?.[0]?.message?.content ?? '';
  } finally {
    clearTimeout(timer);
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, llm: llmConfigured(), model: llmConfigured() ? LLM_MODEL : null, tts: ttsProvider(), ttsCues: ttsSpeaksCues() });
});

app.post('/api/llm', llmLimit, async (req, res) => {
  const { task, context = {} } = req.body || {};
  if (!TASK_NAMES.includes(task)) return res.status(400).json({ ok: false, error: 'unknown task' });
  if (!llmConfigured()) return res.json({ ok: false, error: 'no LLM_API_KEY set' });
  const built = buildMessages(task, context);
  const timeoutMs = task === 'lyrics' ? 14000 : task === 'timeline' ? 7000 : task === 'chat' ? 5800 : 3800;
  const t0 = Date.now();
  try {
    const content = await callLlm(built.messages, built.maxTokens, timeoutMs, built.temperature);
    const data = validate(task, parseJson(content), context);
    if (!data) return res.json({ ok: false, error: 'malformed model output' });
    res.json({ ok: true, data, ms: Date.now() - t0 });
  } catch (e) {
    console.warn(`[llm] ${task} failed:`, e.message);
    res.json({ ok: false, error: e.name === 'AbortError' ? 'timeout' : e.message });
  }
});

app.post('/api/tts', ttsLimit, async (req, res) => {
  const { text, emotion, cues } = req.body || {};
  if (ttsProvider() === 'none') return res.status(501).json({ ok: false, error: 'tts disabled' });
  try {
    const safeCues = cues && typeof cues === 'object' ? { before: String(cues.before || ''), after: String(cues.after || '') } : {};
    const buf = await synthesize(String(text || ''), EMOTIONS.includes(emotion) ? emotion : 'sweet', { timeoutMs: 8000, cues: safeCues });
    res.set('Content-Type', ttsMime()).set('Cache-Control', 'public, max-age=86400').send(buf);
  } catch (e) {
    console.warn('[tts] failed:', e.message);
    res.status(502).json({ ok: false, error: e.message });
  }
});

// Production: also serve the built frontend (npm run build → dist/).
// In development Vite serves it instead and proxies /api here.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (fs.existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist, { maxAge: '1h' }));
  app.get('/{*any}', (req, res, next) => (req.path.startsWith('/api/') ? next() : res.sendFile(path.join(dist, 'index.html'))));
}

app.listen(PORT, () => {
  console.log(`[clingify] api on http://localhost:${PORT}  llm=${llmConfigured() ? LLM_MODEL : 'fallbacks only'}  tts=${ttsProvider()}`);
});
