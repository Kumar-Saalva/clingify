// Audio playback: <audio> → MediaElementSource → volume → penalty → duck → master.
// Songs come from /songs/songs.json; if missing/empty (or a file 404s) we
// render placeholder synth tracks with an OfflineAudioContext, so the demo
// always has music.
import { bus, state, bump, isRunning } from './state.js';
import { $, h, fmtTime, toast, clamp, sleep } from './ui.js';
import { LINES } from './data/fallbacks.js';

// ---------------------------------------------------------------- audio context
let ctx = null;
export function audioCtx() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  return ctx;
}
export async function resumeAudio() {
  try {
    await audioCtx().resume();
  } catch {
    /* ignore */
  }
}

const audio = new Audio();
audio.preload = 'auto';
let nodes = null;

function ensureGraph() {
  if (nodes) return nodes;
  const c = audioCtx();
  const src = c.createMediaElementSource(audio);
  const vol = c.createGain();
  const penalty = c.createGain();
  const duck = c.createGain();
  const master = c.createGain();
  src.connect(vol).connect(penalty).connect(duck).connect(master).connect(c.destination);
  nodes = { src, vol, penalty, duck, master };
  applyVolume(0);
  return nodes;
}

const volToGain = (v) => Math.pow(clamp(v, 0, 100) / 100, 1.6);
function applyVolume(rampSec = 0.25) {
  if (!nodes) return;
  const t = audioCtx().currentTime;
  nodes.vol.gain.cancelScheduledValues(t);
  nodes.vol.gain.setTargetAtTime(volToGain(state.volume), t, Math.max(0.01, rampSec / 3));
}

// ---------------------------------------------------------------- synth placeholder tracks
const SYNTH_SONGS = [
  { id: 'syn1', title: 'Placeholder Love', artist: 'The Synthetic Exes', synth: { seed: 1, bpm: 104, key: 0 } },
  { id: 'syn2', title: 'Our Song', artist: 'Velvet Static', isOurSong: true, synth: { seed: 2, bpm: 86, key: 5 } },
  { id: 'syn3', title: 'Left On Read', artist: 'Cassette Ghost', synth: { seed: 3, bpm: 122, key: 2 } },
  { id: 'syn4', title: 'Midnight Overthinking', artist: 'Neon Regret', synth: { seed: 4, bpm: 96, key: 7 } },
  { id: 'syn5', title: 'Typing…', artist: 'Blue Ticks', synth: { seed: 5, bpm: 110, key: 9 } },
];

function seeded(seed) {
  let s = seed * 9301 + 49297;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
}

const synthCache = new Map();
async function renderSynth(spec, seconds = 64) {
  const key = JSON.stringify(spec);
  if (synthCache.has(key)) return synthCache.get(key);
  const sr = 22050;
  const oc = new OfflineAudioContext(1, sr * seconds, sr);
  const r = seeded(spec.seed);
  const beat = 60 / spec.bpm;
  const base = 220 * Math.pow(2, spec.key / 12);
  const f = (semi) => base * Math.pow(2, semi / 12);
  const prog = [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]];
  if (spec.seed % 2 === 0) prog.reverse();
  const penta = [0, 2, 4, 7, 9, 12, 14, 16];

  const master = oc.createGain();
  master.gain.value = 0.8;
  const lp = oc.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 4200;
  master.connect(lp).connect(oc.destination);

  const noise = oc.createBuffer(1, sr * 0.3, sr);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  const tone = (type, freq, t, dur, gain, attack = 0.01) => {
    const o = oc.createOscillator();
    const g = oc.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  };
  const hit = (t, freqType, gain, dur) => {
    const s = oc.createBufferSource();
    s.buffer = noise;
    const flt = oc.createBiquadFilter();
    flt.type = freqType === 'hat' ? 'highpass' : 'bandpass';
    flt.frequency.value = freqType === 'hat' ? 7000 : 1800;
    const g = oc.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(flt).connect(g).connect(master);
    s.start(t);
    s.stop(t + dur);
  };
  const kick = (t) => {
    const o = oc.createOscillator();
    const g = oc.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.32);
  };

  const bars = Math.floor(seconds / (beat * 4)) - 1;
  for (let b = 0; b < bars; b++) {
    const t0 = 0.2 + b * beat * 4;
    const chord = prog[b % prog.length];
    const intro = b < 2;
    const outro = b >= bars - 2;
    chord.forEach((n) => tone('triangle', f(n - 12), t0, beat * 4, 0.07, 0.25));
    for (let i = 0; i < 4; i++) {
      const t = t0 + i * beat;
      tone('sine', f(chord[0] - 24), t, beat * 0.9, 0.22);
      if (!intro) {
        if (i % 2 === 0) kick(t);
        else hit(t, 'snare', 0.25, 0.18);
        hit(t + beat / 2, 'hat', 0.08, 0.05);
      }
    }
    if (!intro && !outro) {
      for (let i = 0; i < 8; i++) tone('square', f(chord[i % 3] + 12), t0 + i * (beat / 2), beat / 2.2, 0.025);
      for (let i = 0; i < 4; i++) {
        if (r() < 0.7) tone('sawtooth', f(penta[Math.floor(r() * penta.length)] + 12), t0 + i * beat, beat * (r() < 0.3 ? 1.8 : 0.9), 0.035, 0.03);
      }
    }
  }

  const buf = await oc.startRendering();
  const url = URL.createObjectURL(encodeWav(buf));
  synthCache.set(key, url);
  return url;
}

function encodeWav(buf) {
  const data = buf.getChannelData(0);
  const sr = buf.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + data.length * 2));
  const w = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  out.setUint32(4, 36 + data.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, sr, true);
  out.setUint32(28, sr * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  w(36, 'data');
  out.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) out.setInt16(44 + i * 2, clamp(data[i], -1, 1) * 0x7fff, true);
  return new Blob([out], { type: 'audio/wav' });
}

// ---------------------------------------------------------------- playlists (sidebar)
const PLAYLISTS_DEFAULT = ['Liked Songs', 'Chill Vibes', 'Gym Bangers', 'Road Trip', 'Late Night Drives'];
let playlists = [...PLAYLISTS_DEFAULT];

export function renamePlaylist(which, newName) {
  const i = typeof which === 'number' ? which : playlists.findIndex((p) => p === which);
  const idx = i >= 0 ? i : Math.floor(Math.random() * playlists.length);
  if (!newName || playlists[idx] === newName) return;
  playlists[idx] = String(newName).slice(0, 34);
  renderPlaylists(idx);
}
export function resetPlaylists() {
  playlists = [...PLAYLISTS_DEFAULT];
  renderPlaylists();
}
function renderPlaylists(flashIdx = -1) {
  const ul = $('#playlists');
  if (!ul) return;
  ul.innerHTML = '';
  playlists.forEach((p, i) => ul.append(h(`li${i === flashIdx ? '.renamed' : ''}`, {}, i === 0 ? '💖 ' : '🎵 ', p)));
}

// ---------------------------------------------------------------- player
export const player = {
  songs: [],
  index: 0,
  playing: false,
  pausedBy: null,
  queueLabel: 'Up next',
  _loadToken: 0,

  get current() {
    return this.songs[this.index] ?? null;
  },
  visible() {
    return this.songs.filter((s) => !s.removed);
  },

  async init() {
    let list = [];
    try {
      const r = await fetch('/songs/songs.json', { cache: 'no-store' });
      if (r.ok) list = await r.json();
    } catch {
      /* use synth */
    }
    if (!Array.isArray(list) || !list.length) list = SYNTH_SONGS;
    list = list.filter((s) => s && (s.file || s.synth)).map((s, i) => ({
      id: s.id || `s${i + 1}`,
      title: s.title || `Track ${i + 1}`,
      artist: s.artist || 'Unknown Artist',
      file: s.file || null,
      synth: s.synth || null,
      isOurSong: Boolean(s.isOurSong),
      origTitle: s.title,
      origArtist: s.artist,
      removed: false,
    }));
    if (!list.some((s) => s.isOurSong)) list[Math.min(1, list.length - 1)].isOurSong = true;
    this.songs = list;
    renderPlaylists();
    this.bindUI();
    audio.addEventListener('ended', () => this.onEnded());
    audio.addEventListener('timeupdate', () => this.renderProgress());
    audio.addEventListener('loadedmetadata', () => this.renderProgress());
    audio.addEventListener('play', () => this.setPlayingUI(true));
    audio.addEventListener('pause', () => this.setPlayingUI(false));
    this.renderSong();
  },

  bindUI() {
    $('#btn-play').addEventListener('click', () => this.toggle());
    $('#btn-next').addEventListener('click', () => this.next());
    $('#btn-prev').addEventListener('click', () => this.prev());
    $('#btn-shuffle').addEventListener('click', () => this.shuffle());
    $('#progress').addEventListener('click', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      this.seek((e.clientX - r.left) / r.width);
    });
  },

  async srcFor(song) {
    if (song.file && !song.fileFailed) return song.file;
    const spec = song.synth || { seed: [...song.id].reduce((a, c) => a + c.charCodeAt(0), 0) % 50 + 1, bpm: 90 + (song.id.length * 7) % 40, key: song.id.length % 12 };
    return renderSynth(spec);
  },

  async load(i, { autoplay = true } = {}) {
    if (state.killed) return;
    ensureGraph();
    const vis = this.songs;
    this.index = ((i % vis.length) + vis.length) % vis.length;
    if (this.current.removed) {
      const nextIdx = this.songs.findIndex((s, k) => k > this.index && !s.removed);
      this.index = nextIdx >= 0 ? nextIdx : this.songs.findIndex((s) => !s.removed);
    }
    const song = this.current;
    const token = ++this._loadToken;
    this.renderSong();
    try {
      audio.src = await this.srcFor(song);
    } catch (e) {
      state.lastError = `song render: ${e.message}`;
      return;
    }
    if (token !== this._loadToken) return;
    audio.onerror = async () => {
      if (song.file && !song.fileFailed) {
        song.fileFailed = true; // missing mp3 → synth stand-in with the same title
        if (token === this._loadToken) this.load(this.index, { autoplay: true });
      }
    };
    if (isRunning()) bump('songsPlayed');
    bus.emit('song:changed', { song, index: this.index });
    if (autoplay) this.play();
  },

  play() {
    if (state.killed) return;
    ensureGraph();
    resumeAudio();
    this.pausedBy = null;
    audio.play().catch((e) => (state.lastError = `play: ${e.message}`));
  },

  pause(by = 'user') {
    if (!audio.paused) {
      audio.pause();
      this.pausedBy = by;
    }
  },

  toggle() {
    if (audio.paused) {
      if (!audio.src) this.load(this.index);
      else this.play();
    } else this.pause('user');
  },

  get isPlaying() {
    return !audio.paused;
  },

  async next({ force = false } = {}) {
    if (!force && isRunning()) {
      bus.emit('player:skipAttempt', { song: this.current });
      const { requireEyeContact } = await import('./volume/demands.js');
      const ok = await requireEyeContact(3, {
        title: LINES.skipGuilt.text,
        sub: 'Look at me for 3 seconds and I’ll let you skip.',
        timeout: 14,
      });
      if (!ok) {
        toast('Skip denied. Stay with this song. And me.');
        return;
      }
      bump('skips');
    }
    this.load(this.nextIndex(1));
  },

  nextIndex(dir) {
    const n = this.songs.length;
    for (let k = 1; k <= n; k++) {
      const j = (((this.index + dir * k) % n) + n) % n;
      if (!this.songs[j].removed) return j;
    }
    return this.index;
  },

  prev() {
    if (audio.currentTime > 4) audio.currentTime = 0;
    else this.load(this.nextIndex(-1));
  },

  async shuffle() {
    const btn = $('#btn-shuffle');
    btn.classList.add('spin');
    toast('Shuffling… 🔀 (truly random, I promise)');
    await sleep(1300);
    btn.classList.remove('spin');
    this.playOurSong();
    bus.emit('player:shuffled');
  },

  playOurSong() {
    const i = this.songs.findIndex((s) => s.isOurSong && !s.removed);
    if (i >= 0 && i !== this.index) this.load(i);
    else if (i >= 0) this.play();
  },

  onEnded() {
    bus.emit('song:ended', { song: this.current });
    (async () => {
      if (isRunning() && Math.random() < 0.35) {
        const { showAd } = await import('./annoyances.js');
        await showAd();
      }
      this.load(this.nextIndex(1));
    })();
  },

  seek(frac) {
    if (audio.duration) audio.currentTime = clamp(frac, 0, 0.999) * audio.duration;
  },
  time() {
    return audio.currentTime || 0;
  },
  duration() {
    return audio.duration && Number.isFinite(audio.duration) ? audio.duration : 60;
  },

  // ---- volume & gain stages
  setVolume(v, { animate = false, source = '' } = {}) {
    if (state.killed) return;
    const target = Math.round(clamp(v, 0, 100));
    if (animate) {
      const from = state.volume;
      const t0 = performance.now();
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / 900);
        state.volume = from + (target - from) * (1 - Math.pow(1 - k, 3));
        applyVolume(0.05);
        bus.emit('volume:changed', { volume: state.volume, source });
        if (k < 1) requestAnimationFrame(step);
      };
      step();
    } else {
      state.volume = target;
      applyVolume();
      bus.emit('volume:changed', { volume: state.volume, source });
    }
  },
  /** Multiplier applied on top of the user's volume (attention tax, escalation). */
  setPenalty(f, rampSec = 1) {
    if (!nodes) return;
    const t = audioCtx().currentTime;
    nodes.penalty.gain.cancelScheduledValues(t);
    nodes.penalty.gain.setTargetAtTime(clamp(f, 0, 1), t, rampSec / 3);
  },
  duck(on) {
    if (!nodes) return;
    const t = audioCtx().currentTime;
    nodes.duck.gain.cancelScheduledValues(t);
    nodes.duck.gain.setTargetAtTime(on ? 0.3 : 1, t, 0.08);
  },
  fadeOut(sec = 3) {
    if (!nodes) return;
    const t = audioCtx().currentTime;
    nodes.master.gain.cancelScheduledValues(t);
    nodes.master.gain.setValueAtTime(nodes.master.gain.value, t);
    nodes.master.gain.linearRampToValueAtTime(0, t + sec);
  },
  fadeIn(sec = 0.8) {
    if (!nodes) return;
    const t = audioCtx().currentTime;
    nodes.master.gain.cancelScheduledValues(t);
    nodes.master.gain.setValueAtTime(nodes.master.gain.value, t);
    nodes.master.gain.linearRampToValueAtTime(1, t + sec);
  },
  stop() {
    audio.pause();
    this.fadeOut(0.1);
  },

  // ---- annoyances support
  removeArtist(name) {
    let n = 0;
    for (const s of this.songs) if (s.artist === name && !s.isOurSong) { s.removed = true; n++; }
    this.renderSong();
    return n;
  },
  restoreArtists() {
    this.songs.forEach((s) => {
      s.removed = false;
      s.title = s.origTitle ?? s.title;
      s.artist = s.origArtist ?? s.artist;
    });
    this.setQueueLabel('Up next');
    this.renderSong();
  },
  renameSong(song, field, value) {
    song[field] = value;
    this.renderSong();
  },
  setQueueLabel(text) {
    this.queueLabel = text;
    const el = $('#queue-label');
    if (el) {
      el.textContent = text;
      el.classList.remove('flash-text');
      void el.offsetWidth;
      el.classList.add('flash-text');
    }
  },

  // ---- rendering
  renderSong() {
    const s = this.current;
    if (!s) return;
    $('#song-title').textContent = s.title;
    $('#song-artist').textContent = s.artist;
    const hue = [...s.id].reduce((a, c) => a + c.charCodeAt(0) * 37, 0) % 360;
    $('#album-art').style.setProperty('--song-hue', hue);
    $('#album-art').classList.toggle('our-song', s.isOurSong);
    const q = $('#queue');
    q.innerHTML = '';
    let k = this.index;
    for (let n = 0; n < Math.min(4, this.visible().length - 1); n++) {
      k = (k + 1) % this.songs.length;
      while (this.songs[k].removed) k = (k + 1) % this.songs.length;
      const song = this.songs[k];
      q.append(h('li', {}, h('b', {}, song.title), h('span', {}, song.artist), song.isOurSong ? ' 💞' : ''));
    }
  },
  renderProgress() {
    const d = this.duration();
    $('#progress-fill').style.width = `${(this.time() / d) * 100}%`;
    $('#time-cur').textContent = fmtTime(this.time());
    $('#time-dur').textContent = fmtTime(d);
  },
  setPlayingUI(on) {
    this.playing = on;
    $('#btn-play').textContent = on ? '⏸' : '▶';
    $('#album-art').classList.toggle('spinning', on);
  },
};

export function resetPlayer() {
  player.setPenalty(1, 0.3);
  player.fadeIn(0.3);
  player.restoreArtists();
  resetPlaylists();
}
