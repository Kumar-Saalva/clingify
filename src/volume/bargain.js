// Volume bargaining with the ex (method 1). Starts from the volume control or
// any volume talk in chat; she trades volume for verifiable affection.
import { state, bump, isRunning } from '../state.js';
import { $, pick, centerOf, heartBurst } from '../ui.js';
import { player } from '../player.js';
import { her, systemLine } from '../chat.js';
import { ask } from '../ai.js';
import { buildContext } from '../context.js';
import { runDemand } from './demands.js';
import { LINES, BARGAIN_SUCCESS, BARGAIN_FAIL, BARGAIN_IGNORED, fill } from '../data/fallbacks.js';

const START_PATIENCE = { HONEYMOON: 90, LOVE_BOMBING: 90, SUSPICIOUS: 70, CLINGY: 55, UNHINGED: 40 };
const IGNORE_AFTER = 45000;
export const VOLUME_INTENT = /\b(volume|louder|quieter|softer|turn (it )?(up|down)|bass|mute|unmute)\b|\bset (it )?to \d+|\b\d{1,3}\s*%/i;
const ACCEPT = /^\s*(ok(ay)?|deal|fine|yes|yeah|haan|ha|done|accept(ed)?|sure|agreed|theek hai|chalo)\b/i;

let session = null;
let ignoreTimer = null;

function parseRequest(text) {
  const m = text.match(/(\d{1,3})\s*%?/);
  if (m) return Math.max(0, Math.min(100, Number(m[1])));
  if (/\b(up|louder|loud|more|bass|max)\b/i.test(text)) return Math.min(100, Math.round(state.volume + 25));
  if (/\b(down|quieter|softer|less|lower)\b/i.test(text)) return Math.max(0, Math.round(state.volume - 25));
  if (/\bmute\b/i.test(text)) return 0;
  return null;
}

function end() {
  session = null;
  clearInterval(ignoreTimer);
  document.body.classList.remove('negotiating');
}

async function deal(v, { quiet = false } = {}) {
  const vol = Math.round(Math.max(0, Math.min(100, v)));
  player.setVolume(vol, { animate: true, source: 'deal' });
  const area = $('#volume-area');
  if (area) {
    const c = centerOf(area);
    heartBurst(c.x, c.y, 18);
  }
  bump('volumeDeals');
  end();
  if (quiet) return; // she already agreed in her own words
  const line = pick(BARGAIN_SUCCESS);
  await her(fill(line.text, { volume: vol }), { emotion: line.emotion });
}

async function fail() {
  player.setVolume(Math.max(0, state.volume - 15), { animate: true, source: 'penalty' });
  const line = pick(BARGAIN_FAIL);
  await her(line.text, { emotion: line.emotion });
  if (!session) return;
  session.patience -= 25;
  if (session.patience <= 0) stormOff();
  else systemLine('negotiation still open — ask again, or say "deal" to her last offer');
}

async function stormOff() {
  const prev = state.volume;
  end();
  await her(LINES.stormOff.text, { emotion: 'angry', id: 'stormOff', speakIt: true });
  player.setVolume(0, { animate: true, source: 'stormed off' });
  setTimeout(async () => {
    if (state.killed) return;
    await her(['...', 'are you going to say something?'], { emotion: 'desperate' });
    player.setVolume(Math.max(20, Math.round(prev * 0.7)), { animate: true, source: 'forgave' });
  }, 10000);
}

async function turn(text) {
  if (!session || session.busy) return;
  session.lastActivity = Date.now();
  if (session.counter != null && ACCEPT.test(text)) return deal(session.counter);

  session.busy = true;
  try {
    const requested = parseRequest(text) ?? session.requested ?? Math.min(100, Math.round(state.volume + 20));
    session.requested = requested;
    const res = await ask(
      'bargain',
      buildContext({
        userMessage: text,
        requested,
        currentVolume: Math.round(state.volume),
        round: session.round,
        patience: session.patience,
        lastDemand: session.lastDemand,
      }),
    );
    if (!session) return;
    session.round++;
    session.patience = Number.isFinite(res.patience) ? res.patience : session.patience - 15;
    await her(res.reply, { emotion: res.emotion, speakIt: true, ai: true });
    if (!session) return;

    if (res.stormedOff || session.patience <= 0) return stormOff();
    const d = res.demand?.type && res.demand.type !== 'none' ? res.demand : null;
    if (d) {
      session.lastDemand = d.type;
      const ok = await runDemand(d);
      if (!session) return;
      if (ok) return deal(res.agreedVolume ?? res.counterOffer ?? requested);
      return fail();
    }
    if (res.agreedVolume != null) return deal(res.agreedVolume, { quiet: true });
    if (res.counterOffer != null) {
      session.counter = res.counterOffer;
      systemLine(`her offer: ${res.counterOffer}% — reply "deal" to accept, or haggle`);
    }
  } finally {
    if (session) {
      session.busy = false;
      session.lastActivity = Date.now();
    }
  }
}

export const bargain = {
  get active() {
    return Boolean(session);
  },
  start(text = null) {
    if (state.killed) return;
    if (session) {
      if (text) turn(text);
      return;
    }
    session = { round: 0, patience: START_PATIENCE[state.mood] ?? 70, requested: null, counter: null, busy: false, lastActivity: Date.now(), lastDemand: null };
    document.body.classList.add('negotiating');
    clearInterval(ignoreTimer);
    ignoreTimer = setInterval(() => {
      if (!session || session.busy || !isRunning()) return;
      if (Date.now() - session.lastActivity > IGNORE_AFTER) {
        end();
        player.setVolume(Math.max(0, state.volume - 15), { animate: true, source: 'ignored' });
        her(BARGAIN_IGNORED.text, { emotion: BARGAIN_IGNORED.emotion });
      }
    }, 3000);
    turn(text || '(user clicked the volume control to change the volume)');
  },
  /** Chat interceptor: consumes messages while negotiating or when they talk volume. */
  intercept(text) {
    if (session) {
      turn(text);
      return true;
    }
    if (VOLUME_INTENT.test(text)) {
      this.start(text);
      return true;
    }
    return false;
  },
  cancel: end,
};
