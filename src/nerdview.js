// Nerd view (Z): enlarged webcam with face mesh, iris circles, 3D head-pose
// axes, gaze arrow, a live 10 s attentionScore graph and raw readouts.
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { bus } from './state.js';
import { $, h } from './ui.js';
import { att, CFG, getVideo } from './attention.js';

const history = [];
let wrap = null;
let raf = 0;

bus.on('attention:score', ({ score }) => {
  const t = performance.now();
  history.push({ t, s: score, a: att.attentive });
  while (history.length && t - history[0].t > 10000) history.shift();
});

export function toggleNerdView() {
  if (wrap) return closeNerdView();
  const cam = h('canvas.nerd-cam', { width: 960, height: 720 });
  const graph = h('canvas.nerd-graph', { width: 960, height: 200 });
  const read = h('pre.nerd-read');
  wrap = h('div.nerd', {}, h('div.nerd-title', {}, '🤓 Nerd view — how she watches you', h('span', {}, '(Z to close)')), h('div.nerd-grid', {}, cam, h('div.nerd-side', {}, read)), graph);
  $('#overlay-root').append(wrap);
  const loop = () => {
    drawCam(cam);
    drawGraph(graph);
    read.textContent = readouts();
    raf = requestAnimationFrame(loop);
  };
  loop();
}

export function closeNerdView() {
  cancelAnimationFrame(raf);
  wrap?.remove();
  wrap = null;
}

function drawCam(c) {
  const g = c.getContext('2d');
  const W = c.width;
  const H = c.height;
  g.fillStyle = '#0b0412';
  g.fillRect(0, 0, W, H);
  const v = getVideo();
  if (v && v.readyState >= 2) {
    g.save();
    g.translate(W, 0);
    g.scale(-1, 1);
    g.globalAlpha = 0.85;
    g.drawImage(v, 0, 0, W, H);
    g.restore();
  } else {
    g.fillStyle = '#ff6fb5';
    g.font = '28px sans-serif';
    g.fillText('no camera — manual mode', 30, 60);
    return;
  }
  const last = att.last;
  if (!last) return;
  const lm = last.landmarks;
  const X = (p) => (1 - p.x) * W;
  const Y = (p) => p.y * H;

  g.strokeStyle = 'rgba(255,80,160,.45)';
  g.lineWidth = 0.6;
  g.beginPath();
  for (const { start, end } of FaceLandmarker.FACE_LANDMARKS_TESSELATION) {
    g.moveTo(X(lm[start]), Y(lm[start]));
    g.lineTo(X(lm[end]), Y(lm[end]));
  }
  g.stroke();

  // Iris circles
  g.strokeStyle = '#7df9ff';
  g.lineWidth = 2;
  for (const [c0, edge] of [[468, 469], [473, 474]]) {
    const r = Math.hypot(X(lm[edge]) - X(lm[c0]), Y(lm[edge]) - Y(lm[c0]));
    g.beginPath();
    g.arc(X(lm[c0]), Y(lm[c0]), Math.max(3, r), 0, Math.PI * 2);
    g.stroke();
  }

  // Head-pose axes from the transformation matrix (columns = rotated axes).
  if (last.matrix) {
    const d = last.matrix.data;
    const o = { x: X(lm[1]), y: Y(lm[1]) };
    const len = 110;
    const axes = [
      [[d[0], d[1], d[2]], '#ff4d4d'],
      [[d[4], d[5], d[6]], '#4dff88'],
      [[d[8], d[9], d[10]], '#4da6ff'],
    ];
    g.lineWidth = 4;
    for (const [[ax, ay], col] of axes) {
      g.strokeStyle = col;
      g.beginPath();
      g.moveTo(o.x, o.y);
      g.lineTo(o.x - ax * len, o.y - ay * len);
      g.stroke();
    }
  }

  // Gaze arrow (from between the eyes, relative to calibrated centre).
  const mid = { x: (X(lm[468]) + X(lm[473])) / 2, y: (Y(lm[468]) + Y(lm[473])) / 2 };
  const cal = att.calib;
  const cx = (cal.gh[0] + cal.gh[1]) / 2;
  const cy = (cal.gv[0] + cal.gv[1]) / 2;
  const gx = -(att.gh - cx) * 900;
  const gy = (att.gv - cy) * 600;
  g.strokeStyle = att.attentive ? '#ffe14d' : '#ff2d2d';
  g.lineWidth = 5;
  g.beginPath();
  g.moveTo(mid.x, mid.y);
  g.lineTo(mid.x + gx, mid.y + gy);
  g.stroke();
  g.beginPath();
  g.arc(mid.x + gx, mid.y + gy, 8, 0, Math.PI * 2);
  g.fillStyle = g.strokeStyle;
  g.fill();

  g.font = 'bold 34px Fredoka, sans-serif';
  g.fillStyle = att.attentive ? '#4dff88' : '#ff3b5c';
  g.fillText(att.attentive ? 'ATTENTIVE 💖' : `INATTENTIVE ${att.inattentiveSeconds.toFixed(1)}s`, 24, H - 28);
}

function drawGraph(c) {
  const g = c.getContext('2d');
  const W = c.width;
  const H = c.height;
  g.fillStyle = '#12061c';
  g.fillRect(0, 0, W, H);
  const y = (s) => H - 10 - s * (H - 20);
  g.setLineDash([8, 6]);
  g.lineWidth = 2;
  for (const [v, col] of [[CFG.ON_THRESHOLD, '#4dff88'], [CFG.OFF_THRESHOLD, '#ff3b5c']]) {
    g.strokeStyle = col;
    g.beginPath();
    g.moveTo(0, y(v));
    g.lineTo(W, y(v));
    g.stroke();
    g.fillStyle = col;
    g.font = '16px Inter, sans-serif';
    g.fillText(v.toFixed(2), W - 44, y(v) - 6);
  }
  g.setLineDash([]);
  const now = performance.now();
  g.lineWidth = 3;
  g.beginPath();
  history.forEach((p, i) => {
    const x = W - ((now - p.t) / 10000) * W;
    if (i === 0) g.moveTo(x, y(p.s));
    else g.lineTo(x, y(p.s));
  });
  g.strokeStyle = '#ff6fb5';
  g.stroke();
  g.fillStyle = '#fff';
  g.font = '16px Inter, sans-serif';
  g.fillText('attentionScore — last 10 s (hysteresis: attentive > 0.6 for 0.7 s, inattentive < 0.4)', 12, 22);
}

function readouts() {
  const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  const c = att.calib;
  return [
    `mode        ${att.mode}${att.forceAway ? ' (FORCED AWAY)' : ''}  ${att.delegate ?? ''}`,
    `state       ${att.attentive ? 'ATTENTIVE' : 'INATTENTIVE'} ${att.reason}`,
    `score       ${f(att.score)}  raw ${f(att.raw)}`,
    `faces       ${att.faces}`,
    '',
    `yaw         ${f(att.yaw, 1)}°   range [${f(c.yaw[0], 1)}, ${f(c.yaw[1], 1)}]`,
    `pitch       ${f(att.pitch, 1)}°   range [${f(c.pitch[0], 1)}, ${f(c.pitch[1], 1)}]`,
    `roll        ${f(att.roll, 1)}°`,
    `gaze H      ${f(att.gh, 3)}   range [${f(c.gh[0])}, ${f(c.gh[1])}]`,
    `gaze V      ${f(att.gv, 3)}   range [${f(c.gv[0])}, ${f(c.gv[1])}]`,
    `eyes ok     ${att.eyesOk}`,
    `blink L/R   ${f(att.blinkL)} / ${f(att.blinkR)}`,
    `smile       ${f(att.smile)}`,
    '',
    `fps         ${f(att.fps, 1)}`,
    `inference   ${f(att.inferMs, 1)} ms`,
    `brightness  ${f(att.brightness, 0)}`,
    `calibration ${c.source}`,
  ].join('\n');
}
