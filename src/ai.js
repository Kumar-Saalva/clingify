// Client for /api/llm. Every call has a timeout and a canned fallback, so
// the app is fully demoable with no key, no network, or a slow model.
import { state, note } from './state.js';
import { fallbackFor } from './data/fallbacks.js';

// Chat gets a bit longer: a coherent reply is worth a second more than a canned one.
const TIMEOUTS = { chat: 6000, lyrics: 12000, timeline: 6000, excuse: 2500 };
const DEFAULT_TIMEOUT = 4000;

export async function checkServer() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2000);
    const r = await fetch('/api/health', { signal: ctrl.signal });
    clearTimeout(t);
    state.serverHealth = await r.json();
  } catch {
    state.serverHealth = { ok: false, llm: false, tts: 'none' };
  }
  note(`server: llm=${state.serverHealth.llm ? state.serverHealth.model : 'fallbacks'} tts=${state.serverHealth.tts}`);
  return state.serverHealth;
}

/** ask(task, context) → validated data, or the fallback for that task. Never throws. */
export async function ask(task, context = {}, { timeout } = {}) {
  const ms = timeout ?? TIMEOUTS[task] ?? DEFAULT_TIMEOUT;
  const t0 = performance.now();
  if (state.serverHealth && !state.serverHealth.llm) return fallback(task, context, 'no key');
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    const r = await fetch('/api/llm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task, context }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    const j = await r.json();
    if (!j.ok || !j.data) throw new Error(j.error || 'bad response');
    state.aiLatency = Math.round(performance.now() - t0);
    state.aiSource = 'llm';
    return j.data;
  } catch (e) {
    state.aiLatency = Math.round(performance.now() - t0);
    return fallback(task, context, e.name === 'AbortError' ? 'timeout' : e.message);
  }
}

function fallback(task, context, why) {
  state.aiSource = `fallback (${why})`;
  if (why !== 'no key') state.lastError = `ai ${task}: ${why}`;
  return fallbackFor(task, context);
}
