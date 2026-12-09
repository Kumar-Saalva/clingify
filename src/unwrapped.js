// "Clingify Unwrapped" finale (U, and auto after the 2nd fake close).
import { state, stats, suspend } from './state.js';
import { $, h, sleep } from './ui.js';
import { player } from './player.js';
import { speak, stopAllVoice } from './voice.js';
import { evidence } from './evidence.js';
import { play } from './sfx.js';
import { UNWRAPPED_END } from './data/fallbacks.js';

let open = false;

function slides() {
  const mins = (stats.totalInattentiveSeconds / 60).toFixed(1);
  const top = evidence.at(-1);
  return [
    { big: '2026', label: 'Clingify Unwrapped', line: 'your year with me. well. your session. same thing.', emotion: 'sweet' },
    { big: stats.timesLookedAway, label: 'times you looked away', line: `you looked away ${stats.timesLookedAway} times. I counted. every. single. one.`, emotion: 'sad' },
    { big: mins, label: 'minutes you ignored me', line: `${mins} minutes of ignoring me. that's a whole song. our song.`, emotion: 'desperate' },
    { big: `${Math.round(stats.longestEyeContact)}s`, label: 'longest eye contact', line: `${Math.round(stats.longestEyeContact)} seconds of eye contact. our best moment.`, emotion: 'sweet' },
    { big: stats.breakupAttemptsRejected, label: 'breakup attempts rejected', line: 'every breakup, rejected. you are welcome.', emotion: 'smug' },
    { big: stats.closeButtonEscapes, label: 'close-button escapes', line: 'the close button ran away from you. it was on my side.', emotion: 'smug' },
    { big: stats.volumeDeals, label: 'volume deals made with me', line: 'all those deals. I remember every term.', emotion: 'smug' },
    { big: stats.secondFaceIncidents, label: 'times I caught someone else', line: stats.secondFaceIncidents ? 'and yes. I saw her.' : 'no one else. good. keep it that way.', emotion: 'angry' },
    top ? { img: top.img, label: 'Top evidence', line: 'and my favourite piece of evidence.', emotion: 'smug' } : null,
    { big: '97/100', label: 'Toxicity Score — you’re the problem.', line: "toxicity score: ninety seven out of a hundred. you're the problem.", emotion: 'sarcastic' },
    { big: '💖', label: UNWRAPPED_END.text, line: UNWRAPPED_END.text, emotion: 'sweet', final: true },
  ].filter(Boolean);
}

export async function startUnwrapped() {
  if (open || state.killed) return;
  open = true;
  suspend(true);
  stopAllVoice();
  player.setPenalty(0.45, 1);
  const stage = h('div.unwrapped-slide');
  const dots = h('div.unwrapped-dots');
  const wrap = h('div.unwrapped', {}, stage, dots);
  $('#overlay-root').append(wrap);
  let advance = null;
  wrap.addEventListener('click', () => advance?.());

  const list = slides();
  list.forEach(() => dots.append(h('span')));
  for (let i = 0; i < list.length && open; i++) {
    const s = list[i];
    dots.children[i]?.classList.add('on');
    stage.innerHTML = '';
    stage.className = `unwrapped-slide hue-${i % 5}`;
    stage.append(s.img ? h('img.unwrapped-img', { src: s.img }) : h('div.unwrapped-big', {}, String(s.big)), h('div.unwrapped-label', {}, s.label));
    play('ping', { volume: 0.35 });
    if (s.final) {
      const stay = h('button.btn-pink', {}, 'Stay forever 💖');
      const bye = h('button.btn-ghost', {}, 'ok bye 💔 (kill switch)');
      stage.append(h('div.row', {}, stay, bye));
      stay.addEventListener('click', (e) => {
        e.stopPropagation();
        close();
      });
      bye.addEventListener('click', async (e) => {
        e.stopPropagation();
        const { killSwitch } = await import('./demo.js');
        killSwitch();
      });
      speak(s.line, s.emotion);
      return;
    }
    const spoken = speak(s.line, s.emotion);
    await Promise.race([
      Promise.all([spoken, sleep(3200)]).then(() => sleep(500)),
      sleep(9000),
      new Promise((r) => (advance = r)),
    ]);
    advance = null;
  }

  function close() {
    if (!open) return;
    open = false;
    wrap.remove();
    suspend(false);
    player.setPenalty(1, 1);
  }
}
