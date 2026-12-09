// Central store, mood state machine and event bus. Every module talks
// through `bus` so features can be added/removed without tangling imports.

// ---------------------------------------------------------------- event bus
const listeners = new Map();
export const bus = {
  on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
    return () => listeners.get(evt)?.delete(fn);
  },
  off(evt, fn) {
    listeners.get(evt)?.delete(fn);
  },
  emit(evt, data) {
    const set = listeners.get(evt);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(data);
      } catch (e) {
        console.error(`[bus] ${evt} handler failed`, e);
        state.lastError = `${evt}: ${e.message}`;
      }
    }
  },
};

// ---------------------------------------------------------------- moods
export const MOODS = ['HONEYMOON', 'SUSPICIOUS', 'CLINGY', 'UNHINGED', 'LOVE_BOMBING'];
const LADDER = ['HONEYMOON', 'SUSPICIOUS', 'CLINGY', 'UNHINGED'];
export const MOOD_EMOTION = {
  HONEYMOON: 'sweet',
  SUSPICIOUS: 'sarcastic',
  CLINGY: 'desperate',
  UNHINGED: 'angry',
  LOVE_BOMBING: 'sweet',
};

// ---------------------------------------------------------------- stats (feed Unwrapped)
export const stats = {
  timesLookedAway: 0,
  longestEyeContact: 0,
  totalInattentiveSeconds: 0,
  tabSwitches: 0,
  breakupAttemptsRejected: 0,
  closeAttempts: 0,
  closeButtonEscapes: 0,
  skips: 0,
  volumeDeals: 0,
  sorryCount: 0,
  secondFaceIncidents: 0,
  phoneIncidents: 0,
  fakeCloses: 0,
  songsPlayed: 0,
  lyricsReports: 0,
  messagesSent: 0,
};

// ---------------------------------------------------------------- live state
export const state = {
  phase: 'boot', // boot | startup | calibrating | running | killed
  killed: false,
  mood: 'HONEYMOON',
  health: 80,
  affection: 0,
  attentive: true,
  inattentiveSeconds: 0,
  eyeContactSeconds: 0,
  volume: 60,
  volumeMethod: 'bargain',
  closeStage: 0,
  closeStageName: 'runaway',
  closeCycle: 0,
  recentTabSwitches: [],
  suspend: 0, // >0 pauses attention escalation (calibration, finale, fake close…)
  projector: false,
  debug: false,
  voiceEngine: 'clips',
  voiceEngineUsed: '-',
  voiceMuted: false,
  cursorBehaviour: 'off',
  aiLatency: null,
  aiSource: '-',
  ttsLatency: null,
  lastError: '',
  serverHealth: null,
  notes: [], // debug-panel notes (calibration warnings, manual mode, …)
};

export function note(msg) {
  const line = `${new Date().toLocaleTimeString()} ${msg}`;
  state.notes.unshift(line);
  state.notes.length = Math.min(state.notes.length, 12);
  console.info('[clingify]', msg);
}

export function isRunning() {
  return state.phase === 'running' && !state.killed;
}
export function canEscalate() {
  return isRunning() && state.suspend === 0;
}
export function suspend(on) {
  state.suspend = Math.max(0, state.suspend + (on ? 1 : -1));
}

export function setMood(mood, reason = '') {
  if (!MOODS.includes(mood) || state.mood === mood || state.killed) return;
  const prev = state.mood;
  state.mood = mood;
  document.documentElement.dataset.mood = mood;
  bus.emit('mood:changed', { mood, prev, reason });
}

/** Escalate one or more rungs toward UNHINGED. */
export function moodDown(steps = 1, reason = '') {
  const i = Math.max(0, LADDER.indexOf(state.mood));
  setMood(LADDER[Math.min(LADDER.length - 1, i + steps)], reason);
}
/** Calm down one rung toward HONEYMOON. */
export function moodUp(steps = 1, reason = '') {
  if (state.mood === 'LOVE_BOMBING') return;
  const i = Math.max(0, LADDER.indexOf(state.mood));
  setMood(LADDER[Math.max(0, i - steps)], reason);
}

export function bump(stat, n = 1) {
  if (!(stat in stats)) return;
  stats[stat] += n;
  bus.emit('stats:changed', { stat, value: stats[stat] });
}

export function adjustHealth(delta) {
  const before = state.health;
  state.health = Math.max(0, Math.min(100, state.health + delta));
  if (Math.round(before) !== Math.round(state.health)) bus.emit('health:changed', state.health);
}

export function addAffection(n) {
  state.affection = Math.max(0, state.affection + n);
  bus.emit('affection:changed', state.affection);
}

export const moodEmotion = () => MOOD_EMOTION[state.mood] ?? 'sweet';
