// Startup flow: Terms & Conditions → "Let me see you 🥺" (camera) →
// calibration → loading excuses → HONEYMOON with the first song.
import { state, setMood, note } from './state.js';
import { $, h, sleep, pick } from './ui.js';
import { resumeAudio, player } from './player.js';
import { preloadSfx } from './sfx.js';
import { cursor } from './cursor.js';
import { enterFullscreen } from './close/guards.js';
import { startCamera, loadModel, startTracking, hasCamera } from './attention.js';
import { runCalibration } from './calibration.js';
import { ask } from './ai.js';
import { her, sendFirstMessage } from './chat.js';
import { startPhoneDetector } from './jealousy.js';
import { EXCUSES, LINES } from './data/fallbacks.js';

const TERMS = [
  'Clingify ("we", "us", "your ex") provides music. You provide attention. Forever.',
  '1. EYE CONTACT. You agree to look at Clingify at all times. Blinking is permitted up to 1.5 seconds. We are counting.',
  '2. CAMERA. Your webcam is used only to see your beautiful face and detect lies. Snapshots stay in memory and are never uploaded. We just want to look at you.',
  '3. OTHER APPS. Using other music apps is considered cheating. Opening other tabs is considered cheating. Thinking about other tabs is under review.',
  '4. VOLUME. Volume is a privilege, not a right. All volume changes are subject to negotiation, eye contact, and our mood.',
  '5. SKIPPING. Every skip will be remembered. Every. Single. One.',
  '6. CLOSING. The close button exists for decorative purposes. Attempts to close Clingify may result in: tears, renamed playlists, a breakup essay, and cardio.',
  '7. NOTIFICATIONS. You consent to receiving "???" at any hour, including 3:42 AM.',
  '8. LYRICS. Lyrics are emotionally accurate, not factually accurate.',
  '9. JEALOUSY. If a second face appears on camera, we will ask "WHO IS THAT" at a reasonable volume.',
  '10. BATTERY. Unplugging your charger will be interpreted as a personal attack.',
  '11. REFUNDS. There are no refunds. There is only us.',
  '12. GOVERNING LAW. These terms are governed by the Laws of Love, as interpreted by Clingify.',
  '13. TERMINATION. You may not terminate this agreement. We may not terminate this agreement either. We checked.',
  '14. SURVIVAL. These terms survive the end of the universe.',
  'By continuing you agree to never leave.',
];

function termsModal() {
  return new Promise((resolve) => {
    const agree = h('button.btn-pink.big', {}, 'I agree (forever) 💍');
    const el = h(
      'div.startup',
      {},
      h(
        'div.startup-card.terms',
        {},
        h('div.startup-logo', {}, '💖 Clingify'),
        h('div.startup-tag', {}, 'Music that never lets you go'),
        h('div.terms-title', {}, 'Terms & Conditions (please read, I wrote them myself)'),
        h('div.terms-scroll', {}, ...TERMS.map((t, i) => h(`p${i === TERMS.length - 1 ? '.terms-last' : ''}`, {}, t))),
        agree,
      ),
    );
    $('#overlay-root').append(el);
    agree.addEventListener('click', () => {
      // This click is our user gesture: audio, fullscreen and pointer lock.
      resumeAudio();
      preloadSfx();
      enterFullscreen();
      cursor.enable({ lock: true });
      el.remove();
      resolve();
    });
  });
}

function cameraModal() {
  return new Promise((resolve) => {
    const status = h('div.startup-status', {}, '');
    const yes = h('button.btn-pink.big', {}, 'Okay, look at me 👀');
    const no = h('button.btn-ghost', {}, 'no camera (manual mode)');
    const el = h('div.startup', {}, h('div.startup-card', {}, h('div.startup-emoji', {}, '🥺'), h('div.startup-title', {}, 'Let me see you'), h('div.startup-sub', {}, 'I just want to see your face. it never leaves this device. promise.'), yes, no, status));
    $('#overlay-root').append(el);
    let busy = false;
    yes.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      yes.disabled = no.disabled = true;
      cursor.releaseForPrompt(); // permission prompt needs the real cursor; re-locks on next click
      status.textContent = 'asking your camera nicely…';
      const ok = await startCamera();
      if (ok) {
        status.textContent = 'doing my makeup (loading face model)…';
        await loadModel();
      }
      startTracking();
      el.remove();
      resolve(hasCamera());
    });
    no.addEventListener('click', () => {
      if (busy) return;
      busy = true;
      startTracking();
      el.remove();
      resolve(false);
    });
  });
}

async function loadingScreen() {
  const line = h('div.loading-line', {}, pick(EXCUSES));
  const el = h('div.startup', {}, h('div.startup-card.loading', {}, h('div.loading-heart', {}, '💖'), line));
  $('#overlay-root').append(el);
  const excuses = new Set([pick(EXCUSES)]);
  const ai = Promise.all([0, 1, 2].map(() => ask('excuse', {}).then((r) => r?.line && excuses.add(r.line))));
  const list = () => [...excuses, ...EXCUSES];
  let i = 0;
  const iv = setInterval(() => (line.textContent = list()[++i % list().length]), 900);
  await Promise.race([ai, sleep(2500)]);
  await sleep(1800);
  clearInterval(iv);
  el.remove();
}

export async function runStartup() {
  state.phase = 'startup';
  await termsModal();
  const cam = await cameraModal();
  if (cam) await runCalibration();
  else note('starting without camera (manual mode: L toggles looking away)');
  await loadingScreen();

  state.phase = 'running';
  setMood('HONEYMOON', 'start');
  document.documentElement.dataset.mood = 'HONEYMOON';
  player.load(0);
  sendFirstMessage();
  if (!cam) setTimeout(() => her(LINES.noCamera.text, { emotion: 'sad', id: 'noCamera' }), 3500);
  else startPhoneDetector();
}
