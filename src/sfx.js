// Sound effects. Tries /sfx/<name>.mp3 first; if the file is missing we
// synthesise a stand-in with Web Audio so every effect still makes noise.
import { audioCtx } from './player.js';
import { state } from './state.js';

const buffers = new Map();
const loops = new Set();
const NAMES = ['sob', 'sniffle', 'sigh', 'short-laugh', 'heartbeat', 'ping', 'sting'];

async function load(name) {
  if (buffers.has(name)) return buffers.get(name);
  const c = audioCtx();
  let buf = null;
  try {
    const r = await fetch(`/sfx/${name}.mp3`);
    if (r.ok && (r.headers.get('content-type') || '').includes('audio')) buf = await c.decodeAudioData(await r.arrayBuffer());
  } catch {
    /* fall back to synth */
  }
  if (!buf) buf = synth(name, c);
  buffers.set(name, buf);
  return buf;
}

export function preloadSfx() {
  NAMES.forEach((n) => load(n).catch(() => {}));
}

/** play('ping') → stop(). Loops return a handle in the same way. */
export async function play(name, { volume = 0.7, loop = false } = {}) {
  if (state.killed || !name) return () => {};
  try {
    const c = audioCtx();
    const buf = await load(name);
    const src = c.createBufferSource();
    const g = c.createGain();
    g.gain.value = volume;
    src.buffer = buf;
    src.loop = loop;
    src.connect(g).connect(c.destination);
    src.start();
    const handle = { src, stop: () => { try { src.stop(); } catch { /* already stopped */ } loops.delete(handle); } };
    if (loop) loops.add(handle);
    src.onended = () => loops.delete(handle);
    return handle.stop;
  } catch {
    return () => {};
  }
}

export function stopAllSfx() {
  for (const l of [...loops]) l.stop();
}

/** Duration in ms of a loaded effect (used to sequence voice + sfx). */
export function sfxDuration(name) {
  const b = buffers.get(name);
  return b ? b.duration * 1000 : 600;
}

// ---------------------------------------------------------------- synthesised stand-ins
function synth(name, c) {
  const sr = c.sampleRate;
  const make = (sec) => c.createBuffer(1, Math.floor(sr * sec), sr);
  const env = (t, a, d) => (t < a ? t / a : Math.exp(-(t - a) / d));
  let buf;
  let d;
  switch (name) {
    case 'heartbeat': {
      buf = make(1.0);
      d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        const thump = (t0) => (t > t0 ? Math.sin(2 * Math.PI * (55 - (t - t0) * 40) * (t - t0)) * Math.exp(-(t - t0) / 0.07) : 0);
        d[i] = 0.9 * (thump(0) + 0.7 * thump(0.22));
      }
      break;
    }
    case 'ping': {
      buf = make(0.6);
      d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        d[i] = 0.5 * Math.sin(2 * Math.PI * 1318 * t) * env(t, 0.005, 0.12) + 0.3 * Math.sin(2 * Math.PI * 1760 * t) * env(t, 0.06, 0.1) * (t > 0.06);
      }
      break;
    }
    case 'sting': {
      buf = make(1.6);
      d = buf.getChannelData(0);
      const fs = [146.8, 174.6, 207.6, 293.6];
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        let v = 0;
        for (const f of fs) v += Math.sign(Math.sin(2 * Math.PI * f * t)) * 0.12;
        d[i] = v * env(t, 0.01, 0.5) + (Math.random() * 2 - 1) * 0.3 * Math.exp(-t / 0.05);
      }
      break;
    }
    case 'sigh': {
      buf = make(1.1);
      d = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        const k = 0.05 + 0.12 * (1 - t);
        lp += k * (Math.random() * 2 - 1 - lp);
        d[i] = lp * 1.6 * Math.sin(Math.PI * Math.min(1, t / 1.05));
      }
      break;
    }
    case 'sniffle': {
      buf = make(0.7);
      d = buf.getChannelData(0);
      let hp = 0;
      let prev = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        const n = Math.random() * 2 - 1;
        hp = 0.85 * (hp + n - prev);
        prev = n;
        const burst = (t0) => (t > t0 && t < t0 + 0.12 ? Math.sin(Math.PI * (t - t0) / 0.12) : 0);
        d[i] = hp * 0.35 * (burst(0.02) + burst(0.2) + 0.8 * burst(0.42));
      }
      break;
    }
    case 'sob': {
      buf = make(1.6);
      d = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        const pulse = Math.max(0, Math.sin(2 * Math.PI * 2.6 * t));
        const f0 = 330 + 60 * Math.sin(2 * Math.PI * 5 * t) - 80 * t;
        lp += 0.2 * (Math.random() * 2 - 1 - lp);
        d[i] = (0.25 * Math.sin(2 * Math.PI * f0 * t) * Math.sin(2 * Math.PI * f0 * 2.01 * t) + lp * 0.5) * pulse * Math.exp(-t / 1.4);
      }
      break;
    }
    case 'short-laugh': {
      buf = make(0.8);
      d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        const k = Math.floor(t / 0.16);
        const local = t - k * 0.16;
        const f = 420 - k * 30;
        d[i] = k < 4 ? 0.35 * Math.sin(2 * Math.PI * f * t) * Math.sin(Math.PI * Math.min(1, local / 0.11)) * (local < 0.11) : 0;
      }
      break;
    }
    default:
      buf = make(0.1);
  }
  return buf;
}
