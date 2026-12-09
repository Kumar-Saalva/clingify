// Thin wrapper around Web Speech API SpeechRecognition (Chrome/Edge).
// Every caller must also offer a text fallback.
import { cursor } from './cursor.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const speechSupported = Boolean(SR);

let active = null;

/**
 * listenOnce({timeout, onInterim}) → Promise<string> (final transcript, '' on
 * silence/error). Only one recognition runs at a time.
 */
export function listenOnce({ timeout = 8000, onInterim, lang = 'en-IN' } = {}) {
  if (!SR) return Promise.resolve('');
  stopListening();
  cursor.releaseForPrompt(); // the mic permission prompt needs the real cursor
  return new Promise((resolve) => {
    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = false;
    let finalText = '';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      active = null;
      try { rec.stop(); } catch { /* already stopped */ }
      resolve(finalText.trim());
    };
    const timer = setTimeout(finish, timeout);
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript + ' ';
        else interim += r[0].transcript;
      }
      onInterim?.((finalText + interim).trim());
    };
    rec.onerror = finish;
    rec.onend = finish;
    active = { rec, finish };
    try {
      rec.start();
    } catch {
      finish();
    }
  });
}

export function stopListening() {
  active?.finish();
  active = null;
}

/** Fraction of the target phrase's words present in the heard text. */
export function phraseMatch(heard, target) {
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const want = norm(target);
  const got = new Set(norm(heard));
  if (!want.length) return 0;
  return want.filter((w) => got.has(w)).length / want.length;
}
