// speechify(text): turns a chat line into something a voice engine can say
// like a human. Pure module (no DOM) so scripts/gen-voice.js can reuse it.
//
// Returns { say, segments, before, after }:
//   say      – cleaned text for cloud TTS (keeps "..." so the TTS pauses)
//   segments – sentence chunks for the browser engine, with pause hints
//   before / after – sound-effect names to play around the line

const EMOJI_SFX = [
  { re: /😭/u, name: 'sob', where: 'before' },
  { re: /🥺/u, name: 'sniffle', where: 'before' },
  { re: /[🙄😤]/u, name: 'sigh', where: 'before' },
  { re: /😏/u, name: 'short-laugh', where: 'after' },
  { re: /💔/u, name: 'heartbeat', where: 'after' },
];

const SLANG = [
  [/\bu\b/gi, 'you'], [/\bur\b/gi, "you're"], [/\bpls\b|\bplz\b/gi, 'please'],
  [/\brn\b/gi, 'right now'], [/\bsry\b/gi, 'sorry'], [/\bidk\b/gi, 'I don\'t know'],
  [/\bomg\b/gi, 'oh my god'], [/\blol\b/gi, 'haha'], [/\bbtw\b/gi, 'by the way'],
  [/\btbh\b/gi, 'to be honest'], [/\bwyd\b/gi, 'what are you doing'], [/\bhbu\b/gi, 'how about you'],
];

export function speechify(input) {
  let text = String(input ?? '');
  let before = null;
  let after = null;
  for (const m of EMOJI_SFX) {
    if (m.re.test(text)) {
      if (m.where === 'before' && !before) before = m.name;
      if (m.where === 'after' && !after) after = m.name;
    }
  }

  text = text
    .replace(/https?:\/\/\S+/g, '')                       // never read URLs
    .replace(/[*_`#~|<>[\]{}^]/g, '')                       // markdown + symbols
    .replace(/\([^)]*\d[^)]*\)/g, '')                       // "(4:12 PM)", "(3 missed calls)"
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu, '')
    .replace(/\d+\s*\/\s*\d+/g, '')                        // "7/10" style stats
    .replace(/\d+(\.\d+)?\s*%/g, '')                        // percentages
    .replace(/…/g, '...')
    .replace(/\.{4,}/g, '...')
    .replace(/([!?])\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/[:;,]\s*(?=[.!?]|$)/g, '') // "Sincerity: . liar" → "Sincerity. liar"
    .replace(/\s+([.,!?])/g, '$1')
    .replace(/^[\s.,!?]+/, '')
    .trim();

  for (const [re, rep] of SLANG) text = text.replace(re, rep);

  // "k" on its own is the flattest word in the language.
  if (/^k+\.?$/i.test(text)) text = 'okay.';
  text = text.replace(/(^|\s)k(\s|$|[.?!])/gi, '$1okay$2');

  // ALL CAPS words get spelled out by browser TTS ("W.H.O."), so soften them,
  // but remember them: the sentence they're in gets emphasis.
  const shouted = new Set();
  text = text.replace(/\b[A-Z]{2,}\b/g, (w) => {
    if (w === 'OK') return 'okay';
    shouted.add(w.toLowerCase());
    return w.toLowerCase();
  });

  if (!/[a-z]/i.test(text)) text = '';

  // Split into sentence-ish segments; "..." becomes a longer pause.
  const segments = [];
  const re = /[^.!?]+(\.\.\.|[.!?]+)?/g;
  let m;
  while ((m = re.exec(text))) {
    const chunk = m[0].trim();
    if (!chunk || !/[a-z]/i.test(chunk)) continue;
    const emphatic = chunk.toLowerCase().split(/[^a-z']+/).some((w) => shouted.has(w));
    segments.push({ text: chunk.replace(/\.\.\.$/, ','), pauseAfter: m[1] === '...' ? 650 : 0, emphatic });
  }

  return { say: text, segments, before, after };
}

// Normalised key used to match lines against pre-recorded clips.
export function lineKey(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
