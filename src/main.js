// Boot + wiring. Order matters a little: demo hotkeys first (so the kill
// switch always wins), then the cursor and guards, then features.
import './ui/base.css';
import './ui/components.css';
import './ui/overlays.css';

import { bus, state, stats } from './state.js';
import { $ } from './ui.js';
import { initDemo } from './demo.js';
import { cursor } from './cursor.js';
import { initGuards } from './close/guards.js';
import { player } from './player.js';
import { initVoice } from './voice.js';
import { checkServer } from './ai.js';
import { initChat } from './chat.js';
import { initVolume } from './volume/index.js';
import { closeCtl } from './close/index.js';
import { initAttentionUI } from './attention.js';
import { initLyrics } from './lyrics.js';
import { initAnnoyances } from './annoyances.js';
import { initJealousy } from './jealousy.js';
import { runStartup } from './startup.js';
import { initExhibition } from './evidence.js';
import './escalation.js'; // registers the attention escalation ladder

const MOOD_LABEL = {
  HONEYMOON: '💖 honeymoon phase',
  SUSPICIOUS: '🤨 suspicious',
  CLINGY: '🥺 clingy',
  UNHINGED: '😤 UNHINGED',
  LOVE_BOMBING: '💘 love-bombing you',
};

function initHud() {
  const health = () => {
    $('#health-val').textContent = Math.round(state.health);
    $('#health-fill').style.width = `${state.health}%`;
  };
  const mood = () => {
    $('#mood-chip').textContent = state.mood.replace('_', ' ');
    $('#titlebar-status').textContent = MOOD_LABEL[state.mood];
  };
  bus.on('health:changed', health);
  bus.on('mood:changed', mood);
  bus.on('affection:changed', (v) => ($('#affection').textContent = v));
  setInterval(() => ($('#streak').textContent = `${Math.floor(state.eyeContactSeconds)}s`), 250);
  health();
  mood();
}

async function boot() {
  initDemo();
  cursor.init();
  initGuards();
  initHud();
  await player.init();
  checkServer();
  initVoice();
  initChat();
  initVolume();
  closeCtl.init();
  initAttentionUI();
  initLyrics();
  initAnnoyances();
  initJealousy();
  initExhibition();
  runStartup();
}

// Handy in the browser console during development: __clingify.state / .stats
if (import.meta.env.DEV) window.__clingify = { state, stats, bus, cursor };

boot().catch((e) => {
  console.error(e);
  state.lastError = `boot: ${e.message}`;
});
