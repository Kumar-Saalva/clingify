// Clingy Cursor. Browsers can't move the real cursor, so we hide it, draw a
// fake one on a canvas, drive it from Pointer Lock deltas (or the real mouse
// when unlocked) and re-dispatch clicks at the fake position.
//
// `pointer` is the single source of truth for "where the user is pointing"
// for every gimmick (close button proximity, slingshot, hover…), whether or
// not the Clingy Cursor is enabled.
import { bus, state, isRunning } from './state.js';
import { $, $$, h, toast, clamp, rand } from './ui.js';
import { LINES } from './data/fallbacks.js';

export const pointer = { x: innerWidth / 2, y: innerHeight / 2, down: false, hoverEl: null };

const CFG = {
  HER_OFFSET: { x: -30, y: 22 },
  SPRING: 38, // spring stiffness (per second²-ish)
  DAMP: 9,
  YANK_SPEED: 2400, // px/s that counts as "running away"
  YANK_STRETCH: 150,
  GRAVITY_PULL: 22, // px/s drift toward album art / chat
  GRAVITY_RESIST: 1.3, // moving away takes 30% more movement
  LOOKAWAY_PULL: 42,
  GRAB_RADIUS: 80,
  GRABS_PER_STAGE: 3,
  HEAVY_RADIUS: 260,
  HEAVY_FULL_AFTER: 5, // seconds until the heavy cursor is back to normal speed
};

let enabled = false;
let locked = false;
let wantLock = false;
let destroyed = false;
let quietUnlock = false;
const real = { x: 0, y: 0, has: false };
const her = { x: innerWidth / 2 - 40, y: innerHeight / 2 + 30, vx: 0, vy: 0 };
let speed = 0;
let lastMoveAt = 0;
let heavyEl = null;
let heavyNear = 0;
let invertUntil = 0;
let invertBanner = null;
let invertUsedThisPhase = false;
let grab = null;
let grabsThisStage = 0;
let lastGrabAt = 0;
let lastYankAt = 0;
let lastSlowToastAt = 0;
let trail = [];
let passthrough = true;
let downTarget = null;
let closeTargets = [];
let closeTargetsAt = 0;
let canvas;
let g;
let dpr = 1;
let lastFrame = performance.now();

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const centre = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, visible: r.width > 0 && r.height > 0 };
};

function setPointer(x, y) {
  pointer.x = clamp(x, 0, innerWidth - 1);
  pointer.y = clamp(y, 0, innerHeight - 1);
  bus.emit('pointer:move', pointer);
}

// ---------------------------------------------------------------- behaviours
const invertActive = () => performance.now() < invertUntil;
const gravityActive = () => enabled && isRunning() && (state.mood === 'CLINGY' || state.mood === 'UNHINGED');
function gravityTarget() {
  const chatBig = document.body.classList.contains('chat-expanded');
  const el = chatBig ? $('#chat') : $('#album-art');
  return el ? centre(el) : null;
}

function applyDelta(dx, dy) {
  if (grab) return;
  let mx = dx;
  let my = dy;
  if (invertActive()) {
    mx = -mx;
    my = -my;
  }
  if (heavyEl && heavyEl.isConnected) {
    const c = centre(heavyEl);
    if (dist(pointer, c) < CFG.HEAVY_RADIUS) {
      const f = 0.25 + 0.75 * Math.min(1, heavyNear / CFG.HEAVY_FULL_AFTER);
      mx *= f;
      my *= f;
    }
  }
  if (gravityActive()) {
    const t = gravityTarget();
    if (t) {
      const len = Math.hypot(t.x - pointer.x, t.y - pointer.y) || 1;
      if ((mx * (t.x - pointer.x) + my * (t.y - pointer.y)) / len < 0) {
        mx /= CFG.GRAVITY_RESIST;
        my /= CFG.GRAVITY_RESIST;
      }
    }
  }
  const now = performance.now();
  const dt = Math.max(1, now - lastMoveAt) / 1000;
  lastMoveAt = now;
  speed = speed * 0.7 + (Math.hypot(mx, my) / dt) * 0.3;
  if (locked && pointer.y <= 3 && my < -6) bus.emit('cursor:exitTop');
  setPointer(pointer.x + mx, pointer.y + my);
}

function startInvert(sec = 5) {
  if (!enabled || invertActive()) return;
  invertUsedThisPhase = true;
  invertUntil = performance.now() + sec * 1000;
  toast(LINES.backwards.text, { ms: 3500, kind: 'warn' });
  bus.emit('cursor:inverted', { sec });
  invertBanner?.remove();
  invertBanner = h('div.invert-banner', {}, '');
  $('#overlay-root').append(invertBanner);
}

function maybeGrab(now) {
  if (!enabled || !isRunning() || grab) return;
  if (grabsThisStage >= CFG.GRABS_PER_STAGE || now - lastGrabAt < 2500) return;
  if (now - closeTargetsAt > 300) {
    closeTargets = $$('.close-x');
    closeTargetsAt = now;
  }
  for (const el of closeTargets) {
    const c = centre(el);
    if (!c.visible) continue;
    if (dist(pointer, c) < CFG.GRAB_RADIUS + Math.max(c.w, c.h) / 2) {
      const stay = [...$$('.stay-btn')].find((b) => centre(b).visible);
      const target = stay || $('#btn-play');
      if (!target) return;
      const to = centre(target);
      grab = { from: { x: pointer.x, y: pointer.y }, to, t0: now, dur: 550 };
      grabsThisStage++;
      lastGrabAt = now;
      toast('nope 🙂', { ms: 1400 });
      bus.emit('cursor:grabbed');
      return;
    }
  }
}

// ---------------------------------------------------------------- frame loop
function frame(now) {
  if (destroyed) return;
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const tags = [];

  if (enabled) {
    tags.push('hand-holding');
    // Drift back to the real mouse when nothing is pulling (unlocked mode),
    // so clicks line up again.
    const pulling = grab || invertActive() || gravityActive() || (heavyEl && dist(pointer, centre(heavyEl)) < CFG.HEAVY_RADIUS) || (isRunning() && !state.attentive);
    if (!locked && real.has && !pulling) {
      const k = Math.min(1, dt * 6);
      if (dist(pointer, real) > 0.5) setPointer(pointer.x + (real.x - pointer.x) * k, pointer.y + (real.y - pointer.y) * k);
    }
    if (grab) {
      tags.push('close-grab');
      const k = Math.min(1, (now - grab.t0) / grab.dur);
      const e = 1 - Math.pow(1 - k, 3);
      setPointer(grab.from.x + (grab.to.x - grab.from.x) * e, grab.from.y + (grab.to.y - grab.from.y) * e);
      if (k >= 1) grab = null;
    } else {
      if (gravityActive()) {
        tags.push('gravity');
        const t = gravityTarget();
        if (t) {
          const len = Math.hypot(t.x - pointer.x, t.y - pointer.y);
          if (len > 40) setPointer(pointer.x + ((t.x - pointer.x) / len) * CFG.GRAVITY_PULL * dt, pointer.y + ((t.y - pointer.y) / len) * CFG.GRAVITY_PULL * dt);
        }
      }
      if (isRunning() && !state.attentive) {
        tags.push('drift-to-webcam');
        const cam = $('#cam-bubble');
        if (cam) {
          const c = centre(cam);
          const len = Math.hypot(c.x - pointer.x, c.y - pointer.y);
          if (len > 60) setPointer(pointer.x + ((c.x - pointer.x) / len) * CFG.LOOKAWAY_PULL * dt, pointer.y + ((c.y - pointer.y) / len) * CFG.LOOKAWAY_PULL * dt);
        }
      }
      maybeGrab(now);
    }
    if (heavyEl && heavyEl.isConnected) {
      if (dist(pointer, centre(heavyEl)) < CFG.HEAVY_RADIUS) {
        heavyNear += dt;
        tags.push('heavy');
      }
    }
    if (invertActive()) {
      tags.push('INVERTED');
      if (invertBanner) invertBanner.textContent = `🔄 everything's backwards: ${Math.ceil((invertUntil - now) / 1000)}s`;
    } else if (invertBanner) {
      invertBanner.remove();
      invertBanner = null;
      toast('okay. controls back. I was just upset 🥺');
    }

    // Her heart: spring physics toward your hand.
    const love = state.mood === 'LOVE_BOMBING';
    if (love) tags.push('love-bomb');
    const off = love ? { x: -12, y: 10 } : CFG.HER_OFFSET;
    const tx = pointer.x + off.x;
    const ty = pointer.y + off.y;
    her.vx += ((tx - her.x) * CFG.SPRING - her.vx * CFG.DAMP) * dt;
    her.vy += ((ty - her.y) * CFG.SPRING - her.vy * CFG.DAMP) * dt;
    her.x += her.vx * dt;
    her.y += her.vy * dt;

    // Running away fast stretches the band; she yanks you back a little.
    speed *= Math.pow(0.02, dt);
    const stretch = Math.hypot(her.x - pointer.x, her.y - pointer.y);
    if (!grab && speed > CFG.YANK_SPEED && stretch > CFG.YANK_STRETCH && now - lastYankAt > 3000 && isRunning()) {
      lastYankAt = now;
      setPointer(pointer.x + (her.x - pointer.x) * 0.18, pointer.y + (her.y - pointer.y) * 0.18);
      if (now - lastSlowToastAt > 12000) {
        lastSlowToastAt = now;
        toast(LINES.slowDown.text, { ms: 2200 });
      }
    }
    if (love && Math.random() < 0.5) trail.push({ x: pointer.x + rand(-6, 6), y: pointer.y + rand(-6, 6), life: 1 });
    draw(now, stretch, love);
  }

  updateHover();
  state.cursorBehaviour = enabled ? `${locked ? 'locked' : 'unlocked'}: ${tags.join(', ')}` : 'off (native cursor)';
  requestAnimationFrame(frame);
}

function updateHover() {
  const el = document.elementFromPoint(pointer.x, pointer.y);
  const target = el?.closest?.('button, a, input, textarea, label, [data-hover], .tile, .close-x, li') ?? null;
  if (target !== pointer.hoverEl) {
    pointer.hoverEl?.classList?.remove('fake-hover');
    pointer.hoverEl = target;
    target?.classList?.add('fake-hover');
    bus.emit('pointer:hover', target);
  }
}

// ---------------------------------------------------------------- drawing
function heartPath(x, y, s) {
  g.beginPath();
  g.moveTo(x, y + s * 0.35);
  g.bezierCurveTo(x - s * 1.1, y - s * 0.35, x - s * 0.5, y - s * 1.1, x, y - s * 0.45);
  g.bezierCurveTo(x + s * 0.5, y - s * 1.1, x + s * 1.1, y - s * 0.35, x, y + s * 0.35);
  g.closePath();
}

function draw(now, stretch, love) {
  const scale = state.projector ? 1.7 : 1.15;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, innerWidth, innerHeight);

  // Heart trail while love-bombing.
  trail = trail.filter((p) => (p.life -= 0.02) > 0);
  for (const p of trail) {
    g.globalAlpha = p.life * 0.8;
    g.fillStyle = '#ff6fb5';
    heartPath(p.x, p.y - (1 - p.life) * 30, 6 * scale);
    g.fill();
  }
  g.globalAlpha = 1;

  // Wobbly dotted "holding hands" band.
  const mx = (her.x + pointer.x) / 2;
  const my = (her.y + pointer.y) / 2;
  const nx = -(pointer.y - her.y);
  const ny = pointer.x - her.x;
  const nl = Math.hypot(nx, ny) || 1;
  const wob = Math.sin(now / 140) * Math.min(28, 6 + stretch * 0.12);
  g.strokeStyle = stretch > 140 ? '#ff3060' : 'rgba(255,120,190,.9)';
  g.lineWidth = (stretch > 140 ? 3 : 2) * scale;
  g.setLineDash([4 * scale, 6 * scale]);
  g.lineDashOffset = -now / 40;
  g.beginPath();
  g.moveTo(her.x, her.y);
  g.quadraticCurveTo(mx + (nx / nl) * wob, my + (ny / nl) * wob, pointer.x + 2, pointer.y + 2);
  g.stroke();
  g.setLineDash([]);

  // Her cursor: a glowing pink heart (pulses while love-bombing).
  const pulse = love ? 1 + 0.25 * Math.sin(now / 120) : 1 + 0.06 * Math.sin(now / 300);
  g.save();
  g.shadowColor = '#ff2d75';
  g.shadowBlur = 18;
  g.fillStyle = '#ff3d8b';
  heartPath(her.x, her.y, 11 * scale * pulse);
  g.fill();
  g.restore();

  // Your cursor: a normal arrow.
  const s = scale * (love ? 1 + 0.12 * Math.sin(now / 120) : 1);
  const pts = [[0, 0], [0, 17], [4.5, 13], [7.5, 19.5], [10, 18.5], [7, 12.5], [12.5, 12.5]];
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(pointer.x + x * s, pointer.y + y * s) : g.moveTo(pointer.x + x * s, pointer.y + y * s)));
  g.closePath();
  g.fillStyle = invertActive() ? '#ffe14d' : '#fff';
  g.strokeStyle = '#111';
  g.lineWidth = 1.4;
  g.fill();
  g.stroke();
}

function resize() {
  dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  canvas.style.width = `${innerWidth}px`;
  canvas.style.height = `${innerHeight}px`;
}

// ---------------------------------------------------------------- click re-dispatch
function targetAt() {
  return document.elementFromPoint(pointer.x, pointer.y);
}

function fire(t, type) {
  const opts = {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: pointer.x,
    clientY: pointer.y,
    screenX: pointer.x,
    screenY: pointer.y,
    button: 0,
    buttons: /down/.test(type) ? 1 : 0,
    view: window,
  };
  const ev = type.startsWith('pointer')
    ? new PointerEvent(type, { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true })
    : new MouseEvent(type, opts);
  t.dispatchEvent(ev);
}

function focusOrBlur(t) {
  const f = t.closest?.('input, textarea, select, [contenteditable="true"]');
  if (f) f.focus();
  else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur?.();
}

function onPointerDown(e) {
  if (!e.isTrusted || destroyed) return;
  if (!locked) {
    if (!real.has) setPointer(e.clientX, e.clientY);
    real.x = e.clientX;
    real.y = e.clientY;
    real.has = true;
  }
  if (!enabled) {
    setPointer(e.clientX, e.clientY);
    pointer.down = true;
    bus.emit('pointer:down', pointer);
    return;
  }
  if (wantLock && !locked && !state.killed) requestLock();
  passthrough = !locked && dist(real, pointer) < 4;
  pointer.down = true;
  bus.emit('pointer:down', pointer);
  if (passthrough) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const t = targetAt();
  downTarget = t;
  if (t) {
    fire(t, 'pointerdown');
    fire(t, 'mousedown');
    focusOrBlur(t);
  }
}

function onPointerUp(e) {
  if (!e.isTrusted || destroyed) return;
  pointer.down = false;
  bus.emit('pointer:up', pointer);
  if (!enabled || passthrough) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const t = targetAt();
  if (t) {
    fire(t, 'pointerup');
    fire(t, 'mouseup');
    if (downTarget && (t === downTarget || downTarget.contains(t) || t.contains(downTarget))) fire(t, 'click');
  }
  downTarget = null;
}

function blockTrustedMouse(e) {
  if (!e.isTrusted || !enabled || destroyed || passthrough) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}

function onMouseMove(e) {
  if (destroyed) return;
  if (locked) {
    applyDelta(e.movementX || 0, e.movementY || 0);
    return;
  }
  if (!real.has) {
    // First sighting of the real mouse (startup, or after pointer lock was lost): snap to it.
    real.x = e.clientX;
    real.y = e.clientY;
    real.has = true;
    setPointer(real.x, real.y);
    return;
  }
  const dx = e.clientX - real.x;
  const dy = e.clientY - real.y;
  real.x = e.clientX;
  real.y = e.clientY;
  if (!enabled) setPointer(real.x, real.y);
  else applyDelta(dx, dy);
}

function onWheel(e) {
  if (!enabled || destroyed) return;
  if (!locked && dist(real, pointer) < 4) return;
  e.preventDefault();
  let el = targetAt();
  while (el && el !== document.body) {
    const cs = getComputedStyle(el);
    if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight) {
      el.scrollBy(0, e.deltaY);
      return;
    }
    el = el.parentElement;
  }
}

function onLockChange() {
  locked = Boolean(document.pointerLockElement);
  if (!locked) {
    real.has = false;
    if (enabled && !quietUnlock && isRunning()) toast(LINES.cantEscape.text);
    quietUnlock = false;
  }
}

function requestLock() {
  if (locked || !document.documentElement.requestPointerLock) return;
  try {
    const p = document.documentElement.requestPointerLock();
    p?.catch?.(() => {});
  } catch {
    /* lock refused (e.g. cooldown after Esc) — retry on next click */
  }
}

// ---------------------------------------------------------------- public API
export const cursor = {
  CFG,
  init() {
    canvas = $('#cursor-canvas');
    g = canvas.getContext('2d');
    resize();
    addEventListener('resize', resize);
    addEventListener('pointerdown', onPointerDown, true);
    addEventListener('pointerup', onPointerUp, true);
    for (const t of ['mousedown', 'mouseup', 'click', 'dblclick', 'auxclick']) addEventListener(t, blockTrustedMouse, true);
    addEventListener('mousemove', onMouseMove, true);
    addEventListener('wheel', onWheel, { capture: true, passive: false });
    document.addEventListener('pointerlockchange', onLockChange);
    bus.on('mood:changed', ({ mood }) => {
      if (mood !== 'UNHINGED') {
        invertUsedThisPhase = false;
        return;
      }
      setTimeout(() => {
        if (state.mood === 'UNHINGED' && !invertUsedThisPhase && isRunning()) startInvert(5);
      }, rand(3000, 8000));
    });
    bus.on('close:stage', () => {
      grabsThisStage = 0;
    });
    requestAnimationFrame(frame);
  },
  enable({ lock = true } = {}) {
    if (destroyed) return;
    enabled = true;
    wantLock = lock;
    document.documentElement.classList.add('clingy-cursor');
    canvas.style.display = 'block';
    her.x = pointer.x - 40;
    her.y = pointer.y + 30;
    if (lock) requestLock();
  },
  disable() {
    enabled = false;
    wantLock = false;
    quietUnlock = true;
    if (document.pointerLockElement) document.exitPointerLock();
    document.documentElement.classList.remove('clingy-cursor');
    if (canvas) {
      canvas.style.display = 'none';
      g.clearRect(0, 0, canvas.width, canvas.height);
    }
    if (real.has) setPointer(real.x, real.y);
  },
  toggle() {
    if (enabled) this.disable();
    else this.enable();
    toast(`Clingy Cursor ${enabled ? 'ON 💞' : 'off'}`);
  },
  get enabled() {
    return enabled;
  },
  get locked() {
    return locked;
  },
  /** Leave pointer lock without the "you can't escape me" toast (permission prompts need the real cursor). */
  releaseForPrompt() {
    if (!document.pointerLockElement) return;
    quietUnlock = true;
    document.exitPointerLock();
  },
  setHeavy(el) {
    heavyEl = el;
    heavyNear = 0;
  },
  invert: startInvert,
  destroy() {
    this.disable();
    destroyed = true;
    invertBanner?.remove();
    canvas?.remove();
    state.cursorBehaviour = 'killed';
  },
};
