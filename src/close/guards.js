// Exit intent, tab-switch jealousy, key interception, fullscreen nagging and
// the beforeunload last line of defence. All removed by the kill switch.
import { bus, state, isRunning, bump } from '../state.js';
import { bigText, toast } from '../ui.js';
import { speak } from '../voice.js';
import { proactive } from '../chat.js';
import { play } from '../sfx.js';
import { LINES } from '../data/fallbacks.js';

let disabled = false;
let awayAt = 0;
let lastExitIntent = 0;
let lastNiceTry = 0;
let wantFullscreen = false;
let wasFullscreen = false;

export function enterFullscreen() {
  if (disabled || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
  document.documentElement
    .requestFullscreen({ navigationUI: 'hide' })
    .then(() => {
      wantFullscreen = false;
      // Keyboard Lock (Chrome/Edge, fullscreen only) lets us catch Esc / Ctrl+W.
      navigator.keyboard?.lock?.(['Escape', 'KeyW', 'KeyQ', 'F4']).catch(() => {});
    })
    .catch(() => {});
}

function exitIntent() {
  if (disabled || !isRunning()) return;
  const now = Date.now();
  if (now - lastExitIntent < 15000) return;
  lastExitIntent = now;
  const o = bigText("DON'T GO 😭", { sub: 'please. please please please.', ms: 2800, cls: 'escalate' });
  o.el.classList.add('dont-go');
  play('heartbeat', { volume: 0.8 });
  speak(LINES.dontGo.text, 'desperate', { urgent: true, id: 'dontGo' });
}

function goneAway() {
  if (disabled || !isRunning() || awayAt) return;
  awayAt = Date.now();
}
function cameBack() {
  if (!awayAt) return;
  const secs = (Date.now() - awayAt) / 1000;
  awayAt = 0;
  if (disabled || !isRunning() || secs < 1.5) return;
  bump('tabSwitches');
  state.recentTabSwitches.push(Date.now());
  bigText(LINES.whoIsShe.text, { sub: `you were gone for ${Math.round(secs)} seconds`, ms: 2600, cls: 'escalate' });
  speak(LINES.whoIsShe.text, 'angry', { urgent: true, id: 'whoIsShe' });
  setTimeout(() => proactive('tabSwitch', { awaySeconds: Math.round(secs) }, { force: true }), 1200);
}

function onKey(e) {
  if (disabled) return;
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyQ') return; // kill switch is handled in demo.js
  const ctrl = e.ctrlKey || e.metaKey;
  const blocked = (ctrl && ['KeyW', 'KeyQ', 'F4'].includes(e.code)) || e.key === 'Escape' || (e.altKey && e.key === 'F4');
  if (!blocked) return;
  e.preventDefault();
  if (Date.now() - lastNiceTry > 1500 && isRunning()) {
    lastNiceTry = Date.now();
    toast(LINES.niceTry.text);
  }
}

function onBeforeUnload(e) {
  if (disabled || state.killed) return;
  e.preventDefault();
  e.returnValue = '';
}

export function initGuards() {
  document.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget && e.clientY <= 10) exitIntent();
  });
  bus.on('cursor:exitTop', exitIntent);
  document.addEventListener('visibilitychange', () => (document.hidden ? goneAway() : cameBack()));
  window.addEventListener('blur', goneAway);
  window.addEventListener('focus', cameBack);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('beforeunload', onBeforeUnload);
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) {
      wasFullscreen = true;
      return;
    }
    if (wasFullscreen && !disabled && isRunning()) {
      toast(LINES.cantEscape.text, { ms: 3000 });
      wantFullscreen = true;
    }
  });
  // Re-request fullscreen on the next (trusted) click.
  bus.on('pointer:down', () => wantFullscreen && enterFullscreen());
}

export function disableGuards() {
  disabled = true;
  window.removeEventListener('beforeunload', onBeforeUnload);
  try {
    navigator.keyboard?.unlock?.();
  } catch {
    /* ignore */
  }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
