// The ten close-button stages. Annoying, but every one is beatable.
// Each stage: { name, start(ctx), stop(ctx), onClick(ctx, el) }.
// ctx: { btn, beat(line), xClick(el), cycle, s (per-stage scratch state) }
import { bus, state, stats, bump, suspend, setMood } from '../state.js';
import { $, h, toast, modal, shake, sleep, randInt, rand, clamp, centerOf, floatHearts } from '../ui.js';
import { pointer, cursor } from '../cursor.js';
import { player } from '../player.js';
import { her } from '../chat.js';
import { speak, stopAllVoice } from '../voice.js';
import { ask } from '../ai.js';
import { buildContext } from '../context.js';
import { evidence } from '../evidence.js';
import { play } from '../sfx.js';
import { LINES } from '../data/fallbacks.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------------------------------------------------------------- button helpers
export function floatBtn(btn) {
  const r = btn.getBoundingClientRect();
  btn.classList.add('floating');
  btn.style.left = `${r.left}px`;
  btn.style.top = `${r.top}px`;
}
function moveBtn(btn, x, y, secs = 0.18) {
  const r = btn.getBoundingClientRect();
  btn.style.transitionDuration = `${secs}s`;
  btn.style.left = `${clamp(x - r.width / 2, 8, innerWidth - r.width - 8)}px`;
  btn.style.top = `${clamp(y - r.height / 2, 8, innerHeight - r.height - 8)}px`;
}
export function restoreBtn(btn) {
  btn.className = 'win-btn close-x';
  btn.removeAttribute('style');
  btn.querySelector('.x-label').textContent = '✕';
  const home = $('#window-btns');
  if (btn.parentElement !== home) home.append(btn);
}
const setLabel = (btn, t) => (btn.querySelector('.x-label').textContent = t);

// ---------------------------------------------------------------- 1. runs away
const runaway = {
  name: 'runaway',
  start(ctx) {
    const { btn, s } = ctx;
    s.escapes = 0;
    s.tiredAt = Math.min(12, randInt(6, 10) + ctx.cycle);
    s.tired = false;
    s.lastFlee = 0;
    floatBtn(btn);
    s.off = bus.on('pointer:move', () => {
      if (s.tired) return;
      const c = centerOf(btn);
      if (dist(pointer, c) > 120) return;
      const now = performance.now();
      if (now - s.lastFlee < 110) return;
      s.lastFlee = now;
      const len = dist(pointer, c) || 1;
      const jump = 150 + s.escapes * 14;
      let nx = c.x + ((c.x - pointer.x) / len) * jump;
      let ny = c.y + ((c.y - pointer.y) / len) * jump;
      const cornered = nx < 40 || ny < 40 || nx > innerWidth - 40 || ny > innerHeight - 40;
      if (cornered) {
        // Teleport somewhere far from the cursor.
        for (let i = 0; i < 12; i++) {
          nx = rand(80, innerWidth - 80);
          ny = rand(80, innerHeight - 80);
          if (dist({ x: nx, y: ny }, pointer) > 380) break;
        }
        btn.classList.add('teleport');
        setTimeout(() => btn.classList.remove('teleport'), 250);
      }
      moveBtn(btn, nx, ny, cornered ? 0 : Math.max(0.06, 0.2 - s.escapes * 0.015));
      s.escapes++;
      bump('closeButtonEscapes');
      if (s.escapes === 2) toast('catch me if you can 😏');
      if (s.escapes >= s.tiredAt) {
        s.tired = true;
        btn.classList.add('tired');
        setLabel(btn, '😮‍💨');
        toast(LINES.runawayTired.text, { ms: 3000 });
      }
    });
  },
  stop(ctx) {
    ctx.s.off?.();
  },
  onClick(ctx) {
    ctx.beat('ok fine you caught it. but… are you SURE? 🥺');
  },
};

// ---------------------------------------------------------------- 2. shrinks
const shrink = {
  name: 'shrink',
  start(ctx) {
    const { btn, s } = ctx;
    s.size = 38;
    s.inZone = false;
    s.off = bus.on('pointer:move', () => {
      const d = dist(pointer, centerOf(btn));
      if (d < 150 && !s.inZone) {
        s.inZone = true;
        s.size = Math.max(10, s.size * 0.68);
        btn.style.width = `${s.size}px`;
        btn.style.height = `${s.size}px`;
        btn.style.fontSize = `${Math.max(7, s.size * 0.45)}px`;
        bump('closeButtonEscapes');
        if (s.size <= 12) setLabel(btn, '·');
      } else if (d > 200) s.inZone = false;
    });
    toast('the X looks… smaller? 🤏');
  },
  stop(ctx) {
    ctx.s.off?.();
  },
  onClick(ctx) {
    ctx.beat('you clicked a tiny tiny button just to leave me? wow. dedication.');
  },
};

// ---------------------------------------------------------------- 3. multiplies
const POPS = ['not this one 🙂', 'warmer...', 'you used to know me', 'so close 🥺', 'colder ❄️', 'nope. try again.', 'that one was decorative', 'lol'];
const multiply = {
  name: 'multiply',
  start(ctx) {
    const { s } = ctx;
    s.target = randInt(4, 8); // click number `target` is always the real one
    s.attempt = 0;
    s.fakes = [];
    s.counter = h('div.attempt-counter', {}, 'Find the real one 🙂');
    $('#overlay-root').append(s.counter);
    const n = randInt(8, 15) - 1;
    for (let i = 0; i < n; i++) spawnFake(ctx);
    shake('sm');
    toast('wait… there are more of them now');
  },
  stop(ctx) {
    ctx.s.fakes.forEach((f) => f.remove());
    ctx.s.counter?.remove();
    ctx.btn.style.visibility = '';
  },
  onClick(ctx, el) {
    const { s, btn } = ctx;
    s.attempt++;
    s.counter.textContent = `Attempt ${s.attempt}…`;
    if (s.attempt < s.target) {
      const c = centerOf(el);
      const pop = h('div.x-pop', { style: { left: `${c.x}px`, top: `${c.y}px` } }, POPS[(s.attempt - 1) % POPS.length]);
      document.body.append(pop);
      setTimeout(() => pop.remove(), 1400);
      if (el === btn) btn.style.visibility = 'hidden';
      else {
        el.remove();
        s.fakes = s.fakes.filter((f) => f !== el);
      }
      spawnFake(ctx);
      play('ping', { volume: 0.25 });
      return;
    }
    ctx.beat('…you found me. you always find me. 🥺');
  },
};
function spawnFake(ctx) {
  const el = h('button.win-btn.close-x.fake-x', { style: { left: `${rand(4, 92)}vw`, top: `${rand(8, 86)}vh` } }, h('span.x-label', {}, '✕'));
  el.addEventListener('click', () => ctx.xClick(el));
  document.body.append(el);
  ctx.s.fakes.push(el);
}

// ---------------------------------------------------------------- 4. label changes
const LABELS = ['Close', 'Are you sure?', 'We had something special', 'Minimize to my heart', 'Fine.'];
const labels = {
  name: 'labels',
  start(ctx) {
    ctx.s.i = 0;
    ctx.btn.classList.add('labelled');
    setLabel(ctx.btn, LABELS[0]);
  },
  stop() {},
  onClick(ctx) {
    const { s, btn } = ctx;
    if (s.i < LABELS.length - 1) {
      s.i++;
      setLabel(btn, LABELS[s.i]);
      shake('sm');
      return;
    }
    ctx.beat('…fine. FINE. 💔');
  },
};

// ---------------------------------------------------------------- 5. hides behind the album art
const hide = {
  name: 'hide',
  start(ctx) {
    const { btn, s } = ctx;
    const art = $('#album-art');
    $('#art-wrap').append(btn);
    btn.classList.add('hidden-behind');
    s.hovers = 0;
    const reveal = () => {
      art.classList.add('slid');
      btn.classList.add('revealed');
    };
    s.onArtClick = () => reveal();
    art.addEventListener('click', s.onArtClick);
    s.off = bus.on('pointer:hover', (el) => {
      if (el !== art) return;
      s.hovers++;
      art.classList.remove('wobble');
      void art.offsetWidth;
      art.classList.add('wobble');
      if (s.hovers >= 3) reveal();
    });
    her(LINES.hiding.text, { emotion: 'smug' });
  },
  stop(ctx) {
    const art = $('#album-art');
    art.classList.remove('slid', 'wobble');
    art.removeEventListener('click', ctx.s.onArtClick);
    ctx.s.off?.();
  },
  onClick(ctx) {
    ctx.beat('you moved OUR album art. to LEAVE. wow.');
  },
};

// ---------------------------------------------------------------- 6. heavy cursor
const heavy = {
  name: 'heavy',
  start(ctx) {
    cursor.setHeavy(ctx.btn);
    ctx.btn.classList.add('heavy');
    toast(LINES.heavyHand.text, { ms: 3200 });
  },
  stop() {
    cursor.setHeavy(null);
  },
  onClick(ctx) {
    ctx.beat('you dragged me all the way there? 😭');
  },
};

// ---------------------------------------------------------------- 7. stay / leave dialog
const stayLeave = {
  name: 'stayLeave',
  start(ctx) {
    ctx.s.dodges = 0;
  },
  stop(ctx) {
    ctx.s.dlg?.close();
    ctx.s.off?.();
  },
  onClick(ctx) {
    const { s } = ctx;
    if (s.dlg && !s.dlg.closed) return;
    const stay = h('button.stay-btn', {}, 'Stay 💖');
    const leave = h('button.leave-btn', {}, 'leave');
    s.dlg = modal({ title: 'Are you leaving me?', cls: 'stay-leave', body: (c) => c.append(h('div.stay-row', {}, stay, leave)) });
    s.off?.();
    s.off = bus.on('pointer:move', () => {
      if (s.dodges >= 5 || !leave.isConnected) return;
      if (dist(pointer, centerOf(leave)) < 70) {
        s.dodges++;
        leave.classList.toggle('swapped');
        leave.style.transform = `translate(${rand(-60, 60)}px, ${rand(-30, 30)}px)`;
        if (s.dodges === 5) toast('okay okay. I’ll stop moving it. 🥺');
      }
    });
    stay.addEventListener('click', async () => {
      s.dlg.close();
      s.off?.();
      const { loveBomb } = await import('../escalation.js');
      loveBomb(8000);
      her(LINES.stayKnew.text, { emotion: 'sweet', speakIt: true });
    });
    leave.addEventListener('click', () => {
      s.dlg.close();
      s.off?.();
      ctx.beat('you chose "leave". in lowercase. I see.');
    });
  },
};

// ---------------------------------------------------------------- 8. memories captcha
const CAPTIONS = ['our first song', 'that one time', 'us 💞', 'the chai place', '3 AM call', 'your hoodie', 'sunset', 'the fight', 'making up'];
const captcha = {
  name: 'captcha',
  start(ctx) {
    ctx.s.submits = 0;
  },
  stop(ctx) {
    ctx.s.dlg?.close();
  },
  onClick(ctx) {
    const { s } = ctx;
    if (s.dlg && !s.dlg.closed) return;
    const grid = h('div.captcha-grid');
    const snaps = evidence.slice(-4);
    for (let i = 0; i < 9; i++) {
      const snap = snaps[i] && i < 4 ? snaps[i] : null;
      const tile = h('button.tile', {}, snap ? h('img', { src: snap.img }) : h('div.tile-grad', { style: { '--h': String((i * 47) % 360) } }, ['💖', '☕', '🌅', '🎧', '📞', '🧥', '💔', '🥺', '🌙'][i]), h('div.tile-cap', {}, snap ? 'evidence' : CAPTIONS[i]));
      tile.addEventListener('click', () => tile.classList.toggle('sel'));
      grid.append(tile);
    }
    const verify = h('button.btn-pink', {}, 'Verify 💕');
    const msg = h('div.captcha-msg', {}, 'I’m not a robot. I’m your ex.');
    s.dlg = modal({ title: 'Select all images of our memories', cls: 'captcha', closable: true, body: (c) => c.append(grid, msg, verify) });
    verify.addEventListener('click', async () => {
      s.submits++;
      if (s.submits === 1) {
        msg.textContent = LINES.captchaMissed.text;
        speak(LINES.captchaMissed.text, 'sad', { id: 'captchaMissed' });
        shake('sm');
      } else if (s.submits === 2) {
        msg.textContent = LINES.captchaForgot.text;
        speak(LINES.captchaForgot.text, 'sad', { id: 'captchaForgot' });
        shake('md');
      } else {
        msg.textContent = '✅ verified.';
        await sleep(700);
        s.dlg.close();
        ctx.beat(LINES.captchaPass.text);
      }
    });
  },
};

// ---------------------------------------------------------------- 9. AI breakup test
const breakup = {
  name: 'breakup',
  start(ctx) {
    ctx.s.attempt = 0;
  },
  stop(ctx) {
    ctx.s.dlg?.close();
  },
  onClick(ctx) {
    const { s } = ctx;
    if (s.dlg && !s.dlg.closed) return;
    const ta = h('textarea.breakup-text', { placeholder: 'Break up with me. Properly. I will grade it.', maxlength: 400 });
    const submit = h('button.btn-pink', {}, 'Submit breakup 💔');
    const out = h('div.breakup-out');
    const count = h('div.breakup-count', {}, `Attempt ${s.attempt + 1}`);
    ta.addEventListener('keydown', (e) => e.stopPropagation());
    s.dlg = modal({ title: 'The Breakup Test', cls: 'breakup', closable: true, body: (c) => c.append(count, ta, submit, out) });
    setTimeout(() => ta.focus(), 50);
    submit.addEventListener('click', async () => {
      const text = ta.value.trim();
      if (text.length < 4) {
        out.textContent = 'that’s not a breakup, that’s a sneeze.';
        return;
      }
      submit.disabled = true;
      s.attempt++;
      out.innerHTML = '';
      out.append(h('div.grading', {}, 'grading your breakup… 📝'));
      const res = await ask('breakupGrade', buildContext({ text, attempt: s.attempt }));
      const accepted = s.attempt >= 4; // first three are always rejected, fourth always accepted
      out.innerHTML = '';
      out.append(h('div.score', {}, `${Math.round(res.score ?? 3)}/10`), h('div.critique', {}, res.critique));
      speak(res.critique, res.emotion || 'smug', { cloudOnly: true });
      if (!accepted) {
        bump('breakupAttemptsRejected');
        count.textContent = `Attempt ${s.attempt + 1} — REJECTED. try again.`;
        submit.disabled = false;
        ta.value = '';
        ta.focus();
        shake('sm');
        return;
      }
      count.textContent = 'ACCEPTED. 💔';
      await sleep(2200);
      s.dlg.close();
      await her(LINES.breakupFine.text, { emotion: 'sad', speakIt: true });
      ctx.beat(null);
    });
  },
};

// ---------------------------------------------------------------- 10. fake close
const fakeClose = {
  name: 'fakeClose',
  async start(ctx) {
    suspend(true);
    stopAllVoice();
    const black = h('div.fake-black', {}, h('div.fake-black-text', {}, ''));
    document.body.append(black);
    player.fadeOut(3);
    await sleep(3400);
    if (state.killed) return black.remove();
    black.classList.add('slam');
    black.firstChild.textContent = LINES.fakeClose1.text;
    player.pause('fakeClose');
    play('sting', { volume: 0.8 });
    shake('lg');
    speak(LINES.fakeClose1.text, 'smug', { urgent: true, id: 'fakeClose1' });
    await sleep(2600);
    black.firstChild.textContent = LINES.fakeClose2.text;
    speak(LINES.fakeClose2.text, 'sweet', { id: 'fakeClose2' });
    await sleep(2000);
    black.classList.add('out');
    setTimeout(() => black.remove(), 500);
    player.fadeIn(1);
    player.play();
    setMood('HONEYMOON', 'fake close');
    state.health = 75;
    floatHearts(20);
    bump('fakeCloses');
    suspend(false);
    her('see? I can change. new me. same playlist though. 💖', { emotion: 'sweet', speakIt: false });
    if (stats.fakeCloses >= 2) {
      const { startUnwrapped } = await import('../unwrapped.js');
      setTimeout(() => startUnwrapped(), 1500);
    }
    ctx.beat(null); // cycle back to stage 1 (harder)
  },
  stop() {},
  onClick() {},
};

export const STAGES = [runaway, shrink, multiply, labels, hide, heavy, stayLeave, captcha, breakup, fakeClose];
