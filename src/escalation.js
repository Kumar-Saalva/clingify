// The 5-second rule: escalation ladder while INATTENTIVE, and love-bombing
// when the user looks back.
import { bus, state, stats, canEscalate, isRunning, setMood, note } from './state.js';
import { bigText, notify, clearNotifs, shake, setDim, floatHearts, fmtClock } from './ui.js';
import { player, renamePlaylist } from './player.js';
import { her } from './chat.js';
import { speak } from './voice.js';
import { ask } from './ai.js';
import { capture } from './evidence.js';
import { play } from './sfx.js';
import { buildContext } from './context.js';
import { LINES, ESCALATION_REPEAT } from './data/fallbacks.js';

// Thresholds in seconds (live-tweakable from the debug panel).
export const ESC = { PAUSE: 5, DIM: 8, SHAKE: 12, PLEAD: 18, REPEAT_START: 25, REPEAT_EVERY: 10 };

let fired = new Set();
let overlay = null;
let heartbeatStop = null;
let lastRepeatAt = 0;
let repeatIdx = 0;
let pausedByUs = false;
let loveTimer = null;
let notifTimers = [];

const LADDER = [
  { id: 'pause', t: () => ESC.PAUSE, run: stagePause },
  { id: 'dim', t: () => ESC.DIM, run: stageDim },
  { id: 'shake', t: () => ESC.SHAKE, run: stageShake },
  { id: 'plead', t: () => ESC.PLEAD, run: stagePlead },
];

function stagePause() {
  if (player.isPlaying) {
    player.pause('escalation');
    pausedByUs = true;
  }
  overlay = bigText(LINES.hello.text, { sub: 'look at me.', cls: 'escalate' });
  speak(LINES.hello.text, 'sarcastic', { id: 'hello' });
  her('hello??', { emotion: 'sarcastic', speakIt: false, fast: true });
  if (state.mood === 'HONEYMOON' || state.mood === 'LOVE_BOMBING') setMood('SUSPICIOUS', 'looked away 5s');
  // She quietly takes a photo for her exhibition.
  capture(`you, looking away (${fmtClock()})`, { kind: 'lookaway', pin: false });
}

function stageDim() {
  setDim(0.6);
  player.setPenalty(0.45, 2); // attention tax
  her(LINES.doingItAgain.text, { emotion: 'sad', speakIt: false, fast: true });
  overlay?.setText("you're doing it again");
}

function stageShake() {
  shake('lg');
  const t = fmtClock();
  const items = [
    ['Clingify', `Seen at ${t}`, '👀'],
    ['Clingify called you', '3 missed calls', '📞'],
    ['Clingify', '???', '💬'],
    ['Clingify', 'are you alive', '💬'],
  ];
  items.forEach(([a, b, i], k) => notifTimers.push(setTimeout(() => canEscalate() && !state.attentive && notify(a, b, { icon: i, ms: 0 }), k * 700)));
  setMood('CLINGY', 'looked away 12s');
}

async function stagePlead() {
  play('sob', { volume: 0.7 });
  renamePlaylist(0, 'Songs That Remind Me Of Us');
  capture(`you, STILL ignoring me (${fmtClock()})`, { kind: 'lookaway' });
  setMood('UNHINGED', 'looked away 18s');
  overlay?.setText('please. look at me. 😭');
  const g = await ask('guilt', buildContext());
  if (!state.attentive && canEscalate()) {
    her(g.line, { emotion: g.emotion, speakIt: false, fast: true });
    speak(g.line, g.emotion || 'desperate', { cloudOnly: true });
  }
}

function repeat() {
  const item = ESCALATION_REPEAT[repeatIdx % ESCALATION_REPEAT.length];
  repeatIdx++;
  // Every message shows in chat; only every other one is said out loud.
  her(item.text, { emotion: item.emotion, fast: true, speakIt: repeatIdx % 2 === 1 });
  overlay?.setText(item.text);
  shake('sm');
}

bus.on('attention:inattentiveSeconds', ({ seconds }) => {
  if (!canEscalate()) return;
  for (const step of LADDER) {
    if (seconds >= step.t() && !fired.has(step.id)) {
      fired.add(step.id);
      try {
        step.run();
      } catch (e) {
        state.lastError = `escalation ${step.id}: ${e.message}`;
      }
    }
  }
  if (seconds >= ESC.REPEAT_START) {
    if (!heartbeatStop) play('heartbeat', { volume: 0.6, loop: true }).then((stop) => (heartbeatStop = stop));
    const now = performance.now();
    if (now - lastRepeatAt > ESC.REPEAT_EVERY * 1000) {
      lastRepeatAt = now;
      repeat();
    }
  }
});

bus.on('attention:lost', ({ reason }) => {
  if (!canEscalate()) return;
  if (reason === 'sleeping') setTimeout(() => !state.attentive && her(LINES.sleeping.text, { emotion: 'angry' }), 400);
  if (reason === 'gone') setTimeout(() => !state.attentive && her(LINES.whereDidYouGo.text, { emotion: 'desperate' }), 400);
});

bus.on('attention:returned', ({ awaySeconds }) => {
  if (!isRunning()) return;
  const escalated = fired.size > 0;
  clearEscalation();
  if (!escalated) return;
  loveBomb();
  const line = awaySeconds > 12 ? LINES.soNowYouLook : LINES.knewYoudComeBack;
  her(line.text, { emotion: line.emotion, fast: true, speakIt: true });
  if (pausedByUs) {
    pausedByUs = false;
    if (awaySeconds > 15 && Math.random() < 0.6) player.playOurSong();
    else player.play();
  }
  // After a long look-away: the anti-recommender and (sometimes) the overreaction timeline.
  if (awaySeconds > 12) {
    import('./annoyances.js').then((a) => {
      player.setQueueLabel('Because you looked away: Sad Breakup Hits');
      if (awaySeconds > 18 && Math.random() < 0.6) setTimeout(() => a.showTimeline(), 2500);
    });
  }
});

export function clearEscalation() {
  fired = new Set();
  repeatIdx = 0;
  overlay?.close();
  overlay = null;
  heartbeatStop?.();
  heartbeatStop = null;
  notifTimers.forEach(clearTimeout);
  notifTimers = [];
  clearNotifs();
  setDim(0);
  player.setPenalty(1, 0.6);
}

/** LOVE_BOMBING for `ms`, then HONEYMOON or SUSPICIOUS depending on history. */
export function loveBomb(ms = 10000) {
  floatHearts(30);
  setMood('LOVE_BOMBING', 'came back');
  clearTimeout(loveTimer);
  loveTimer = setTimeout(() => {
    if (state.mood !== 'LOVE_BOMBING') return;
    setMood(stats.timesLookedAway >= 4 ? 'SUSPICIOUS' : 'HONEYMOON', 'love-bomb over');
  }, ms);
}

export function resetEscalation() {
  clearEscalation();
  clearTimeout(loveTimer);
  pausedByUs = false;
  note('escalation reset');
}
