// ~15 s funny calibration: centre (2 s) → four corners (1.5 s each) → "look
// away from me" (2 s). Builds the on-screen range for yaw/pitch/gaze as the
// bounding box of on-screen samples + 15% margin, then makes sure the
// look-away pose falls outside it.
import { bus, state, suspend, note } from './state.js';
import { $, h, sleep } from './ui.js';
import { att, CFG, defaultCalib, hasCamera } from './attention.js';
import { play } from './sfx.js';

const KEYS = ['yaw', 'pitch', 'gh', 'gv'];
const MIN_HALF = { yaw: 7, pitch: 6, gh: 0.07, gv: 0.12 };
const MAX_HALF = { yaw: 40, pitch: 32, gh: 0.3, gv: 0.45 };
const SOFT = () => ({ yaw: CFG.SOFT_YAW, pitch: CFG.SOFT_PITCH, gh: CFG.SOFT_GAZE, gv: CFG.SOFT_GAZE * 1.5 });

const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))];
};

let running = false;

export async function runCalibration() {
  if (running) return false;
  if (!hasCamera()) {
    att.calib = defaultCalib();
    note('calibration skipped (no camera) → default ±20° yaw / ±15° pitch');
    return false;
  }
  running = true;
  const prevPhase = state.phase;
  state.phase = 'calibrating';
  suspend(true);

  const heart = h('div.calib-heart', {}, h('div.calib-heart-fill'), h('span', {}, '❤'));
  const title = h('div.calib-title', {}, '');
  const sub = h('div.calib-sub', {}, '');
  const wrap = h('div.calib', {}, title, sub, heart);
  $('#overlay-root').append(wrap);

  const buckets = { on: [], away: [] };
  let bucket = null;
  const off = bus.on('attention:sample', (s) => {
    if (bucket && s.face) bucket.push(s);
  });

  const place = (x, y) => {
    heart.style.left = `${x}%`;
    heart.style.top = `${y}%`;
  };
  const fill = (ms) =>
    new Promise((res) => {
      const f = heart.querySelector('.calib-heart-fill');
      const t0 = performance.now();
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / ms);
        f.style.transform = `scaleY(${k})`;
        if (k < 1) requestAnimationFrame(step);
        else res();
      };
      step();
    });
  const step = async (t, s, x, y, ms, into) => {
    title.textContent = t;
    sub.textContent = s;
    place(x, y);
    heart.classList.remove('pop');
    void heart.offsetWidth;
    heart.classList.add('pop');
    await sleep(450); // let the eyes settle before sampling
    bucket = into;
    await fill(ms);
    bucket = null;
    play('ping', { volume: 0.3 });
  };

  try {
    await step('Look into my eyes 🥺', 'right at the heart. don’t blink. okay you can blink.', 50, 50, 2000, buckets.on);
    const corners = [[6, 10], [94, 10], [94, 88], [6, 88]];
    const cornerLines = ['Now look at each corner of the screen', 'this one too…', 'keep going, I’m mapping your soul', 'last corner, promise'];
    for (let i = 0; i < 4; i++) await step(cornerLines[i], 'move your eyes AND your head a little', corners[i][0], corners[i][1], 1500, buckets.on);
    heart.classList.add('broken');
    await step('Now look away from me…', 'I know it hurts, but do it. look at the audience. 💔', 50, 50, 2000, buckets.away);
    heart.classList.remove('broken');

    const result = compute(buckets);
    att.calib = result;
    title.textContent = result.source === 'calibrated' ? 'Calibrated. I’ll know when you look away 😏' : 'Couldn’t see you properly… using defaults 🙄';
    sub.textContent = result.warning || '';
    await sleep(1400);
  } finally {
    off();
    wrap.remove();
    suspend(false);
    state.phase = prevPhase === 'calibrating' ? 'running' : prevPhase;
    running = false;
  }
  return att.calib.source === 'calibrated';
}

function compute({ on, away }) {
  if (on.length < 12) {
    note(`calibration FAILED (${on.length} samples) → defaults`);
    return { ...defaultCalib(), warning: 'not enough face samples' };
  }
  const calib = { source: 'calibrated' };
  const centre = {};
  for (const k of KEYS) {
    const vals = on.map((s) => s[k]).filter(Number.isFinite);
    const lo = pct(vals, 0.05);
    const hi = pct(vals, 0.95);
    const span = hi - lo;
    const med = pct(vals, 0.5);
    centre[k] = med;
    let a = lo - span * 0.15;
    let b = hi + span * 0.15;
    a = Math.max(med - MAX_HALF[k], Math.min(a, med - MIN_HALF[k]));
    b = Math.min(med + MAX_HALF[k], Math.max(b, med + MIN_HALF[k]));
    calib[k] = [a, b];
  }

  const warnings = [];
  if (away.length >= 5) {
    const offv = {};
    for (const k of KEYS) offv[k] = pct(away.map((s) => s[k]).filter(Number.isFinite), 0.5);
    const inside = (k) => offv[k] >= calib[k][0] && offv[k] <= calib[k][1];
    const soft = SOFT();
    const widen = (keys, label) => {
      // Shrink the on-screen range on the side of the look-away pose for the
      // signal where look-away differs the most.
      const k = keys.reduce((best, key) => (Math.abs(offv[key] - centre[key]) / soft[key] > Math.abs(offv[best] - centre[best]) / soft[best] ? key : best), keys[0]);
      const mid = (centre[k] + offv[k]) / 2;
      if (offv[k] > centre[k]) calib[k][1] = Math.max(centre[k] + MIN_HALF[k] * 0.5, mid);
      else calib[k][0] = Math.min(centre[k] - MIN_HALF[k] * 0.5, mid);
      warnings.push(`${label} look-away overlapped on-screen range → tightened ${k}`);
    };
    if (inside('yaw') && inside('pitch')) widen(['yaw', 'pitch'], 'head');
    if (inside('gh') && inside('gv')) widen(['gh', 'gv'], 'gaze');
  } else warnings.push('no face during look-away step (that is fine)');

  const fmt = (r, d = 1) => `[${r[0].toFixed(d)}, ${r[1].toFixed(d)}]`;
  note(`calibrated: yaw ${fmt(calib.yaw)} pitch ${fmt(calib.pitch)} gh ${fmt(calib.gh, 2)} gv ${fmt(calib.gv, 2)}`);
  warnings.forEach((w) => note(`calibration warning: ${w}`));
  calib.warning = warnings.filter((w) => w.includes('overlapped')).length ? 'heads up: your look-away was close to the screen. tightened it.' : '';
  return calib;
}
