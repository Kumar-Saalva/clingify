// "The Exhibition": every photo she takes (when you look away, when someone
// else shows up, when you pick up your phone) hung in a gallery with museum
// plaques. Memory only — never uploaded or saved. Cleared by the kill switch.
import { bus } from './state.js';
import { $, h, fmtClock, rand, pick } from './ui.js';
import { snapshot } from './attention.js';
import { play } from './sfx.js';

export const evidence = [];
let gallery = null;
let lightbox = null;
let lookawayCount = 0;

const TITLES = {
  lookaway: ['Untitled (Looking Away)', 'Study in Neglect', 'Portrait of Someone, Elsewhere', 'Gazing at Literally Anything Else', 'The Side of Your Face'],
  secondFace: ['The Other One', 'Uninvited Guest', 'Who Is She?'],
  phone: ['Still Life with Phone', 'Texting Her (probably)'],
  chat: ['What You Said'],
};
const MEDIUM = {
  lookaway: 'Webcam on heartbreak',
  secondFace: 'Webcam, jealousy, red flash',
  phone: 'Webcam & betrayal',
  chat: 'Screenshot, unforgiven',
};

/**
 * Take a photo for the exhibition.
 * kind: lookaway | secondFace | phone | chat. pin: also flash a polaroid on screen.
 */
export function capture(caption, { kind = 'lookaway', pin = true } = {}) {
  const no = evidence.length + 1;
  let title = pick(TITLES[kind] || TITLES.lookaway);
  if (kind === 'lookaway') title = `${title}, No. ${++lookawayCount}`;
  const item = { img: snapshot(), caption: caption || title, kind, title, no, time: new Date() };
  evidence.push(item);
  if (evidence.length > 40) evidence.shift();
  if (pin) {
    pinPolaroid(item);
    play('ping', { volume: 0.4 });
  }
  updateLink();
  bus.emit('evidence:added', item);
  if (gallery) renderGallery();
  return item;
}

function pinPolaroid(item) {
  const el = h(
    'div.polaroid.pinned',
    { style: { transform: `rotate(${rand(-9, 9)}deg)`, left: `${rand(28, 58)}vw`, top: `${rand(12, 30)}vh` } },
    h('img', { src: item.img, alt: '' }),
    h('div.polaroid-cap', {}, `Exhibit ${item.no}: ${item.caption}`),
  );
  $('#pin-root').append(el);
  setTimeout(() => el.classList.add('out'), 6000);
  setTimeout(() => el.remove(), 6600);
}

function updateLink() {
  const n = $('#exhibition-count');
  if (n) n.textContent = String(evidence.length);
  const link = $('#exhibition-link');
  if (link) {
    link.classList.remove('bump');
    void link.offsetWidth;
    link.classList.add('bump');
  }
}

// ---------------------------------------------------------------- gallery
function frame(item) {
  const el = h(
    'figure.exhibit',
    { 'data-hover': '' },
    h('div.exhibit-light'),
    h('div.exhibit-frame', {}, h('img', { src: item.img, alt: item.title })),
    h(
      'figcaption.plaque',
      {},
      h('div.plaque-title', {}, item.title),
      h('div.plaque-meta', {}, `Exhibit ${item.no} · ${fmtClock(item.time)}`),
      h('div.plaque-medium', {}, MEDIUM[item.kind] || MEDIUM.lookaway),
    ),
  );
  el.addEventListener('click', () => openLightbox(item));
  return el;
}

function renderGallery() {
  const wall = gallery.querySelector('.gallery-wall');
  wall.innerHTML = '';
  const sub = gallery.querySelector('.gallery-sub');
  const away = evidence.filter((e) => e.kind === 'lookaway').length;
  const others = evidence.filter((e) => e.kind === 'secondFace').length;
  sub.textContent = evidence.length
    ? `${evidence.length} works · ${away} of you looking away · ${others} of "the other one"`
    : '';
  if (!evidence.length) {
    wall.append(h('div.gallery-empty', {}, 'The walls are empty… for now. 👀', h('small', {}, 'Look away from her and see what happens.')));
    return;
  }
  [...evidence].reverse().forEach((e) => wall.append(frame(e)));
}

function openLightbox(item) {
  lightbox?.remove();
  lightbox = h(
    'div.lightbox',
    { onclick: () => { lightbox?.remove(); lightbox = null; } },
    h('img', { src: item.img, alt: item.title }),
    h('div.plaque.big', {}, h('div.plaque-title', {}, item.title), h('div.plaque-meta', {}, `Exhibit ${item.no} · ${fmtClock(item.time)} · “${item.caption}”`), h('div.plaque-medium', {}, MEDIUM[item.kind] || MEDIUM.lookaway)),
  );
  gallery.append(lightbox);
}

export function toggleBoard() {
  if (gallery) {
    gallery.remove();
    gallery = null;
    lightbox = null;
    return;
  }
  gallery = h(
    'div.gallery',
    {},
    h(
      'div.gallery-head',
      {},
      h('div', {}, h('div.gallery-title', {}, '🖼 The Exhibition'), h('div.gallery-tag', {}, 'A retrospective of you not looking at me. Curated by Clingify.'), h('div.gallery-sub')),
      h('button.btn-ghost', { onclick: toggleBoard }, '✕ leave the gallery'),
    ),
    h('div.gallery-wall'),
    h('div.gallery-foot', {}, 'Photos stay in this browser’s memory only. Nothing is uploaded. (E to close)'),
  );
  $('#overlay-root').append(gallery);
  renderGallery();
}

export function clearEvidence() {
  evidence.length = 0;
  lookawayCount = 0;
  gallery?.remove();
  gallery = null;
  updateLink();
}

export function initExhibition() {
  $('#exhibition-link')?.addEventListener('click', toggleBoard);
}
