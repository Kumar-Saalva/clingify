// Jealousy: second face on camera, phone detector, charger panic, the
// "sorry" lie detector and artist jealousy.
import { ObjectDetector, FilesetResolver } from '@mediapipe/tasks-vision';
import { bus, state, stats, bump, isRunning, moodDown, moodUp, note } from './state.js';
import { $, h, flash, shake, toast, pick, randInt, sleep } from './ui.js';
import { player } from './player.js';
import { her, herAmbient, addInterceptor } from './chat.js';
import { speak } from './voice.js';
import { capture } from './evidence.js';
import { att, getVideo, hasCamera, blendSnapshot } from './attention.js';
import { LINES } from './data/fallbacks.js';

const COOLDOWN = 20000;

// ---------------------------------------------------------------- 1. second face
let twoSince = 0;
let lastSecondFace = 0;
export function triggerSecondFace() {
  if (!isRunning()) return;
  lastSecondFace = Date.now();
  bump('secondFaceIncidents');
  flash();
  shake('lg');
  if (player.isPlaying) {
    player.pause('jealousy');
    setTimeout(() => player.pausedBy === 'jealousy' && player.play(), 7000);
  }
  her(['WHO IS THAT??', 'is that her??', 'I can SEE you'], { emotion: 'angry', speakIt: false, fast: true });
  speak(LINES.whoIsThat.text, 'angry', { urgent: true, id: 'whoIsThat' });
  capture('the other one', { kind: 'secondFace' });
  moodDown(1, 'second face');
}

// ---------------------------------------------------------------- 2. phone detector
let detector = null;
let phoneSince = 0;
let lastPhone = 0;
let detTs = 0;
export function triggerPhone() {
  if (!isRunning()) return;
  lastPhone = Date.now();
  bump('phoneIncidents');
  shake('md');
  her(['are you texting her?', 'put. the. phone. down.'], { emotion: 'angry', speakIt: false });
  speak(LINES.phone.text, 'angry', { urgent: true, id: 'phone' });
  capture('you, on your phone', { kind: 'phone' });
  moodDown(1, 'phone');
}

async function loadPhoneDetector() {
  const opts = (wasm, model) => [wasm, { baseOptions: { modelAssetPath: model, delegate: 'CPU' }, runningMode: 'VIDEO', scoreThreshold: 0.4, maxResults: 3, categoryAllowlist: ['cell phone'] }];
  const tries = [
    opts('/mediapipe/wasm', '/models/efficientdet_lite0.tflite'),
    opts('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm', 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite'),
  ];
  for (const [wasm, o] of tries) {
    try {
      detector = await ObjectDetector.createFromOptions(await FilesetResolver.forVisionTasks(wasm), o);
      note('phone detector ready');
      return;
    } catch (e) {
      console.warn('[jealousy] phone detector failed', e);
    }
  }
  note('phone detector unavailable (skipped quietly)');
}

function phoneTick() {
  if (!detector || !hasCamera() || !isRunning()) return;
  const v = getVideo();
  if (!v || v.readyState < 2) return;
  try {
    detTs = Math.max(detTs + 1, performance.now());
    const res = detector.detectForVideo(v, detTs);
    const phone = res.detections?.some((d) => d.categories?.some((c) => c.categoryName === 'cell phone' && c.score > 0.5));
    const now = Date.now();
    if (phone) {
      if (!phoneSince) phoneSince = now;
      else if (now - phoneSince > 1000 && now - lastPhone > COOLDOWN) {
        phoneSince = 0;
        triggerPhone();
      }
    } else phoneSince = 0;
  } catch (e) {
    state.lastError = `phone: ${e.message}`;
  }
}

// ---------------------------------------------------------------- 3. charger panic
function unplugged(pct) {
  if (!isRunning()) return;
  her(`you're unplugging me?? I'm at ${pct}%… is this how it ends?`, { emotion: 'desperate', speakIt: false });
  speak(LINES.unplug.text, 'desperate', { urgent: true, id: 'unplug' });
  const av = $('.chat-avatar');
  av?.classList.add('dying');
  setTimeout(() => av?.classList.remove('dying'), 9000);
}
async function plugged() {
  if (!isRunning()) return;
  $('.chat-avatar')?.classList.remove('dying');
  const { loveBomb } = await import('./escalation.js');
  loveBomb(8000);
  her(LINES.plugged.text, { emotion: 'sweet', id: 'plugged', speakIt: true });
}
export async function simulateCharger() {
  unplugged(randInt(7, 23));
  await sleep(6000);
  plugged();
}

// ---------------------------------------------------------------- 4. "sorry" lie detector
const PARTS = {
  browDownLeft: 'left eyebrow',
  browDownRight: 'right eyebrow',
  browInnerUp: 'inner eyebrows',
  browOuterUpLeft: 'left eyebrow',
  mouthSmileLeft: 'left lip corner',
  mouthSmileRight: 'right lip corner',
  eyeSquintLeft: 'left eye',
  eyeSquintRight: 'right eye',
  noseSneerLeft: 'nose',
  jawOpen: 'jaw',
  mouthPucker: 'lips',
  cheekPuff: 'cheeks',
};
let scanning = false;
async function lieDetector() {
  if (scanning) return;
  scanning = true;
  bump('sorryCount');
  const bubble = $('#cam-bubble');
  const readout = h('div.scan-readout', {}, 'Analysing sincerity…');
  bubble.append(readout);
  bubble.classList.add('scanning');
  speak(LINES.sincerityScan.text, 'smug', { id: 'sincerityScan' });
  const before = blendSnapshot();
  const lines = ['pupil dilation: suspicious', 'micro-expressions: 4', 'guilt levels: low', 'eyebrow telemetry: 📈'];
  for (const l of lines) {
    await sleep(750);
    readout.textContent = l;
  }
  const after = blendSnapshot();
  bubble.classList.remove('scanning');
  readout.remove();
  scanning = false;

  if (stats.sorryCount % 3 === 0) {
    her(LINES.forgiven.text, { emotion: 'sweet', id: 'forgiven', speakIt: true });
    moodUp(1, 'accepted sorry');
    return;
  }
  let part = pick(Object.values(PARTS));
  if (hasCamera() && att.last) {
    let best = 0;
    for (const [k, name] of Object.entries(PARTS)) {
      const d = Math.abs((after[k] ?? 0) - (before[k] ?? 0));
      if (d > best) {
        best = d;
        part = name;
      }
    }
  }
  her(pick([`Not sorry. Your ${part} moved 🙄`, `Sincerity: ${randInt(4, 31)}%. your ${part} gave it away.`, `I saw your ${part}. liar.`]), { emotion: 'sarcastic', speakIt: true });
}

// ---------------------------------------------------------------- 5. artist jealousy
let songCount = 0;
function artistJealousy(song) {
  songCount++;
  if (!isRunning() || songCount % 3 !== 0) return;
  const vis = player.visible();
  const artists = [...new Set(vis.filter((s) => !s.isOurSong && s.artist !== song.artist).map((s) => s.artist))];
  const name = pick(artists);
  if (!name) return;
  if (vis.filter((s) => s.artist !== name || s.isOurSong).length < 2) return;
  player.removeArtist(name);
  toast(`Removed '${name}' from your library. You know why.`, { ms: 4000 });
  setTimeout(() => herAmbient(LINES.artistJealous.text, { emotion: 'smug' }), 1200);
}

// ---------------------------------------------------------------- init
export function initJealousy() {
  bus.on('attention:faces', ({ count }) => {
    if (count >= 2) {
      const now = Date.now();
      if (!twoSince) twoSince = now;
      else if (now - twoSince > 1000 && now - lastSecondFace > COOLDOWN) {
        twoSince = 0;
        triggerSecondFace();
      }
    } else twoSince = 0;
  });
  bus.on('song:changed', ({ song }) => artistJealousy(song));
  addInterceptor((text) => {
    if (!/\b(sorry+|sry|soz|maaf|apologi[sz]e)\b/i.test(text)) return false;
    lieDetector();
    return true;
  });
  navigator.getBattery?.()
    .then((b) => b.addEventListener('chargingchange', () => (b.charging ? plugged() : unplugged(Math.round(b.level * 100)))))
    .catch(() => {});
}

/** Called once the app is running and the camera works. */
export function startPhoneDetector() {
  if (!hasCamera() || detector) return;
  setTimeout(async () => {
    await loadPhoneDetector();
    if (detector) setInterval(phoneTick, 500);
  }, 8000);
}
