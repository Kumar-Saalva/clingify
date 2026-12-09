// Volume area: shows the current method, rotates it every song, and offers a
// "Volume method" menu that sometimes refuses to change. Hotkeys 1–6.
import { bus, state, isRunning } from '../state.js';
import { $, h, toast, pick } from '../ui.js';
import { herAmbient, addInterceptor } from '../chat.js';
import { METHODS } from './methods.js';
import { bargain } from './bargain.js';

let current = null;
let widget;
let nameEl;
let readout;
let fill;
let menu = null;
let songsSeen = 0;

export function initVolume() {
  const area = $('#volume-area');
  nameEl = h('button.vol-method', { title: 'Volume method' }, '');
  widget = h('div.vol-widget');
  fill = h('div.vol-fill');
  readout = h('div.vol-num', {}, '');
  area.append(h('div.vol-head', {}, h('span.vol-label', {}, 'Volume:'), nameEl), h('div.vol-row', {}, widget, h('div.vol-bar', { 'data-hover': '' }, fill), readout));
  nameEl.addEventListener('click', openMenu);
  // Clicking the volume bar itself starts a negotiation, whatever the method.
  area.querySelector('.vol-bar').addEventListener('click', () => {
    if (current?.id === 'bargain') bargain.start();
    else toast(`volume is controlled by: ${current?.name}. obviously.`);
  });
  bus.on('volume:changed', render);
  bus.on('song:changed', () => {
    songsSeen++;
    if (songsSeen > 1 && !bargain.active) {
      setMethod((METHODS.indexOf(current) + 1) % METHODS.length, { announce: false });
      toast(`new song, new rules: volume is now ${current.name}`);
    }
  });
  // Any volume talk in chat (or any message mid-negotiation) goes to the bargaining.
  addInterceptor((text) => bargain.intercept(text));
  setMethod(0, { announce: false });
  render();
}

function render() {
  const v = Math.round(state.volume);
  fill.style.height = `${v}%`;
  readout.textContent = `${v}%`;
}

export function setMethod(i, { announce = true } = {}) {
  const m = typeof i === 'number' ? METHODS[i] : METHODS.find((x) => x.id === i);
  if (!m || m === current) return;
  try {
    current?.unmount();
  } catch (e) {
    state.lastError = `volume unmount: ${e.message}`;
  }
  widget.innerHTML = '';
  current = m;
  state.volumeMethod = m.id;
  nameEl.textContent = `${m.name} ▾`;
  Promise.resolve(m.mount(widget)).catch((e) => (state.lastError = `volume mount: ${e.message}`));
  if (announce) herAmbient(m.comment.text, { emotion: m.comment.emotion });
  bus.emit('volume:method', m.id);
}

function openMenu() {
  if (menu) return closeMenu();
  menu = h('div.vol-menu', {}, h('div.vol-menu-title', {}, 'Volume method'));
  METHODS.forEach((m, i) =>
    menu.append(
      h(`button.vol-menu-item${m === current ? '.active' : ''}`, {
        onclick: () => {
          closeMenu();
          if (Math.random() < 0.3 && isRunning()) {
            toast(pick(['no. I like this one.', 'request denied 🙂', 'hmm… no.']));
            return;
          }
          setMethod(i);
        },
      }, `${i + 1}. ${m.name}`),
    ),
  );
  $('#volume-area').append(menu);
}
function closeMenu() {
  menu?.remove();
  menu = null;
}

export function currentMethod() {
  return current;
}
