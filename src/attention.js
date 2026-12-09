// Face & attention tracking: webcam → MediaPipe FaceLandmarker → head pose,
// iris gaze, blendshapes → smoothed attentionScore → hysteresis state machine.
//
// Events:
//   attention:score {score, raw, smile}      every processed frame
//   attention:sample {yaw,pitch,gh,gv,face}  every frame (for calibration)
//   attention:faces {count, box, boxes}      every frame
//   attention:lost {reason}
//   attention:inattentiveSeconds {seconds}   tick while inattentive
//   attention:returned {awaySeconds}
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { bus, state, stats, bump, note, isRunning, adjustHealth, addAffection } from './state.js';
import { $, toast } from './ui.js';
import { LINES } from './data/fallbacks.js';

// ------------------------------------------------------------------ tunables
// All live-tweakable from the debug panel (D).
export const CFG = {
  W_HEAD: 0.5,
  W_GAZE: 0.35,
  W_BLEND: 0.15,
  ON_THRESHOLD: 0.6, // become ATTENTIVE when score > this…
  ON_HOLD: 0.7, // …for this many seconds
  OFF_THRESHOLD: 0.4, // become INATTENTIVE when score < this
  OFF_HOLD: 0.25, // tiny debounce against single-frame glitches
  BLINK_CLOSED: 0.45, // eyeBlink blendshape above this = eye closed
  BLINK_MAX: 1.5, // closed longer than this = "sleeping on me"
  DROPOUT_MAX: 0.5, // face lost longer than this = "where did you go"
  SOFT_YAW: 10, // degrees outside range until head score hits 0
  SOFT_PITCH: 8,
  SOFT_GAZE: 0.12,
  EYE_MIN_PX: 16, // eyes smaller than this (px) → trust head pose more
  MIN_CONF: 0.4,
  DARK_LUMA: 45,
  DEFAULT_YAW: 20,
  DEFAULT_PITCH: 15,
  EURO_MINCUTOFF: 1.2,
  EURO_BETA: 0.015,
};

const LOCAL_WASM = '/mediapipe/wasm';
const CDN_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm';
const LOCAL_MODEL = '/models/face_landmarker.task';
const CDN_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// ------------------------------------------------------------------ One Euro filter
class OneEuro {
  constructor(minCutoff = CFG.EURO_MINCUTOFF, beta = CFG.EURO_BETA, dCutoff = 1) {
    Object.assign(this, { minCutoff, beta, dCutoff, x: null, dx: 0, t: null });
  }
  alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  filter(v, t) {
    if (this.x === null) {
      this.x = v;
      this.t = t;
      return v;
    }
    const dt = Math.max(1e-3, (t - this.t) / 1000);
    this.t = t;
    const dv = (v - this.x) / dt;
    this.dx += this.alpha(this.dCutoff, dt) * (dv - this.dx);
    const cutoff = CFG.EURO_MINCUTOFF + CFG.EURO_BETA * Math.abs(this.dx);
    this.x += this.alpha(cutoff, dt) * (v - this.x);
    return this.x;
  }
  reset() {
    this.x = null;
  }
}

// ------------------------------------------------------------------ public state
export const att = {
  mode: 'starting', // starting | camera | manual
  ready: false,
  forceAway: false,
  attentive: true,
  score: 1,
  raw: 1,
  smile: 0,
  faces: 0,
  box: null,
  yaw: 0,
  pitch: 0,
  roll: 0,
  gh: 0.5,
  gv: 0.5,
  blinkL: 0,
  blinkR: 0,
  eyesOk: true,
  fps: 0,
  inferMs: 0,
  brightness: null,
  reason: '',
  inattentiveSeconds: 0,
  eyeContactSeconds: 0,
  last: null, // {landmarks, matrix, blend} of the primary face (nerd view, lie detector)
  calib: defaultCalib(),
};

export function defaultCalib() {
  return {
    source: 'default',
    yaw: [-CFG.DEFAULT_YAW, CFG.DEFAULT_YAW],
    pitch: [-CFG.DEFAULT_PITCH, CFG.DEFAULT_PITCH],
    gh: [0.36, 0.64],
    gv: [0.2, 0.8],
  };
}

let video;
let stream = null;
let landmarker = null;
let lastTs = 0;
let busy = false;
let frameCount = 0;
let fpsAt = performance.now();
let lastCenter = null;
let noFaceFor = 0;
let closedFor = 0;
let lastOpenScore = 1;
let lastFrameAt = 0;
let firstFaceSeen = false;
let errors = 0;
let darkWarned = 0;
let loweredConf = false;
let startedAt = 0;
let onTimer = 0;
let offTimer = 0;
let inattentiveSince = 0;
let attentiveSince = performance.now();
let affectionAcc = 0;
const filters = { yaw: new OneEuro(), pitch: new OneEuro(), gh: new OneEuro(), gv: new OneEuro() };
const lumaCanvas = document.createElement('canvas');
lumaCanvas.width = 40;
lumaCanvas.height = 30;

// ------------------------------------------------------------------ setup
export async function startCamera() {
  video = $('#cam-video');
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: 'user' },
      audio: false,
    });
  } catch (e) {
    note(`camera denied/unavailable: ${e.name}`);
    setManual('camera denied');
    return false;
  }
  video.srcObject = stream;
  await video.play().catch(() => {});
  document.body.classList.add('has-camera');
  return true;
}

export async function loadModel() {
  const tryCreate = async (wasm, model, delegate) => {
    const files = await FilesetResolver.forVisionTasks(wasm);
    return FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: model, delegate },
      runningMode: 'VIDEO',
      numFaces: 2,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: CFG.MIN_CONF,
      minFacePresenceConfidence: CFG.MIN_CONF,
      minTrackingConfidence: CFG.MIN_CONF,
    });
  };
  const attempts = [
    [LOCAL_WASM, LOCAL_MODEL, 'GPU'],
    [LOCAL_WASM, LOCAL_MODEL, 'CPU'],
    [CDN_WASM, CDN_MODEL, 'GPU'],
    [CDN_WASM, CDN_MODEL, 'CPU'],
  ];
  for (const [wasm, model, delegate] of attempts) {
    try {
      landmarker = await tryCreate(wasm, model, delegate);
      note(`FaceLandmarker ready (${delegate}, ${wasm.startsWith('/') ? 'local' : 'cdn'})`);
      att.delegate = delegate;
      return true;
    } catch (e) {
      console.warn('[attention] model load failed', wasm, delegate, e);
    }
  }
  note('FaceLandmarker failed to load → MANUAL mode');
  setManual('model failed');
  return false;
}

/** Starts processing frames + the state-machine tick. Safe to call once. */
export function startTracking() {
  startedAt = performance.now();
  if (landmarker && stream) {
    att.mode = 'camera';
    att.ready = true;
    scheduleFrame();
  }
  setInterval(tick, 100);
  setInterval(checkBrightness, 1500);
}

export function setManual(reason) {
  if (att.mode === 'manual') return;
  att.mode = 'manual';
  att.ready = true;
  att.score = 1;
  note(`MANUAL mode (${reason}) — press L to toggle "looking away"`);
  bus.emit('attention:manual', { reason });
}

export function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  att.mode = 'manual';
  document.body.classList.remove('has-camera');
}

export function hasCamera() {
  return Boolean(stream) && att.mode === 'camera';
}

function scheduleFrame() {
  if (!stream || state.killed) return;
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => processFrame());
  else requestAnimationFrame(() => processFrame());
}

// ------------------------------------------------------------------ per-frame processing
const P = (lm, i) => lm[i];
function ratio(p, a, b) {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy || 1e-6;
  return ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2;
}

function bboxOf(lm) {
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (let i = 0; i < lm.length; i += 4) {
    const p = lm[i];
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

function poseFromMatrix(m) {
  // Column-major 4x4. R = Ry(yaw)·Rx(pitch)·Rz(roll).
  const d = m.data;
  const r10 = d[1], r11 = d[5];
  const r02 = d[8], r12 = d[9], r22 = d[10];
  const deg = 180 / Math.PI;
  return {
    yaw: Math.atan2(r02, r22) * deg,
    pitch: Math.asin(Math.max(-1, Math.min(1, -r12))) * deg,
    roll: Math.atan2(r10, r11) * deg,
  };
}

function blendMapOf(cats) {
  const out = {};
  for (const c of cats || []) out[c.categoryName] = c.score;
  return out;
}

function closeness(v, [lo, hi], soft) {
  if (v >= lo && v <= hi) return 1;
  const d = v < lo ? lo - v : v - hi;
  return Math.max(0, 1 - d / soft);
}

function processFrame() {
  if (state.killed || !stream) return;
  scheduleFrame();
  if (busy || !landmarker || video.readyState < 2) return;
  busy = true;
  const now = performance.now();
  const ts = Math.max(lastTs + 1, now);
  lastTs = ts;
  let res;
  try {
    res = landmarker.detectForVideo(video, ts);
    errors = 0;
  } catch (e) {
    errors++;
    state.lastError = `landmarker: ${e.message}`;
    if (errors > 30) setManual('repeated detection errors');
    busy = false;
    return;
  }
  att.inferMs = performance.now() - now;
  const dt = lastFrameAt ? Math.min(0.2, (now - lastFrameAt) / 1000) : 0.033;
  lastFrameAt = now;
  frameCount++;
  if (now - fpsAt > 1000) {
    att.fps = (frameCount * 1000) / (now - fpsAt);
    frameCount = 0;
    fpsAt = now;
  }

  const faces = res.faceLandmarks || [];
  att.faces = faces.length;
  let primary = -1;
  const boxes = faces.map(bboxOf);
  if (faces.length) {
    if (lastCenter) {
      let best = Infinity;
      boxes.forEach((b, i) => {
        const d = Math.hypot(b.cx - lastCenter.x, b.cy - lastCenter.y);
        if (d < best) { best = d; primary = i; }
      });
    } else {
      let best = -1;
      boxes.forEach((b, i) => {
        if (b.w * b.h > best) { best = b.w * b.h; primary = i; }
      });
    }
  }
  bus.emit('attention:faces', { count: faces.length, box: primary >= 0 ? boxes[primary] : null, boxes });

  if (primary < 0) {
    att.last = null;
    noFaceFor += dt;
    if (!firstFaceSeen && now - startedAt > 10000 && att.mode === 'camera') setManual('no face found for 10 s');
    if (noFaceFor > CFG.DROPOUT_MAX) {
      att.raw = 0;
      att.score = 0;
      att.reason = 'gone';
      Object.values(filters).forEach((f) => f.reset());
    } // shorter dropouts keep the last score
    bus.emit('attention:sample', { face: false });
    bus.emit('attention:score', { score: att.score, raw: att.raw, smile: att.smile });
    busy = false;
    return;
  }

  firstFaceSeen = true;
  noFaceFor = 0;
  const lm = faces[primary];
  const box = boxes[primary];
  lastCenter = { x: box.cx, y: box.cy };
  att.box = box;
  const blend = blendMapOf(res.faceBlendshapes?.[primary]?.categories);
  const matrix = res.facialTransformationMatrixes?.[primary];
  att.last = { landmarks: lm, matrix, blend };

  // --- head pose
  const pose = matrix ? poseFromMatrix(matrix) : { yaw: 0, pitch: 0, roll: 0 };
  att.yaw = filters.yaw.filter(pose.yaw, now);
  att.pitch = filters.pitch.filter(pose.pitch, now);
  att.roll = pose.roll;

  // --- iris gaze (ratios inside each eye), weighted by how visible each eye is
  const vw = video.videoWidth || 640;
  const L = { c1: P(lm, 33), c2: P(lm, 133), up: P(lm, 159), lo: P(lm, 145), iris: P(lm, 468) };
  const R = { c1: P(lm, 362), c2: P(lm, 263), up: P(lm, 386), lo: P(lm, 374), iris: P(lm, 473) };
  const eye = (E) => {
    const width = Math.hypot(E.c2.x - E.c1.x, E.c2.y - E.c1.y);
    const open = Math.hypot(E.lo.x - E.up.x, E.lo.y - E.up.y);
    return {
      h: ratio(E.iris, E.c1, E.c2),
      v: ratio(E.iris, E.up, E.lo),
      px: width * vw,
      openness: open / (width || 1e-6),
    };
  };
  const el = eye(L);
  const er = eye(R);
  const wl = Math.max(0.05, el.px) * (el.openness > 0.12 ? 1 : 0.2);
  const wr = Math.max(0.05, er.px) * (er.openness > 0.12 ? 1 : 0.2);
  const gh = (el.h * wl + er.h * wr) / (wl + wr);
  const gv = (el.v * wl + er.v * wr) / (wl + wr);
  att.gh = filters.gh.filter(gh, now);
  att.gv = filters.gv.filter(gv, now);
  att.eyesOk = Math.max(el.px, er.px) >= CFG.EYE_MIN_PX;

  // --- blendshapes
  att.blinkL = blend.eyeBlinkLeft ?? 0;
  att.blinkR = blend.eyeBlinkRight ?? 0;
  att.smile = ((blend.mouthSmileLeft ?? 0) + (blend.mouthSmileRight ?? 0)) / 2;
  const look = Math.max(
    blend.eyeLookOutLeft ?? 0, blend.eyeLookOutRight ?? 0,
    blend.eyeLookInLeft ?? 0, blend.eyeLookInRight ?? 0,
    blend.eyeLookUpLeft ?? 0, blend.eyeLookUpRight ?? 0,
    blend.eyeLookDownLeft ?? 0, blend.eyeLookDownRight ?? 0,
  );

  bus.emit('attention:sample', { face: true, yaw: att.yaw, pitch: att.pitch, gh: att.gh, gv: att.gv, eyesOk: att.eyesOk });

  // --- score
  const c = att.calib;
  const headScore = Math.min(closeness(att.yaw, c.yaw, CFG.SOFT_YAW), closeness(att.pitch, c.pitch, CFG.SOFT_PITCH));
  const gazeScore = Math.min(closeness(att.gh, c.gh, CFG.SOFT_GAZE), closeness(att.gv, c.gv, CFG.SOFT_GAZE * 1.5));
  const blendScore = 1 - Math.max(0, Math.min(1, (look - 0.45) / 0.35));
  let wH = CFG.W_HEAD, wG = CFG.W_GAZE, wB = CFG.W_BLEND;
  if (!att.eyesOk) {
    // Eyes too small / glare → lean on head pose.
    wH += wG * 0.8;
    wG *= 0.2;
  }
  let score = (headScore * wH + gazeScore * wG + blendScore * wB) / (wH + wG + wB);
  att.raw = score;

  // --- blinks: short blinks never count; long closure = sleeping
  const closed = att.blinkL > CFG.BLINK_CLOSED && att.blinkR > CFG.BLINK_CLOSED;
  if (closed) {
    closedFor += dt;
    if (closedFor < CFG.BLINK_MAX) score = lastOpenScore;
    else {
      score = 0;
      att.reason = 'sleeping';
    }
  } else {
    closedFor = 0;
    lastOpenScore = score;
    att.reason = score < CFG.OFF_THRESHOLD ? 'looking away' : '';
  }
  att.score = score;
  bus.emit('attention:score', { score, raw: att.raw, smile: att.smile, head: headScore, gaze: gazeScore, blend: blendScore });
  busy = false;
}

// ------------------------------------------------------------------ state machine (10 Hz)
let lastTick = performance.now();
function tick() {
  if (state.killed) return;
  const now = performance.now();
  const dt = Math.min(0.5, (now - lastTick) / 1000);
  lastTick = now;

  let s;
  if (att.forceAway) s = 0;
  else if (att.mode !== 'camera') s = 1;
  else s = att.score; // if frames stall (tab hidden) the last score is simply held

  if (att.attentive) {
    if (s < CFG.OFF_THRESHOLD) {
      offTimer += dt;
      if (offTimer >= CFG.OFF_HOLD) goInattentive(now);
    } else offTimer = 0;
  } else if (s > CFG.ON_THRESHOLD) {
    onTimer += dt;
    if (onTimer >= CFG.ON_HOLD) goAttentive(now);
  } else onTimer = 0; // between thresholds: keep current state

  if (att.attentive) {
    att.eyeContactSeconds = (now - attentiveSince) / 1000;
    state.eyeContactSeconds = att.eyeContactSeconds;
    if (isRunning()) {
      if (att.eyeContactSeconds > stats.longestEyeContact) stats.longestEyeContact = att.eyeContactSeconds;
      affectionAcc += dt;
      if (affectionAcc >= 3) {
        affectionAcc -= 3;
        addAffection(1);
        adjustHealth(0.6);
      }
    }
  } else {
    att.inattentiveSeconds = (now - inattentiveSince) / 1000;
    state.inattentiveSeconds = att.inattentiveSeconds;
    if (isRunning()) {
      stats.totalInattentiveSeconds += dt;
      adjustHealth(-dt * 0.8);
    }
    bus.emit('attention:inattentiveSeconds', { seconds: att.inattentiveSeconds });
  }
}

function goInattentive(now) {
  att.attentive = false;
  state.attentive = false;
  onTimer = 0;
  offTimer = 0;
  affectionAcc = 0;
  inattentiveSince = now;
  att.inattentiveSeconds = 0;
  att.eyeContactSeconds = 0;
  state.eyeContactSeconds = 0;
  const reason = att.forceAway ? 'forced' : att.reason || 'looking away';
  att.reason = att.forceAway ? 'looking away' : reason;
  if (isRunning()) bump('timesLookedAway');
  updateLabel();
  bus.emit('attention:lost', { reason });
}

function goAttentive(now) {
  const away = (now - inattentiveSince) / 1000;
  att.attentive = true;
  state.attentive = true;
  onTimer = 0;
  offTimer = 0;
  attentiveSince = now;
  att.inattentiveSeconds = 0;
  state.inattentiveSeconds = 0;
  updateLabel();
  bus.emit('attention:returned', { awaySeconds: away });
}

function updateLabel() {
  const lbl = $('#cam-label');
  const bub = $('#cam-bubble');
  if (!lbl) return;
  if (att.attentive) {
    lbl.textContent = 'Looking at me 💖';
    bub.classList.remove('away');
  } else {
    lbl.textContent = att.reason === 'sleeping' ? 'ARE YOU SLEEPING?' : att.reason === 'gone' ? 'WHERE DID YOU GO' : 'WHERE ARE YOU LOOKING';
    bub.classList.add('away');
  }
}

export function toggleForceAway() {
  att.forceAway = !att.forceAway;
  toast(att.forceAway ? '👀 forced: looking away' : '👀 forced: looking at her');
  // Make the toggle feel instant in manual mode.
  if (!att.forceAway) onTimer = CFG.ON_HOLD;
}

// ------------------------------------------------------------------ environment checks
function checkBrightness() {
  if (!stream || !video || video.readyState < 2 || state.killed) return;
  const g = lumaCanvas.getContext('2d', { willReadFrequently: true });
  const b = att.box;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  try {
    if (b && att.last) g.drawImage(video, b.x * vw, b.y * vh, b.w * vw, b.h * vh, 0, 0, 40, 30);
    else g.drawImage(video, 0, 0, 40, 30);
    const d = g.getImageData(0, 0, 40, 30).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    att.brightness = sum / (d.length / 4);
  } catch {
    return;
  }
  if (att.brightness < CFG.DARK_LUMA && isRunning()) {
    if (performance.now() - darkWarned > 45000) {
      darkWarned = performance.now();
      toast(LINES.tooDark.text, { ms: 4000, kind: 'warn' });
      bus.emit('attention:dark');
    }
    if (!loweredConf && landmarker) {
      loweredConf = true;
      landmarker.setOptions({ minFaceDetectionConfidence: 0.25, minFacePresenceConfidence: 0.25, minTrackingConfidence: 0.25 }).catch?.(() => {});
      note('low light → lowered face confidence thresholds to 0.25');
    }
  }
}

// ------------------------------------------------------------------ helpers for other modules
/** JPEG data-URL snapshot of the webcam (mirrored), or a placeholder. Memory only. */
export function snapshot(w = 320, hgt = 240) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hgt;
  const g = c.getContext('2d');
  if (stream && video?.readyState >= 2) {
    g.translate(w, 0);
    g.scale(-1, 1);
    g.drawImage(video, 0, 0, w, hgt);
  } else {
    const grd = g.createLinearGradient(0, 0, w, hgt);
    grd.addColorStop(0, '#3b0b4f');
    grd.addColorStop(1, '#ff2d75');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, hgt);
    g.fillStyle = 'rgba(0,0,0,.45)';
    g.beginPath();
    g.arc(w / 2, hgt * 0.42, hgt * 0.17, 0, Math.PI * 2);
    g.fill();
    g.fillRect(w / 2 - hgt * 0.27, hgt * 0.62, hgt * 0.54, hgt * 0.4);
    g.fillStyle = '#fff';
    g.font = `bold ${hgt * 0.12}px sans-serif`;
    g.textAlign = 'center';
    g.fillText('camera off 🙄', w / 2, hgt * 0.95);
  }
  return c.toDataURL('image/jpeg', 0.8);
}

export function blendSnapshot() {
  return { ...(att.last?.blend || {}) };
}

export function getVideo() {
  return video;
}

// Small init for the label + manual-mode note.
export function initAttentionUI() {
  updateLabel();
  bus.on('attention:manual', () => {
    const lbl = $('#cam-label');
    if (lbl && !stream) lbl.textContent = 'camera off (manual) 🙄';
  });
}
