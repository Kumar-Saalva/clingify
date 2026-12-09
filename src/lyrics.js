// Fake synced karaoke lyrics (Y). Original lines that start as generic pop
// and turn into clingy texts about the user. Timing drifts later by +3% per
// line until a full verse behind. "Report incorrect lyrics" makes it worse.
import { bus, state, bump } from './state.js';
import { $, h, pick } from './ui.js';
import { player } from './player.js';
import { ask } from './ai.js';
import { buildContext } from './context.js';
import { her } from './chat.js';
import { LYRIC_SETS } from './data/lyrics-fallback.js';
import { LYRIC_REPORT, fill } from './data/fallbacks.js';

const cache = new Map();
const pending = new Map();
const levels = new Map(); // songId → unhinged level (bumped by reports)
const VERSE_SECONDS = 16;
let view = null;
let raf = 0;

const keyOf = (song) => `${song.id}|${levels.get(song.id) || 0}`;

function fallbackLyrics(duration, level) {
  const mood = level > 0 ? 'UNHINGED' : state.mood;
  const set = pick(LYRIC_SETS[mood] || LYRIC_SETS.HONEYMOON);
  const ctx = buildContext();
  const lines = [];
  for (let t = 2, i = 0; t < duration - 2; t += 4, i++) {
    const text = i < set.intro.length ? set.intro[i] : set.turn[(i - set.intro.length) % set.turn.length];
    lines.push({ t, text: fill(text, ctx) });
  }
  return lines;
}

async function getLyrics(song) {
  const key = keyOf(song);
  if (cache.has(key)) return cache.get(key);
  if (pending.has(key)) return pending.get(key);
  const level = levels.get(song.id) || 0;
  const p = (async () => {
    const duration = Math.round(player.duration());
    const res = await ask('lyrics', buildContext({ duration, unhinged: level > 0, level }));
    const lines = res?.lines?.length >= 4 ? res.lines : fallbackLyrics(duration, level);
    cache.set(key, lines);
    pending.delete(key);
    return lines;
  })();
  pending.set(key, p);
  return p;
}

/** Display time for line i, drifting later by 3% per line (capped at one verse). */
const shownAt = (line, i) => line.t + Math.min(line.t * 0.03 * i, VERSE_SECONDS);

function render(lines) {
  const list = view.querySelector('.lyrics-lines');
  const now = player.time();
  let cur = -1;
  for (let i = 0; i < lines.length; i++) if (shownAt(lines[i], i) <= now) cur = i;
  if (list.dataset.cur === String(cur)) return;
  list.dataset.cur = String(cur);
  list.innerHTML = '';
  for (let i = cur - 2; i <= cur + 2; i++) {
    const l = lines[i];
    list.append(h(`div.lyric${i === cur ? '.current' : ''}`, {}, l ? l.text : '♪'));
  }
}

async function load() {
  const song = player.current;
  if (!song || !view) return;
  view.querySelector('.lyrics-song').textContent = `${song.title} — ${song.artist}`;
  view.querySelector('.lyrics-lines').innerHTML = '<div class="lyric">♪ loading lyrics… ♪</div>';
  const lines = await getLyrics(song);
  if (!view || player.current !== song) return;
  cancelAnimationFrame(raf);
  const loop = () => {
    render(lines);
    raf = requestAnimationFrame(loop);
  };
  loop();
}

async function report() {
  const song = player.current;
  if (!song) return;
  bump('lyricsReports');
  const line = pick(LYRIC_REPORT);
  her(line.text, { emotion: line.emotion, speakIt: true });
  levels.set(song.id, (levels.get(song.id) || 0) + 1);
  view.querySelector('.lyrics-lines').dataset.cur = '';
  load();
}

export function toggleLyrics() {
  if (view) {
    cancelAnimationFrame(raf);
    view.remove();
    view = null;
    return;
  }
  view = h(
    'div.lyrics',
    {},
    h('div.lyrics-head', {}, h('div.lyrics-song', {}, ''), h('button.btn-ghost', { onclick: report }, '🚩 Report incorrect lyrics'), h('button.btn-ghost', { onclick: toggleLyrics }, '✕')),
    h('div.lyrics-lines'),
    h('div.lyrics-foot', {}, 'Lyrics are 100% original and 0% accurate.'),
  );
  $('#overlay-root').append(view);
  load();
}

export function initLyrics() {
  $('#btn-lyrics')?.addEventListener('click', toggleLyrics);
  bus.on('song:changed', ({ song }) => {
    setTimeout(() => getLyrics(song), 1500); // prefetch once the duration is known
    if (view) load();
  });
}
