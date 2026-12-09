// Shared UI helpers: element builder, toasts, slam-in overlays, modals,
// fake OS notifications, screen shake, floating hearts, dimming.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const rand = (a, b) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const fmtClock = (d = new Date()) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const fmtTime = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** h('div.cls#id', {attrs, onclick}, ...children) */
export function h(tag, attrs = {}, ...children) {
  const [, name = 'div', rest = ''] = tag.match(/^([a-z0-9-]*)(.*)$/i) || [];
  const el = document.createElement(name || 'div');
  for (const part of rest.match(/[.#][^.#]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const roots = () => ({
  overlay: $('#overlay-root'),
  toast: $('#toast-root'),
  notif: $('#notif-root'),
  pin: $('#pin-root'),
});

// ---------------------------------------------------------------- toasts
export function toast(msg, { ms = 2800, kind = '' } = {}) {
  const el = h(`div.toast${kind ? '.' + kind : ''}`, {}, msg);
  roots().toast.append(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
  return el;
}

// ---------------------------------------------------------------- big slam-in text
export function bigText(text, { sub = '', ms = 0, cls = '' } = {}) {
  const el = h(`div.big-overlay${cls ? '.' + cls : ''}`, {}, h('div.big-text', {}, text), sub ? h('div.big-sub', {}, sub) : null);
  roots().overlay.append(el);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    el.classList.add('out');
    setTimeout(() => el.remove(), 350);
  };
  if (ms) setTimeout(close, ms);
  return { el, close, setText: (t) => (el.querySelector('.big-text').textContent = t) };
}

// ---------------------------------------------------------------- modal
export function modal({ title = '', body = null, cls = '', closable = false, onClose } = {}) {
  const box = h('div.modal-box', {});
  const wrap = h(`div.modal${cls ? '.' + cls : ''}`, {}, box);
  if (title) box.append(h('div.modal-title', {}, title));
  const content = h('div.modal-content', {});
  box.append(content);
  if (typeof body === 'function') body(content);
  else if (body) content.append(body);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    wrap.classList.add('out');
    setTimeout(() => wrap.remove(), 300);
    onClose?.();
  };
  if (closable) box.prepend(h('button.modal-x', { onclick: close, title: 'Close' }, '×'));
  roots().overlay.append(wrap);
  return { el: wrap, box, content, close, get closed() { return closed; } };
}

// ---------------------------------------------------------------- fake OS notifications
export function notify(title, body = '', { icon = '💖', ms = 9000 } = {}) {
  const el = h('div.notif', {}, h('div.notif-icon', {}, icon), h('div', {}, h('div.notif-title', {}, title), body ? h('div.notif-body', {}, body) : null));
  roots().notif.prepend(el);
  const kids = roots().notif.children;
  while (kids.length > 6) kids[kids.length - 1].remove();
  if (ms) setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms);
  return el;
}
export function clearNotifs() {
  roots().notif.innerHTML = '';
}

// ---------------------------------------------------------------- effects
export function shake(level = 'md') {
  const app = document.body;
  app.classList.remove('shake-sm', 'shake-md', 'shake-lg');
  void app.offsetWidth;
  app.classList.add(`shake-${level}`);
  setTimeout(() => app.classList.remove(`shake-${level}`), 700);
}

export function flash(color = 'rgba(255,0,40,.55)') {
  const el = h('div.flash', { style: { background: color } });
  document.body.append(el);
  setTimeout(() => el.remove(), 700);
}

export function floatHearts(n = 24) {
  const glyphs = ['💖', '💗', '💕', '❤️', '💘', '🥺'];
  for (let i = 0; i < n; i++) {
    const el = h('div.float-heart', { style: { left: `${rand(2, 96)}vw`, animationDelay: `${rand(0, 1.2)}s`, fontSize: `${rand(1.4, 3.6)}rem` } }, pick(glyphs));
    document.body.append(el);
    setTimeout(() => el.remove(), 4200);
  }
}

export function heartBurst(x, y, n = 14) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const el = h('div.burst-heart', { style: { left: `${x}px`, top: `${y}px` } }, '💖');
    const dist = rand(60, 140);
    el.style.setProperty('--dx', `${Math.cos(a) * dist}px`);
    el.style.setProperty('--dy', `${Math.sin(a) * dist}px`);
    document.body.append(el);
    setTimeout(() => el.remove(), 1000);
  }
}

/** level 0 = normal, 0.6 = "screen dims to 40%" */
export function setDim(level) {
  $('#dim-layer').style.opacity = String(clamp(level, 0, 0.95));
}

export function clearOverlays() {
  roots().overlay.innerHTML = '';
  clearNotifs();
  roots().pin.innerHTML = '';
  setDim(0);
}

export function centerOf(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, r };
}
