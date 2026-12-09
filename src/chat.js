// Chat with the ex: messaging-app UI, typing indicator, receipts, seen-zone,
// conversation memory, app-aware AI replies, validated actions, proactive
// messages, voice input (with text fallback) and spoken replies.
import { bus, state, stats, bump, isRunning, moodUp, moodDown, adjustHealth } from './state.js';
import { $, h, fmtClock, sleep, rand, pick, clamp, notify } from './ui.js';
import { ask } from './ai.js';
import { speak } from './voice.js';
import { buildContext, isLateNight } from './context.js';
import { listenOnce, speechSupported } from './speech.js';
import { player, renamePlaylist } from './player.js';
import { LINES } from './data/fallbacks.js';

const HISTORY_MAX = 20;
const ACTION_TYPES = ['none', 'setVolume', 'startVolumeNegotiation', 'pauseSong', 'playOurSong', 'renamePlaylist', 'showTimeline', 'addEvidence', 'triggerFakeNotification'];
const DISTRESS = /\b(kill(ing)? my ?self|suicid|self[- ]?harm|want to die|wanna die|end (it all|my life)|hurt(ing)? myself|cut(ting)? myself|no reason to live|don'?t want to (live|be alive))\b/i;

const history = [];
const interceptors = [];
let log;
let input;
let typingEl;
let statusEl;
let lastUserAt = Date.now();
let lastHerAt = Date.now();
let lastSeenZoneAt = 0;
let lastSilenceAt = 0;
let pendingText = null; // {resolve} for demands waiting on the next typed message
let busyReplying = false;
let lastUserBubble = null;

// ---------------------------------------------------------------- UI
function buildUI() {
  const root = $('#chat');
  statusEl = h('div.chat-status', {}, 'online');
  typingEl = h('div.typing.hidden', {}, h('span'), h('span'), h('span'));
  log = h('div.chat-log', {});
  input = h('input.chat-input#chat-input', { placeholder: 'Message her… (or 🎙)', autocomplete: 'off', maxlength: 300 });
  const mic = h('button.chat-btn.mic', { title: speechSupported ? 'Talk to her' : 'Voice input needs Chrome/Edge', disabled: !speechSupported }, '🎙');
  const send = h('button.chat-btn.send', { title: 'Send' }, '➤');
  const expand = h('button.chat-btn', { title: 'Expand (M)', onclick: () => toggleExpand() }, '⤢');
  root.append(
    h('div.chat-head', {}, h('div.chat-avatar', {}, '💖', h('div.avatar-wave')), h('div', {}, h('div.chat-name', {}, 'Clingify 💕'), statusEl), expand),
    log,
    typingEl,
    h('div.chat-input-row', {}, input, mic, send),
  );
  const submit = () => {
    const t = input.value.trim();
    if (!t) return;
    input.value = '';
    userSend(t);
  };
  send.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
    e.stopPropagation(); // hotkeys must not fire while typing
  });
  mic.addEventListener('click', async () => {
    mic.classList.add('listening');
    input.placeholder = 'listening… 👂';
    const text = await listenOnce({ timeout: 8000, onInterim: (t) => (input.value = t) });
    mic.classList.remove('listening');
    input.placeholder = 'Message her… (or 🎙)';
    if (text) {
      input.value = '';
      userSend(text);
    }
  });
  $('#btn-chat-expand')?.addEventListener('click', () => toggleExpand());
}

export function toggleExpand(force) {
  const on = force ?? !document.body.classList.contains('chat-expanded');
  document.body.classList.toggle('chat-expanded', on);
  if (on) setTimeout(() => input?.focus(), 50);
  scrollDown();
}

function scrollDown() {
  if (log) log.scrollTop = log.scrollHeight;
}

function bubble(from, content, { emotion = '', receipt = false } = {}) {
  const meta = h('div.meta', {}, fmtClock());
  if (receipt) meta.append(h('span.receipt', {}, ' · Delivered'));
  const body = typeof content === 'string' ? h('div.text', {}, content) : content;
  const el = h(`div.msg.${from}${emotion ? '.emo-' + emotion : ''}`, {}, body, meta);
  log.append(el);
  while (log.children.length > 80) log.firstChild.remove();
  scrollDown();
  return el;
}

function remember(from, text) {
  history.push({ from, text: String(text).slice(0, 400) });
  while (history.length > HISTORY_MAX) history.shift();
}

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

async function typing(ms) {
  typingEl.classList.remove('hidden');
  setStatus('typing…');
  scrollDown();
  // Sometimes she starts, stops, and starts again.
  if (ms > 1200 && Math.random() < 0.25) {
    await sleep(ms * 0.4);
    typingEl.classList.add('hidden');
    setStatus('online');
    await sleep(rand(700, 1400));
    typingEl.classList.remove('hidden');
    setStatus('typing…');
    await sleep(ms * 0.6);
  } else await sleep(ms);
  typingEl.classList.add('hidden');
  setStatus('online');
}

function markSeen() {
  const r = lastUserBubble?.querySelector('.receipt');
  if (r) r.textContent = ` · Seen ${fmtClock()}`;
}

// ---------------------------------------------------------------- her messages
/**
 * Show one or more messages from her (array = double/triple text), with a
 * realistic typing delay. Text only by default: pass speakIt for real replies
 * and key moments, so she doesn't narrate every little thing out loud.
 * A double-text is spoken as one natural utterance.
 */
export async function her(text, { emotion, speakIt = false, urgent = false, fast = false, id, ai = false } = {}) {
  if (state.killed || !log) return;
  const parts = (Array.isArray(text) ? text : [text]).map(String).filter(Boolean).slice(0, 3);
  for (let i = 0; i < parts.length; i++) {
    const t = parts[i];
    const ms = fast || urgent ? rand(200, 450) : clamp(450 + t.length * 32, 650, 3400) * (i > 0 ? 0.6 : 1);
    await typing(ms);
    if (state.killed) return;
    bubble('her', t, { emotion });
    remember('her', t);
    lastHerAt = Date.now();
    // AI-written replies only use the cloud voice: out of credit → text only.
    if (speakIt && i === 0) speak(parts.join(' ... '), emotion, { urgent, id, cloudOnly: ai });
  }
}

/**
 * Unprompted chatter (quips, comments on things you did). Dropped if she
 * said anything in the last AMBIENT_GAP ms or is mid-reply, so she doesn't
 * talk over herself.
 */
const AMBIENT_GAP = 30000;
export function herAmbient(text, opts = {}) {
  if (!isRunning() || busyReplying || Date.now() - lastHerAt < AMBIENT_GAP) return;
  her(text, opts);
}

export function systemLine(text) {
  if (!log) return;
  const el = h('div.msg.system', {}, text);
  log.append(el);
  scrollDown();
}

/** Append an interactive element as one of her bubbles (e.g. promise checkbox). */
export function herWidget(el) {
  return bubble('her', el, { emotion: 'smug' });
}

// ---------------------------------------------------------------- user messages
export function addInterceptor(fn) {
  interceptors.push(fn);
}

/** Resolve with the next typed message (consumes it), or null on timeout. */
export function awaitUserText(timeoutMs = 30000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (pendingText?.resolve === done) pendingText = null;
      resolve(null);
    }, timeoutMs);
    const done = (t) => {
      clearTimeout(timer);
      resolve(t);
    };
    pendingText = { resolve: done };
    input?.focus();
  });
}

export async function userSend(text) {
  if (state.killed) return;
  lastUserAt = Date.now();
  bump('messagesSent');
  lastUserBubble = bubble('user', text, { receipt: true });
  remember('user', text);

  // Real distress: drop the bit entirely.
  if (DISTRESS.test(text)) {
    await sleep(600);
    markSeen();
    bubble('her', 'Hey — stepping out of the joke for a second. If you’re really feeling like that, please talk to someone you trust right now, or call Tele-MANAS on 14416 (India, free, 24×7) or your local emergency number. You matter way more than this silly app. 💛', { emotion: 'sweet' });
    state.suspend++;
    setTimeout(() => (state.suspend = Math.max(0, state.suspend - 1)), 120000);
    return;
  }

  if (pendingText) {
    const p = pendingText;
    pendingText = null;
    setTimeout(markSeen, 500);
    p.resolve(text);
    return;
  }

  for (const fn of interceptors) {
    try {
      if (fn(text)) {
        setTimeout(markSeen, 500);
        return;
      }
    } catch (e) {
      state.lastError = `chat interceptor: ${e.message}`;
    }
  }
  reply(text);
}

async function reply(text) {
  if (busyReplying) await sleep(800);
  busyReplying = true;
  try {
    const ctxPromise = ask('chat', buildContext({ userMessage: text, history: history.slice(0, -1) }));
    await sleep(rand(500, 1400));
    markSeen();

    const zone = seenZone();
    if (zone === 'seen') {
      setStatus('online');
      await sleep(rand(15000, 40000));
    } else if (zone === 'kTyping') {
      await typing(rand(20000, 60000));
      bubble('her', 'k', { emotion: 'sarcastic' });
      remember('her', 'k');
      await sleep(rand(8000, 14000));
      await her('?', { emotion: 'sarcastic', fast: true });
      return;
    }

    const res = await ctxPromise;
    await applyReply(res, { onlyK: zone === 'seen' && Math.random() < 0.5, speakIt: true });
  } finally {
    busyReplying = false;
  }
}

function seenZone() {
  const now = Date.now();
  // Never on the first few messages (a demo must get a reply), never mid-negotiation.
  if (!isRunning() || stats.messagesSent < 4 || now - lastSeenZoneAt < 240000 || document.body.classList.contains('negotiating')) return 'none';
  const r = Math.random();
  if (r < 0.1) {
    lastSeenZoneAt = now;
    return 'seen';
  }
  if (r < 0.15) {
    lastSeenZoneAt = now;
    return 'kTyping';
  }
  return 'none';
}

async function applyReply(res, { onlyK = false, speakIt = false } = {}) {
  if (!res) return;
  if (onlyK) return her('k', { emotion: 'sarcastic' });
  await her(res.reply, { emotion: res.emotion, speakIt, ai: true });
  if (res.moodShift === 'up') {
    moodUp(1, 'chat');
    adjustHealth(4);
  } else if (res.moodShift === 'down') {
    moodDown(1, 'chat');
    adjustHealth(-4);
  }
  runAction(res.action);
}

// ---------------------------------------------------------------- actions (validated)
export async function runAction(a) {
  if (!a || typeof a !== 'object' || !ACTION_TYPES.includes(a.type) || a.type === 'none') return;
  try {
    switch (a.type) {
      case 'setVolume': {
        const v = Number(a.value);
        if (Number.isFinite(v)) player.setVolume(clamp(v, 0, 100), { animate: true, source: 'her' });
        break;
      }
      case 'startVolumeNegotiation': {
        const { bargain } = await import('./volume/bargain.js');
        bargain.start();
        break;
      }
      case 'pauseSong':
        player.pause('her');
        setTimeout(() => player.pausedBy === 'her' && player.play(), 8000);
        break;
      case 'playOurSong':
        player.playOurSong();
        break;
      case 'renamePlaylist':
        if (typeof a.value === 'string' && a.value.trim()) renamePlaylist(1 + Math.floor(Math.random() * 4), a.value.trim().slice(0, 30));
        break;
      case 'showTimeline': {
        const { showTimeline } = await import('./annoyances.js');
        showTimeline();
        break;
      }
      case 'addEvidence': {
        const { capture } = await import('./evidence.js');
        capture(`what you said at ${fmtClock()}`, { kind: 'chat' });
        break;
      }
      case 'triggerFakeNotification':
        notify('Clingify', typeof a.value === 'string' ? a.value.slice(0, 80) : '???');
        break;
    }
  } catch (e) {
    state.lastError = `action ${a.type}: ${e.message}`;
  }
}

// ---------------------------------------------------------------- proactive messages
let proactiveBusy = false;
/**
 * An unprompted message about an event. Respects the ambient cooldown unless
 * `force` (hotkey N, tab-switch jealousy). Spoken only when `speakIt`.
 */
export async function proactive(reason, extra = {}, { force = false, speakIt = false } = {}) {
  if (!isRunning() || proactiveBusy || busyReplying || !log) return;
  if (!force && Date.now() - lastHerAt < AMBIENT_GAP) return;
  proactiveBusy = true;
  try {
    const res = await ask('chat', buildContext({ proactive: reason, history, ...extra }));
    await applyReply(res, { speakIt });
  } finally {
    proactiveBusy = false;
  }
}

export const chat = { her, herAmbient, systemLine, herWidget, proactive, addInterceptor, awaitUserText, userSend, toggleExpand, runAction };

export function initChat() {
  buildUI();

  // Events she comments on — occasionally, and never on top of something she just said.
  bus.on('player:skipAttempt', () => Math.random() < 0.3 && proactive('skip'));
  bus.on('close:attempt', () => Math.random() < 0.15 && proactive('close'));
  bus.on('attention:lost', () => {
    if (Math.random() < 0.15) setTimeout(() => !state.attentive && state.inattentiveSeconds < 5 && herAmbient(pick([LINES.lookedAwayShort.text, 'where are you looking?']), { emotion: 'sarcastic' }), 1500);
  });

  // Long silences (at most once every 5 minutes).
  setInterval(() => {
    if (!isRunning()) return;
    const now = Date.now();
    if (now - lastUserAt > 180000 && now - lastHerAt > 60000 && now - lastSilenceAt > 300000) {
      lastSilenceAt = now;
      proactive('silence');
    }
  }, 15000);
}

/** Her spoken self-introduction when the app starts. */
export async function sendFirstMessage() {
  await her(LINES.intro.text, { emotion: 'sweet', speakIt: true, id: 'intro' });
  if (isLateNight()) setTimeout(() => proactive('lateNight'), 45000);
  lastUserAt = Date.now();
}
