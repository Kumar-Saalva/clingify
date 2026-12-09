// Smaller annoyances: quiet renames, fake ad breaks, the overreaction timeline.
// (Anti-recommender lives in escalation.js; rigged shuffle + skip guilt in player.js.)
import { state, isRunning, suspend } from './state.js';
import { $, h, pick, rand, sleep } from './ui.js';
import { player, renamePlaylist } from './player.js';
import { ask } from './ai.js';
import { buildContext } from './context.js';
import { speak } from './voice.js';
import { LINES } from './data/fallbacks.js';

const TITLES = ['Our Song', 'Why Did You Skip Me', 'Seen at 3:42 AM', 'Texts You Never Replied To', "I'm Fine (I'm Not)", 'You Looked Away', 'Come Back 🥺'];
const ARTISTS = ['Artist: Your Ex', 'Me 🥺', 'The One You Ignored'];
const PLAYLISTS = ['Songs That Remind Me Of Us', 'Things You Said', 'Our Anniversary (Every Day)', 'Why Won’t You Text Back', 'Sad Breakup Hits'];

// ---------------------------------------------------------------- quiet renames
function scheduleRename() {
  setTimeout(() => {
    if (isRunning()) {
      const r = Math.random();
      const songs = player.visible();
      const s = pick(songs);
      if (r < 0.45 && s) player.renameSong(s, 'title', pick(TITLES));
      else if (r < 0.75 && s) player.renameSong(s, 'artist', pick(ARTISTS));
      else renamePlaylist(1 + Math.floor(Math.random() * 4), pick(PLAYLISTS));
    }
    scheduleRename();
  }, rand(120000, 220000));
}

// ---------------------------------------------------------------- fake ad breaks
let adOpen = false;
export async function showAd() {
  if (adOpen || state.killed) return;
  adOpen = true;
  suspend(true);
  const wasPlaying = player.isPlaying;
  player.pause('ad');
  const premium = Math.random() < 0.5;
  const skip = h('button.ad-skip', { disabled: true }, 'Skip in 5…');
  const el = h(
    'div.ad',
    {},
    h('div.ad-tag', {}, 'Advertisement'),
    premium
      ? h('div.ad-body', {}, h('div.ad-big', {}, 'Clingify Premium ✨'), h('div.ad-line', {}, 'Remove ads? No.'), h('div.ad-line', {}, 'Remove ex? Also no.'), h('div.ad-small', {}, 'Only ₹∞/month. Billed emotionally.'))
      : h('div.ad-body', {}, h('div.ad-big', {}, 'This ad is the ex'), h('div.ad-line', {}, 'begging you to stay. 🥺'), h('div.ad-small', {}, 'That’s it. That’s the ad.')),
    skip,
  );
  $('#overlay-root').append(el);
  speak(premium ? LINES.adPremium.text : LINES.adBeg.text, premium ? 'smug' : 'desperate', { id: premium ? 'adPremium' : 'adBeg' });
  await new Promise((resolve) => {
    let n = 5;
    const iv = setInterval(() => {
      if (state.killed) {
        clearInterval(iv);
        return resolve();
      }
      n--;
      if (n > 0) skip.textContent = `Skip in ${n}…`;
      else if (n === 0) skip.textContent = 'Skip in 99…';
      else if (n === -2) {
        skip.textContent = 'fine. skip ▶';
        skip.disabled = false;
        clearInterval(iv);
      }
    }, 1000);
    skip.addEventListener('click', () => {
      clearInterval(iv);
      resolve();
    });
  });
  el.remove();
  suspend(false);
  adOpen = false;
  if (wasPlaying) player.play();
}

// ---------------------------------------------------------------- overreaction timeline
let tl = null;
export async function showTimeline() {
  if (tl || state.killed) return;
  tl = h('div.timeline', {}, h('div.timeline-title', {}, '📉 What happened (my version)'), h('div.timeline-list', {}, h('div.timeline-loading', {}, 'reconstructing events…')));
  $('#overlay-root').append(tl);
  const res = await ask('timeline', buildContext());
  if (!tl) return;
  const list = tl.querySelector('.timeline-list');
  list.innerHTML = '';
  const close = () => {
    tl?.remove();
    tl = null;
  };
  tl.addEventListener('click', close);
  for (const [i, e] of (res?.events || []).entries()) {
    await sleep(i === 0 ? 200 : 900);
    if (!tl) return;
    list.append(h('div.tl-item', {}, h('div.tl-time', {}, e.time), h('div.tl-dot'), h('div.tl-text', {}, e.text)));
  }
  const last = res?.events?.at(-1);
  if (last) speak(last.text, 'desperate');
  setTimeout(close, 6000);
}

export function initAnnoyances() {
  scheduleRename();
}
