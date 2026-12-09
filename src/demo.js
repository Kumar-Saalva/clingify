// Demo controls: hotkeys, debug panel with live sliders, projector mode,
// reset, and the KILL SWITCH (Ctrl+Shift+Q) that always restores normality.
import { bus, state, stats, setMood, note } from './state.js';
import { $, h, toast, modal, clearOverlays, clamp } from './ui.js';
import { att, CFG, toggleForceAway, stopCamera } from './attention.js';
import { runCalibration } from './calibration.js';
import { toggleNerdView, closeNerdView } from './nerdview.js';
import { player, resetPlayer } from './player.js';
import { toggleExpand, proactive } from './chat.js';
import { setMethod } from './volume/index.js';
import { bargain } from './volume/bargain.js';
import { closeCtl } from './close/index.js';
import { disableGuards } from './close/guards.js';
import { cursor, pointer } from './cursor.js';
import { cycleEngine, stopAllVoice, listVoices, setVoiceOverride, currentVoiceName, speak } from './voice.js';
import { stopAllSfx } from './sfx.js';
import { stopListening } from './speech.js';
import { toggleLyrics } from './lyrics.js';
import { toggleBoard, clearEvidence } from './evidence.js';
import { showTimeline, showAd } from './annoyances.js';
import { triggerSecondFace, triggerPhone, simulateCharger } from './jealousy.js';
import { startUnwrapped } from './unwrapped.js';
import { ESC, resetEscalation } from './escalation.js';
import { LINES } from './data/fallbacks.js';

export const HOTKEYS = [
  ['D', 'debug panel', () => toggleDebug()],
  ['P', 'projector mode', () => toggleProjector()],
  ['Z', 'nerd view', () => toggleNerdView()],
  ['X', 'recalibrate', () => runCalibration()],
  ['L', 'force "looking away"', () => toggleForceAway()],
  ['M', 'big chat', () => toggleExpand()],
  ['N', 'she texts now', () => proactive('random', {}, { force: true, speakIt: true })],
  ['1–6', 'volume method', null],
  ['C', 'next close stage', () => closeCtl.next()],
  ['B', 'breakup test', () => closeCtl.openBreakup()],
  ['F', 'fake close', () => closeCtl.jump('fakeClose')],
  ['K', 'Clingy Cursor on/off', () => cursor.toggle()],
  ['V', 'voice engine', () => cycleEngine()],
  ['Y', 'lyrics', () => toggleLyrics()],
  ['E', 'the exhibition (her photos)', () => toggleBoard()],
  ['T', 'overreaction timeline', () => showTimeline()],
  ['A', 'fake ad', () => showAd()],
  ['J', 'second-face jealousy', () => triggerSecondFace()],
  ['H', 'phone detector', () => triggerPhone()],
  ['G', 'charger panic', () => simulateCharger()],
  ['U', 'Unwrapped', () => startUnwrapped()],
  ['R', 'reset to HONEYMOON', () => resetAll()],
  ['Ctrl+Shift+Q', 'KILL SWITCH', null],
];

const isTyping = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);

function onKey(e) {
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyQ') {
    e.preventDefault();
    e.stopImmediatePropagation();
    killSwitch();
    return;
  }
  if (state.killed || isTyping(document.activeElement) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^[1-6]$/.test(e.key)) {
    setMethod(Number(e.key) - 1);
    return;
  }
  const hk = HOTKEYS.find(([k]) => k.length === 1 && k.toLowerCase() === e.key.toLowerCase());
  if (hk?.[2]) {
    e.preventDefault();
    try {
      hk[2]();
    } catch (err) {
      state.lastError = `hotkey ${hk[0]}: ${err.message}`;
    }
  }
}

// ---------------------------------------------------------------- projector
export function toggleProjector() {
  state.projector = !state.projector;
  document.documentElement.classList.toggle('projector', state.projector);
  toast(state.projector ? '📽 Projector mode ON' : 'Projector mode off');
}

// ---------------------------------------------------------------- reset
export function resetAll() {
  resetEscalation();
  clearOverlays();
  closeNerdView();
  bargain.cancel();
  resetPlayer();
  closeCtl.reset();
  state.health = 80;
  setMood('HONEYMOON', 'reset');
  if (att.forceAway) toggleForceAway();
  if (!player.isPlaying && state.phase === 'running') player.play();
  bus.emit('health:changed', state.health);
  toast('reset to HONEYMOON 💖');
}

// ---------------------------------------------------------------- kill switch
export function killSwitch() {
  if (state.killed) return;
  state.killed = true;
  state.phase = 'killed';
  const steps = [
    stopAllVoice,
    () => speechSynthesis.cancel(),
    stopAllSfx,
    () => player.stop(),
    () => cursor.destroy(),
    disableGuards,
    () => closeCtl.disarm(),
    () => bargain.cancel(),
    stopListening,
    closeNerdView,
    clearOverlays,
    clearEvidence,
    stopCamera,
    () => document.body.classList.remove('chat-expanded', 'negotiating', 'she-speaking'),
    () => document.querySelectorAll('.fake-x, .x-pop, .fake-black, .attempt-counter').forEach((n) => n.remove()),
  ];
  for (const s of steps) {
    try {
      s();
    } catch (e) {
      console.warn('[kill] step failed', e);
    }
  }
  document.documentElement.dataset.mood = 'HONEYMOON';
  document.body.classList.add('killed');
  const el = h('div.kill-screen', {}, h('div.kill-big', {}, LINES.okBye.text), h('div.kill-sub', {}, 'Kill switch engaged. Camera off, cursor back, no more tricks. You can close this tab normally.'), h('button.btn-ghost', { onclick: () => el.remove() }, 'dismiss'));
  document.body.append(el);
  note('KILL SWITCH engaged');
}

// ---------------------------------------------------------------- debug panel
let debugIv = null;
const SLIDERS = [
  [CFG, 'ON_THRESHOLD', 0.3, 0.9, 0.01],
  [CFG, 'OFF_THRESHOLD', 0.1, 0.7, 0.01],
  [CFG, 'ON_HOLD', 0.1, 2, 0.05],
  [CFG, 'W_HEAD', 0, 1, 0.05],
  [CFG, 'W_GAZE', 0, 1, 0.05],
  [CFG, 'W_BLEND', 0, 1, 0.05],
  [CFG, 'SOFT_YAW', 2, 30, 1],
  [CFG, 'SOFT_PITCH', 2, 30, 1],
  [CFG, 'SOFT_GAZE', 0.02, 0.4, 0.01],
  [CFG, 'BLINK_MAX', 0.5, 4, 0.1],
  [CFG, 'DROPOUT_MAX', 0.1, 3, 0.1],
  [ESC, 'PAUSE', 2, 15, 1],
  [ESC, 'DIM', 3, 20, 1],
  [ESC, 'SHAKE', 4, 30, 1],
  [ESC, 'PLEAD', 5, 40, 1],
];

// Custom slider that works with the Clingy Cursor (native range inputs don't take synthetic drags).
function slider(obj, key, min, max, step) {
  const fill = h('div.sl-fill');
  const track = h('div.sl-track', { 'data-hover': '' }, fill);
  const val = h('span.sl-val', {}, '');
  const row = h('div.sl-row', {}, h('span.sl-key', {}, key), track, val);
  const render = () => {
    fill.style.width = `${((obj[key] - min) / (max - min)) * 100}%`;
    val.textContent = String(+obj[key].toFixed(3));
  };
  const setFromPointer = () => {
    const r = track.getBoundingClientRect();
    const k = clamp((pointer.x - r.left) / r.width, 0, 1);
    obj[key] = Math.round((min + k * (max - min)) / step) * step;
    render();
  };
  let drag = false;
  track.addEventListener('pointerdown', () => {
    drag = true;
    setFromPointer();
  });
  bus.on('pointer:move', () => drag && setFromPointer());
  bus.on('pointer:up', () => (drag = false));
  render();
  return row;
}

function buildDebug() {
  const panel = $('#debug-panel');
  panel.innerHTML = '';
  const readout = h('pre.debug-read');
  const sliders = h('div.debug-sliders', {}, h('div.debug-h', {}, 'Thresholds (live)'), ...SLIDERS.map((s) => slider(...s)));
  const voiceBtn = h('button.btn-ghost.small', {}, '');
  const updVoice = () => (voiceBtn.textContent = `voice: ${currentVoiceName()} ▶`);
  voiceBtn.addEventListener('click', () => {
    const vs = listVoices();
    if (!vs.length) return toast('no browser voices found');
    const i = vs.findIndex((v) => v.name === currentVoiceName());
    setVoiceOverride(vs[(i + 1) % vs.length].name);
    updVoice();
    speak('hi. is this voice better?', 'sweet');
  });
  updVoice();
  panel.append(h('div.debug-title', {}, '🛠 Debug', h('span', {}, ' (D to hide)')), readout, h('div.debug-h', {}, 'Voice override'), voiceBtn, sliders);
  return readout;
}

function debugText() {
  const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  return [
    `ATTENTION  mode=${att.mode}${att.forceAway ? ' FORCED-AWAY' : ''} faces=${att.faces} fps=${f(att.fps, 0)} infer=${f(att.inferMs, 1)}ms`,
    `  yaw=${f(att.yaw, 1)} pitch=${f(att.pitch, 1)} gaze=${f(att.gh)}/${f(att.gv)} blink=${f(att.blinkL)}/${f(att.blinkR)} smile=${f(att.smile)}`,
    `  score=${f(att.score)} state=${att.attentive ? 'ATTENTIVE' : 'INATTENTIVE'} ${att.reason}  inattentive=${f(state.inattentiveSeconds, 1)}s  calib=${att.calib.source}`,
    `MOOD       ${state.mood}  health=${Math.round(state.health)}  affection=${state.affection}  phase=${state.phase}`,
    `STATS      looked=${stats.timesLookedAway} ignored=${f(stats.totalInattentiveSeconds, 0)}s longest=${f(stats.longestEyeContact, 0)}s tabs=${stats.tabSwitches}`,
    `           closes=${stats.closeAttempts} escapes=${stats.closeButtonEscapes} breakups=${stats.breakupAttemptsRejected} deals=${stats.volumeDeals} skips=${stats.skips} sorry=${stats.sorryCount} faces2=${stats.secondFaceIncidents} phone=${stats.phoneIncidents} fakeCloses=${stats.fakeCloses}`,
    `CLOSE      stage=${state.closeStage + 1}/10 ${state.closeStageName} cycle=${state.closeCycle}`,
    `VOLUME     ${Math.round(state.volume)}% method=${state.volumeMethod}${bargain.active ? ' (negotiating)' : ''}`,
    `CURSOR     ${state.cursorBehaviour}`,
    `VOICE      pref=${state.voiceEngine} used=${state.voiceEngineUsed} muted=${state.voiceMuted} ttsLatency=${state.ttsLatency ?? '-'}ms`,
    `AI         ${state.aiSource} latency=${state.aiLatency ?? '-'}ms server: llm=${state.serverHealth?.llm ? state.serverHealth.model : 'none'} tts=${state.serverHealth?.tts ?? '?'}`,
    `LAST ERROR ${state.lastError || '-'}`,
    '',
    'NOTES',
    ...state.notes.map((n) => `  ${n}`),
  ].join('\n');
}

export function toggleDebug() {
  state.debug = !state.debug;
  document.body.classList.toggle('debug', state.debug);
  const panel = $('#debug-panel');
  panel.classList.toggle('hidden', !state.debug);
  clearInterval(debugIv);
  if (state.debug) {
    const readout = buildDebug();
    const tick = () => (readout.textContent = debugText());
    tick();
    debugIv = setInterval(tick, 250);
  }
}

function showHelp() {
  if (!state.debug) return;
  modal({
    title: 'Hotkeys',
    cls: 'help',
    closable: true,
    body: (c) => c.append(h('div.help-grid', {}, ...HOTKEYS.flatMap(([k, d]) => [h('kbd', {}, k), h('span', {}, d)]))),
  });
}

export function initDemo() {
  window.addEventListener('keydown', onKey, true);
  $('#btn-help')?.addEventListener('click', showHelp);
}
