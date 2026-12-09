// Affection demands the app can verify: eye contact, smile, compliment,
// say-a-phrase, sign-a-promise. Each returns Promise<boolean>.
// Used by volume bargaining and skip guilt.
import { state } from '../state.js';
import { $, h, sleep } from '../ui.js';
import { att, hasCamera } from '../attention.js';
import { her, herWidget, awaitUserText } from '../chat.js';
import { ask } from '../ai.js';
import { buildContext } from '../context.js';
import { listenOnce, phraseMatch, speechSupported, stopListening } from '../speech.js';
import { play } from '../sfx.js';

const RING = 2 * Math.PI * 52;

function ringOverlay(title, sub) {
  const fg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  for (const [c, cls] of [[bg, 'ring-bg'], [fg, 'ring-fg']]) {
    c.setAttribute('cx', 60);
    c.setAttribute('cy', 60);
    c.setAttribute('r', 52);
    c.setAttribute('class', cls);
    svg.append(c);
  }
  fg.style.strokeDasharray = RING;
  fg.style.strokeDashoffset = RING;
  const label = h('div.ring-label', {}, '');
  const hint = h('div.ring-hint', {}, '');
  const giveUp = h('button.btn-ghost', {}, 'give up 💔');
  const el = h('div.demand-overlay', {}, h('div.demand-card', {}, h('div.demand-title', {}, title), sub ? h('div.demand-sub', {}, sub) : null, h('div.ring', {}, svg, h('div.ring-heart', {}, '❤'), label), hint, giveUp));
  $('#overlay-root').append(el);
  return {
    el,
    giveUp,
    set(frac, text, hintText = '') {
      fg.style.strokeDashoffset = String(RING * (1 - Math.max(0, Math.min(1, frac))));
      label.textContent = text;
      hint.textContent = hintText;
      el.classList.toggle('broken', Boolean(hintText));
    },
    close() {
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
    },
  };
}

/** Hold continuous eye contact for `seconds`. Looking away resets the ring. */
export function requireEyeContact(seconds, { title = 'Look into my eyes', sub = '', timeout } = {}) {
  const limit = (timeout ?? seconds * 3 + 10) * 1000;
  const ui = ringOverlay(title, sub || `hold eye contact for ${seconds} seconds 👀`);
  return new Promise((resolve) => {
    let progress = 0;
    const t0 = performance.now();
    let last = t0;
    const finish = (ok) => {
      clearInterval(iv);
      ui.close();
      if (ok) play('ping', { volume: 0.5 });
      resolve(ok);
    };
    ui.giveUp.addEventListener('click', () => finish(false));
    const iv = setInterval(() => {
      if (state.killed) return finish(false);
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      if (state.attentive) progress += dt;
      else progress = 0;
      ui.set(progress / seconds, `${Math.max(0, seconds - progress).toFixed(1)}s`, state.attentive ? '' : 'LOOK AT ME. starting over.');
      if (progress >= seconds) finish(true);
      else if (now - t0 > limit) finish(false);
    }, 100);
  });
}

/** Smile at the camera for `seconds` (mouthSmile blendshapes). */
export function requireSmile(seconds, { timeout } = {}) {
  const limit = (timeout ?? seconds * 3 + 12) * 1000;
  const cam = hasCamera();
  const ui = ringOverlay('Smile for me 🙂', cam ? `a real smile. ${seconds} seconds.` : 'camera’s off… so I’ll just trust you. ugh.');
  return new Promise((resolve) => {
    let progress = 0;
    const t0 = performance.now();
    let last = t0;
    let honour = false;
    const finish = (ok) => {
      clearInterval(iv);
      ui.close();
      resolve(ok);
    };
    ui.giveUp.addEventListener('click', () => finish(false));
    if (!cam) {
      const b = h('button.btn-pink', { onclick: () => (honour = true) }, 'I’m smiling, I swear 🙂');
      ui.el.querySelector('.demand-card').append(b);
    }
    const iv = setInterval(() => {
      if (state.killed) return finish(false);
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      const smiling = cam ? att.smile > 0.4 : honour;
      progress = smiling ? progress + dt : Math.max(0, progress - dt * 2);
      ui.set(progress / seconds, cam ? `smile ${(att.smile * 100).toFixed(0)}%` : `${Math.max(0, seconds - progress).toFixed(1)}s`, smiling || progress > 0 ? '' : cam ? 'bigger. BIGGER.' : '');
      if (progress >= seconds) finish(true);
      else if (now - t0 > limit) finish(false);
    }, 100);
  });
}

/** Next typed chat message is graded by the AI for sincerity. */
export async function requireCompliment() {
  document.body.classList.add('awaiting-text');
  $('#chat-input')?.setAttribute('placeholder', 'type a compliment… a GOOD one');
  const text = await awaitUserText(35000);
  document.body.classList.remove('awaiting-text');
  $('#chat-input')?.setAttribute('placeholder', 'Message her… (or 🎙)');
  if (!text) return false;
  const res = await ask('compliment', buildContext({ text }));
  await her(res.line, { emotion: res.emotion, speakIt: true, ai: true });
  return Boolean(res.sincere);
}

/** Say a phrase out loud (SpeechRecognition), with a typed fallback. */
export function requirePhrase(phrase) {
  return new Promise((resolve) => {
    const heard = h('div.phrase-heard', {}, speechSupported ? 'listening… 🎙' : 'no mic support — type it 🙄');
    const inp = h('input.phrase-input', { placeholder: 'or type it here exactly…', autocomplete: 'off' });
    const retry = h('button.btn-pink', {}, '🎙 say it again');
    const giveUp = h('button.btn-ghost', {}, 'I can’t say that 💔');
    const el = h('div.demand-overlay', {}, h('div.demand-card', {}, h('div.demand-title', {}, 'Say it. Out loud.'), h('div.phrase-big', {}, `“${phrase}”`), heard, inp, h('div.row', {}, speechSupported ? retry : null, giveUp)));
    $('#overlay-root').append(el);
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stopListening();
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 30000);
    const check = (text) => {
      if (phraseMatch(text, phrase) >= 0.7) {
        heard.textContent = `“${text}” ✅`;
        play('ping', { volume: 0.5 });
        setTimeout(() => finish(true), 600);
        return true;
      }
      return false;
    };
    const listen = async () => {
      if (!speechSupported || done) return;
      heard.textContent = 'listening… 🎙';
      const text = await listenOnce({ timeout: 7000, onInterim: (t) => (heard.textContent = `“${t}”`) });
      if (done) return;
      if (!check(text)) heard.textContent = text ? `“${text}” — that is NOT what I said 🙄` : 'I didn’t hear anything. louder. with feeling.';
    };
    retry.addEventListener('click', listen);
    giveUp.addEventListener('click', () => finish(false));
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !check(inp.value)) heard.textContent = 'typo. try again. exactly.';
    });
    setTimeout(listen, 300);
  });
}

/** Tick a checkbox agreeing to a ridiculous term, then sign. */
export function requirePromise(phrase) {
  return new Promise((resolve) => {
    const box = h('input', { type: 'checkbox', id: `promise-${Date.now()}` });
    const sign = h('button.btn-pink', {}, 'Sign 💍');
    const msg = h('div.promise-msg', {}, '');
    const card = h('div.promise', {}, h('div.promise-title', {}, '📜 Legally binding (emotionally)'), h('label.promise-row', { for: box.id }, box, h('span', {}, phrase)), sign, msg);
    herWidget(card);
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sign.disabled = true;
      box.disabled = true;
      msg.textContent = ok ? 'signed. no take-backs 💖' : 'expired. like your promises.';
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 35000);
    sign.addEventListener('click', () => {
      if (!box.checked) {
        msg.textContent = 'tick the box first 🙄';
        return;
      }
      finish(true);
    });
  });
}

export async function runDemand(d) {
  if (!d || typeof d !== 'object') return true;
  await sleep(300);
  switch (d.type) {
    case 'eyeContact': return requireEyeContact(Math.round(d.seconds || 5), { title: `Look at me for ${Math.round(d.seconds || 5)} seconds` });
    case 'smile': return requireSmile(Math.round(d.seconds || 4));
    case 'compliment': return requireCompliment();
    case 'sayPhrase': return requirePhrase(d.phrase || 'I will never close Clingify');
    case 'promise': return requirePromise(d.phrase || 'I promise to reply within 2 minutes forever');
    default: return true;
  }
}
