// Live app context sent with every AI request, so she can reference what's
// actually happening ("you looked away 4 times during OUR song").
import { state, stats } from './state.js';
import { player } from './player.js';
import { fmtClock } from './ui.js';

export function isLateNight(d = new Date()) {
  const hr = d.getHours();
  return hr >= 23 || hr < 5;
}

export function buildContext(extra = {}) {
  const s = player.current;
  const fiveMin = Date.now() - 5 * 60000;
  return {
    song: s ? { title: s.title, artist: s.artist, isOurSong: s.isOurSong } : null,
    mood: state.mood,
    relationshipHealth: Math.round(state.health),
    inattentive: !state.attentive,
    inattentiveSeconds: Math.round(state.inattentiveSeconds),
    timesLookedAway: stats.timesLookedAway,
    totalInattentiveSeconds: Math.round(stats.totalInattentiveSeconds),
    longestEyeContact: Math.round(stats.longestEyeContact),
    tabSwitches: stats.tabSwitches,
    recentTabSwitches: state.recentTabSwitches.filter((t) => t > fiveMin).length,
    closeAttempts: stats.closeAttempts,
    closeStage: state.closeStageName,
    volume: Math.round(state.volume),
    volumeMethod: state.volumeMethod,
    breakupAttempts: stats.breakupAttemptsRejected,
    skips: stats.skips,
    sorryCount: stats.sorryCount,
    secondFaceIncidents: stats.secondFaceIncidents,
    phoneIncidents: stats.phoneIncidents,
    localTime: fmtClock(),
    lateNight: isLateNight(),
    ...extra,
  };
}
