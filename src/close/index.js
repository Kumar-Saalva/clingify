// Close-button controller: every click on any X (real or fake) goes through
// here, escalating through the ten stages. Hotkey C skips a stage.
import { bus, state, bump } from '../state.js';
import { $, toast } from '../ui.js';
import { her } from '../chat.js';
import { STAGES, restoreBtn } from './stages.js';

let btn;
let idx = 0;
let ctx = null;

function makeCtx() {
  const c = {
    btn,
    s: {},
    cycle: state.closeCycle,
    // Ignore late beats from a stage that was already skipped (e.g. hotkey C mid fake-close).
    beat: (line) => ctx === c && beat(line),
    xClick: (el) => onXClick(el),
  };
  return c;
}

function onXClick(el) {
  if (state.killed) return realClose();
  if (state.phase !== 'running') return toast('not yet. we just started 🥺');
  bump('closeAttempts');
  bus.emit('close:attempt', { stage: STAGES[idx].name });
  try {
    STAGES[idx].onClick(ctx, el);
  } catch (e) {
    state.lastError = `close ${STAGES[idx].name}: ${e.message}`;
  }
}

function realClose() {
  window.close();
  setTimeout(() => toast('you can close the tab now 💔 (Ctrl+W)', { ms: 6000 }), 200);
}

export function startStage(i) {
  if (ctx) {
    try {
      STAGES[idx].stop(ctx);
    } catch (e) {
      state.lastError = `close stop: ${e.message}`;
    }
  }
  restoreBtn(btn);
  if (i >= STAGES.length) {
    i = 0;
    state.closeCycle++;
  }
  idx = i;
  ctx = makeCtx();
  state.closeStage = idx;
  state.closeStageName = STAGES[idx].name;
  document.body.dataset.closeStage = STAGES[idx].name;
  bus.emit('close:stage', { i: idx, name: STAGES[idx].name });
  if (state.killed) return;
  Promise.resolve(STAGES[idx].start(ctx)).catch((e) => (state.lastError = `close start: ${e.message}`));
}

function beat(line) {
  if (line) her(line, { emotion: 'desperate' });
  startStage(idx + 1);
}

export const closeCtl = {
  init() {
    btn = $('#btn-close');
    btn.addEventListener('click', () => onXClick(btn));
    $('#btn-min').addEventListener('click', () => toast('minimise? I’d rather maximise our time together 💖'));
    $('#btn-max').addEventListener('click', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      toast('yes. MORE of me. 💖');
    });
    startStage(0);
  },
  next() {
    toast(`close stage → ${STAGES[(idx + 1) % STAGES.length].name}`);
    startStage(idx + 1);
  },
  jump(name) {
    const i = STAGES.findIndex((s) => s.name === name);
    if (i >= 0) startStage(i);
    return i >= 0;
  },
  /** B hotkey: open the breakup test right now. */
  openBreakup() {
    if (STAGES[idx].name !== 'breakup') this.jump('breakup');
    STAGES[idx].onClick(ctx, btn);
  },
  reset() {
    startStage(0);
  },
  /** Kill switch: restore a normal, working X. */
  disarm() {
    try {
      STAGES[idx].stop(ctx);
    } catch {
      /* ignore */
    }
    ctx = null;
    restoreBtn(btn);
    document.body.dataset.closeStage = '';
  },
  get stageName() {
    return STAGES[idx].name;
  },
};
