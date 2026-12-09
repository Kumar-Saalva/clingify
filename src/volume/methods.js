// Volume methods 1–6. Each: { id, name, comment, mount(container), unmount() }.
import { bus, state, isRunning, addAffection } from '../state.js';
import { $, h, toast, clamp } from '../ui.js';
import { player } from '../player.js';
import { att, hasCamera } from '../attention.js';
import { bargain } from './bargain.js';
import { her, herAmbient } from '../chat.js';
import { pointer } from '../cursor.js';
import { play } from '../sfx.js';
import { LINES } from '../data/fallbacks.js';

const setVol = (v, source) => player.setVolume(clamp(v, 0, 100), { source });
const stepper = (onUp, onDown, upLabel = '+10', downLabel = '−10') =>
  h('div.vol-steps', {}, h('button.vol-step', { onclick: onDown }, downLabel), h('button.vol-step', { onclick: onUp }, upLabel));

// 1 ---------------------------------------------------------------- bargaining
const bargainMethod = {
  id: 'bargain',
  name: 'Bargaining 💬',
  comment: { text: 'want volume? talk to me. we negotiate now.', emotion: 'smug' },
  mount(el) {
    el.append(h('button.vol-big', { onclick: () => bargain.start() }, '🔊 Negotiate'));
  },
  unmount() {},
};

// 2 ---------------------------------------------------------------- attention tax
let taxIv = null;
let taxWarned = false;
const tax = {
  id: 'tax',
  name: 'Attention Tax 👀',
  comment: { text: "look away and you pay. in bass. you don't deserve the bass.", emotion: 'sarcastic' },
  mount(el) {
    const status = h('div.vol-note', {}, 'paid in eye contact');
    el.append(status, stepper(() => (state.attentive ? setVol(state.volume + 10, 'tax+') : toast('look at me first 🙄')), () => setVol(state.volume - 10, 'tax-')));
    taxIv = setInterval(() => {
      if (!isRunning()) return;
      if (!state.attentive) {
        status.textContent = '💸 TAXED: you looked away';
        status.classList.add('bad');
        if (state.volume > 10.5) setVol(state.volume - (state.volume - 10) * 0.06, 'attention tax');
        if (!taxWarned) {
          taxWarned = true;
          herAmbient(LINES.dontDeserveBass.text, { emotion: 'sarcastic' });
        }
      } else {
        status.textContent = 'paid in eye contact';
        status.classList.remove('bad');
        taxWarned = false;
      }
    }, 200);
  },
  unmount() {
    clearInterval(taxIv);
  },
};

// 3 ---------------------------------------------------------------- smile-to-volume
let smileIv = null;
const smile = {
  id: 'smile',
  name: 'Smile-to-Volume 🙂',
  comment: { text: LINES.smileForMe.text, emotion: 'sweet' },
  mount(el) {
    const meter = h('div.mini-meter', {}, h('div.mini-fill'));
    const note = h('div.vol-note', {}, hasCamera() ? 'smile = volume' : 'camera off… smile anyway 🙄');
    el.append(note, meter);
    smileIv = setInterval(() => {
      if (!hasCamera()) return;
      const target = clamp((att.smile / 0.7) * 100, 0, 100);
      meter.firstChild.style.width = `${target}%`;
      setVol(state.volume + (target - state.volume) * 0.15, 'smile');
    }, 150);
  },
  unmount() {
    clearInterval(smileIv);
  },
};

// 4 ---------------------------------------------------------------- physics slingshot
function openSlingshot() {
  const W = 760;
  const H = 440;
  const cv = h('canvas.sling-canvas', { width: W, height: H });
  const msg = h('div.demand-sub', {}, 'drag the heart back and let go. where it hits the bar = volume.');
  const close = h('button.btn-ghost', {}, 'cancel');
  const wrap = h('div.demand-overlay', {}, h('div.demand-card.wide', {}, h('div.demand-title', {}, '🎯 Slingshot your volume'), msg, cv, close));
  $('#overlay-root').append(wrap);
  const g = cv.getContext('2d');
  const home = { x: 140, y: 300 };
  const bar = { x: 650, top: 50, bottom: 390 };
  let ball = { ...home };
  let drag = false;
  let flying = null;
  let landed = null;
  let raf = 0;
  const local = () => {
    const r = cv.getBoundingClientRect();
    return { x: ((pointer.x - r.left) / r.width) * W, y: ((pointer.y - r.top) / r.height) * H };
  };
  cv.addEventListener('pointerdown', () => {
    if (flying) return;
    const p = local();
    if (Math.hypot(p.x - ball.x, p.y - ball.y) < 60) drag = true;
  });
  const offMove = bus.on('pointer:move', () => {
    if (!drag) return;
    const p = local();
    const dx = p.x - home.x;
    const dy = p.y - home.y;
    const len = Math.hypot(dx, dy);
    const k = len > 150 ? 150 / len : 1;
    ball = { x: home.x + dx * k, y: home.y + dy * k };
  });
  const offUp = bus.on('pointer:up', () => {
    if (!drag) return;
    drag = false;
    flying = { x: ball.x, y: ball.y, vx: (home.x - ball.x) * 7, vy: (home.y - ball.y) * 7 };
  });
  const finish = () => {
    cancelAnimationFrame(raf);
    offMove();
    offUp();
    wrap.remove();
  };
  close.addEventListener('click', finish);
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    if (flying && !landed) {
      flying.vy += 700 * dt;
      flying.x += flying.vx * dt;
      flying.y += flying.vy * dt;
      ball = { x: flying.x, y: flying.y };
      if (flying.x >= bar.x) {
        const y = flying.y;
        const v = y < bar.top || y > bar.bottom ? null : Math.round(((bar.bottom - y) / (bar.bottom - bar.top)) * 100);
        landed = { y, v };
        if (v == null) {
          msg.textContent = 'you missed me. typical. 💔';
          her(LINES.missedMe.text, { emotion: 'sarcastic' });
          setVol(5, 'slingshot miss');
        } else {
          msg.textContent = `landed at ${v}% 💖`;
          setVol(v, 'slingshot');
          play('ping', { volume: 0.5 });
        }
        setTimeout(finish, 1600);
      } else if (flying.y > H + 40 || flying.x < -40) {
        landed = { y: H, v: null };
        msg.textContent = 'you missed me. typical. 💔';
        setVol(5, 'slingshot miss');
        setTimeout(finish, 1600);
      }
    }
    // draw
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#1a0826';
    g.fillRect(0, 0, W, H);
    const grd = g.createLinearGradient(0, bar.bottom, 0, bar.top);
    grd.addColorStop(0, '#3b0b4f');
    grd.addColorStop(1, '#ff2d75');
    g.fillStyle = grd;
    g.fillRect(bar.x, bar.top, 30, bar.bottom - bar.top);
    g.fillStyle = '#fff';
    g.font = '18px Inter, sans-serif';
    g.fillText('100', bar.x + 38, bar.top + 6);
    g.fillText('0', bar.x + 38, bar.bottom);
    if (landed?.v != null) {
      g.fillStyle = '#ffe14d';
      g.fillRect(bar.x - 6, landed.y - 3, 42, 6);
    }
    g.strokeStyle = '#ff6fb5';
    g.lineWidth = 4;
    if (!flying) {
      g.beginPath();
      g.moveTo(home.x - 40, home.y - 10);
      g.lineTo(ball.x, ball.y);
      g.lineTo(home.x + 40, home.y - 10);
      g.stroke();
    }
    g.font = '46px serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('💖', ball.x, ball.y);
    g.textAlign = 'start';
    g.textBaseline = 'alphabetic';
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
}
const slingshot = {
  id: 'slingshot',
  name: 'Slingshot 🎯',
  comment: { text: 'aim for my heart. or the volume bar. same thing.', emotion: 'smug' },
  mount(el) {
    el.append(h('button.vol-big', { onclick: openSlingshot }, '🎯 Slingshot'));
  },
  unmount() {},
};

// 5 ---------------------------------------------------------------- drifting knob
let knobOffs = [];
let driftTimer = null;
let driftRaf = 0;
const knob = {
  id: 'knob',
  name: 'Drifting Knob 🎛',
  comment: { text: "set it wherever you want. it'll come back to my favourite.", emotion: 'smug' },
  mount(el) {
    const dial = h('div.knob', { 'data-hover': '' }, h('div.knob-mark'));
    const val = h('div.vol-note', {}, 'drag ↕');
    el.append(dial, val);
    const render = () => (dial.style.transform = `rotate(${-135 + (state.volume / 100) * 270}deg)`);
    render();
    let dragging = false;
    let startY = 0;
    let startV = 0;
    dial.addEventListener('pointerdown', () => {
      dragging = true;
      startY = pointer.y;
      startV = state.volume;
      clearTimeout(driftTimer);
      cancelAnimationFrame(driftRaf);
    });
    knobOffs.push(
      bus.on('pointer:move', () => {
        if (!dragging) return;
        setVol(startV + (startY - pointer.y) * 0.6, 'knob');
      }),
      bus.on('pointer:up', () => {
        if (!dragging) return;
        dragging = false;
        driftTimer = setTimeout(async () => {
          if (Math.abs(state.volume - 37) < 2) return;
          play('sigh', { volume: 0.5 });
          if (Math.random() < 0.3) herAmbient(LINES.favouriteLevel.text, { emotion: 'sad' });
          const drift = () => {
            setVol(state.volume + (37 - state.volume) * 0.03, 'drift');
            if (Math.abs(state.volume - 37) > 0.5) driftRaf = requestAnimationFrame(drift);
          };
          drift();
        }, 2500);
      }),
      bus.on('volume:changed', render),
    );
  },
  unmount() {
    knobOffs.forEach((f) => f());
    knobOffs = [];
    clearTimeout(driftTimer);
    cancelAnimationFrame(driftRaf);
  },
};

// 6 ---------------------------------------------------------------- affection points
let pointsOff = null;
const points = {
  id: 'points',
  name: 'Affection Points 💗',
  comment: { text: 'every ten percent costs five points. 1 point per 3 seconds of eye contact. earn it.', emotion: 'smug' },
  mount(el) {
    const label = h('div.vol-note', {}, '');
    const render = () => (label.textContent = `💗 ${state.affection} pts`);
    render();
    el.append(
      label,
      stepper(
        () => {
          if (state.affection < 5) {
            toast(`${LINES.earnIt.text} (need 5, you have ${state.affection})`);
            return;
          }
          addAffection(-5);
          setVol(state.volume + 10, 'bought');
        },
        () => setVol(state.volume - 10, 'free'),
        '+10% (5💗)',
        '−10%',
      ),
    );
    pointsOff = bus.on('affection:changed', render);
  },
  unmount() {
    pointsOff?.();
  },
};

export const METHODS = [bargainMethod, tax, smile, slingshot, knob, points];
