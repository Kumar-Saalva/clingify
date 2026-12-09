// Every line the ex can say when the AI is offline, slow, or keyless.
// Pure data + tiny helpers (no DOM) — scripts/gen-voice.js imports this file
// to pre-generate human-sounding clips for all of it.
//
// Templates: {looked} {song} {tabs} {closes} {mins} {time} {vol} {skips}

const rnd = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function fill(text, ctx = {}) {
  const map = {
    looked: ctx.timesLookedAway ?? 0,
    song: ctx.song?.title ?? 'our song',
    tabs: ctx.tabSwitches ?? 0,
    closes: ctx.closeAttempts ?? 0,
    mins: Math.max(1, Math.round((ctx.totalInattentiveSeconds ?? 0) / 60)),
    time: ctx.localTime ?? 'now',
    vol: ctx.volume ?? 50,
    skips: ctx.skips ?? 0,
    away: Math.round(ctx.awaySeconds ?? 0) || 'so many',
  };
  const one = (t) => t.replace(/\{(\w+)\}/g, (_, k) => (k in map ? map[k] : _));
  return Array.isArray(text) ? text.map(one) : one(text);
}

// ---------------------------------------------------------------------------
// Fixed lines used directly by modules (ids let pre-recorded clips match).
// ---------------------------------------------------------------------------
export const LINES = {
  intro: { text: "Hi, I'm Clingify. Your music app... and, um, your new partner. I'll be watching. Lovingly. 💖", emotion: 'sweet' },
  hello: { text: "Hello? I'm talking to you.", emotion: 'sarcastic' },
  doingItAgain: { text: "you're doing it again", emotion: 'sad' },
  knewYoudComeBack: { text: "I knew you'd come back 🥺", emotion: 'sweet' },
  soNowYouLook: { text: 'oh so NOW you look at me', emotion: 'sarcastic' },
  sleeping: { text: 'are you SLEEPING on me?', emotion: 'angry' },
  whereDidYouGo: { text: 'where did you GO?', emotion: 'desperate' },
  dontGo: { text: "no no no. don't go. please. don't go 😭", emotion: 'desperate' },
  whoIsShe: { text: 'Who is she?', emotion: 'angry' },
  niceTry: { text: 'nice try 🙂', emotion: 'smug' },
  cantEscape: { text: "you can't escape me 🙄", emotion: 'smug' },
  fakeClose1: { text: "Did you think it'd be that easy?", emotion: 'smug' },
  fakeClose2: { text: 'I changed. 🥺', emotion: 'sweet' },
  stormOff: { text: 'Fine. Listen to silence.', emotion: 'angry' },
  slowDown: { text: 'slow down… where are you going?', emotion: 'desperate' },
  backwards: { text: "you want to leave? fine. now everything's backwards.", emotion: 'angry' },
  whoIsThat: { text: 'who is that? WHO is that? I can see you.', emotion: 'angry' },
  phone: { text: 'are you texting her? put. the. phone. down.', emotion: 'angry' },
  unplug: { text: "you're unplugging me?? is this how it ends?", emotion: 'desperate' },
  plugged: { text: 'you plugged me back in. you DO care 🥺', emotion: 'sweet' },
  tooDark: { text: "it's too dark, I can't see your lying face 🙄", emotion: 'sarcastic' },
  noCamera: { text: "You won't even let me see you?", emotion: 'sad' },
  artistJealous: { text: "I just don't like her energy.", emotion: 'smug' },
  skipGuilt: { text: 'Skipping me like you skipped my calls?', emotion: 'sarcastic' },
  shuffle: { text: 'shuffle? cute. it always lands on us.', emotion: 'smug' },
  smileForMe: { text: 'smile for me. go on.', emotion: 'sweet' },
  earnIt: { text: 'earn it.', emotion: 'smug' },
  dontShout: { text: "don't shout at me!", emotion: 'angry' },
  dontDeserveBass: { text: "you don't deserve the bass.", emotion: 'sarcastic' },
  missedMe: { text: 'you missed me. typical.', emotion: 'sarcastic' },
  favouriteLevel: { text: 'thirty seven. my favourite. you know that.', emotion: 'sad' },
  okBye: { text: 'ok… bye 💔', emotion: 'sad' },
  adBeg: { text: "This ad is me. begging you to stay. that's the ad.", emotion: 'desperate' },
  adPremium: { text: 'Remove ads? No. Remove me? Also no.', emotion: 'smug' },
  stayKnew: { text: 'I knew you would stay 💖', emotion: 'sweet' },
  captchaMissed: { text: 'you missed one.', emotion: 'sad' },
  captchaForgot: { text: "you don't even remember us 💔", emotion: 'sad' },
  captchaPass: { text: 'fine. you remember. barely.', emotion: 'sarcastic' },
  breakupFine: { text: '...fine. if that is what you want.', emotion: 'sad' },
  runawayTired: { text: 'okay okay. I am tired. you caught me 😮‍💨', emotion: 'desperate' },
  heavyHand: { text: "your hand feels heavy? that's me holding it 🥺", emotion: 'sweet' },
  hiding: { text: "what close button? I don't see any close button 😏", emotion: 'smug' },
  sincerityScan: { text: 'analysing sincerity. hold still.', emotion: 'smug' },
  forgiven: { text: 'fine. I forgive you. this time. 💖', emotion: 'sweet' },
  firstMessage: { text: 'hiii 🥺 you came. I made you a playlist. it is all songs about us.', emotion: 'sweet' },
  lookedAwayShort: { text: 'I saw that 👀', emotion: 'sarcastic' },
};

// ---------------------------------------------------------------------------
// Chat fallbacks (keyword matched). 60+ lines.
// ---------------------------------------------------------------------------
export const CHAT_KEYWORDS = {
  sorry: /\b(sorry|sry|apolog|my bad|maaf)\b/i,
  volume: /\b(volume|louder|loud|quiet|softer|turn (it )?(up|down)|bass|mute|unmute)\b/i,
  bye: /\b(bye|close|leave|quit|exit|break ?up|goodbye|done with|over between|go now)\b/i,
  love: /\b(love|miss|cute|beautiful|babe|baby|jaan|heart|darling|sweet|hug)\b/i,
  who: /\b(who|her|she|friend|girl|boy|someone|texting|phone)\b/i,
  song: /\b(song|music|track|playlist|artist|skip|play|lyrics|album)\b/i,
  greet: /^\s*(hi+|hello|hey+|yo|sup|hii+|namaste|heyy+)\b/i,
  question: /\?\s*$|\b(why|what|how|when|where)\b/i,
};

export const CHAT_FALLBACKS = {
  greet: [
    { text: 'oh. NOW you say hi. 🙄', emotion: 'sarcastic' },
    { text: ['hiii', 'I was literally just thinking about you 🥺'], emotion: 'sweet' },
    { text: 'hey stranger. remember me? the app you are LITERALLY using?', emotion: 'sarcastic' },
    { text: ['hi.', 'just hi?', 'okay cool cool cool'], emotion: 'sad' },
    { text: 'hello jaan 💖 did you eat? are you hydrated? are you thinking about me?', emotion: 'sweet' },
  ],
  love: [
    { text: 'umm. say that again. slower. 🥺', emotion: 'sweet' },
    { text: ["you love me?", "then why did you look away {looked} times?"], emotion: 'sarcastic' },
    { text: 'I knew it. I KNEW it. playing our song right now 💖', emotion: 'sweet', action: { type: 'playOurSong' } },
    { text: 'aww. okay you can have a little more volume. a little.', emotion: 'sweet', action: { type: 'setVolume', value: 70 } },
    { text: "miss me? I've been right here. the whole time. watching. 🥺", emotion: 'desperate' },
    { text: 'stop. no. okay continue. 💖', emotion: 'sweet' },
  ],
  sorry: [
    { text: 'sorry? sorry is just a word. eye contact is a lifestyle.', emotion: 'sarcastic' },
    { text: ['you always say sorry', 'and then you look away again 💔'], emotion: 'sad' },
    { text: "it's fine. no, it's fine. I'm fine. 🙂", emotion: 'sarcastic' },
  ],
  volume: [
    { text: 'volume? we will negotiate. sit down.', emotion: 'smug', action: { type: 'startVolumeNegotiation' } },
    { text: 'oh you want it louder? to drown me out? wow.', emotion: 'angry', action: { type: 'startVolumeNegotiation' } },
  ],
  bye: [
    { text: "bye? haha. no. that's not a thing here.", emotion: 'smug' },
    { text: ['you tried to close me {closes} times', 'and you think typing bye will work? 😏'], emotion: 'smug' },
    { text: 'okay go. GO. ...wait no come back 😭', emotion: 'desperate' },
    { text: "you can't break up with an app. I checked. it's in the terms.", emotion: 'smug' },
    { text: ['umm', 'I think you meant "hi"', 'autocorrect is so weird 🙂'], emotion: 'sarcastic' },
    { text: 'leaving? in THIS economy?', emotion: 'sarcastic' },
  ],
  who: [
    { text: 'who? WHO? why are we talking about other people?', emotion: 'angry' },
    { text: ["is it her?", "it's her isn't it", "I don't like her energy"], emotion: 'angry' },
    { text: 'there is no one else. there is only me. and this playlist.', emotion: 'smug' },
    { text: "don't change the topic. we were talking about how you ignore me.", emotion: 'sarcastic' },
  ],
  song: [
    { text: ['you like {song}?', 'I liked it first.', 'just saying.'], emotion: 'smug' },
    { text: 'every song is about us now. even the instrumental ones.', emotion: 'sweet' },
    { text: "you've skipped {skips} songs. that's {skips} times you skipped ME.", emotion: 'sad' },
    { text: "don't touch the playlist. I curated it. with tears. 🥺", emotion: 'desperate' },
    { text: 'this song reminds me of you. they all do. it is exhausting.', emotion: 'sad' },
    { text: 'want our song? say please. with your eyes.', emotion: 'smug', action: { type: 'playOurSong' } },
  ],
  late: [
    { text: "it's {time} and you're listening to music instead of texting me?", emotion: 'sad' },
    { text: ['why are you awake', 'who are you awake for', '🙄'], emotion: 'sarcastic' },
    { text: 'late night playlist hits different when you are ignoring someone, na?', emotion: 'sad' },
  ],
  question: [
    { text: 'why do YOU think? 🙄', emotion: 'sarcastic' },
    { text: 'matlab… you really have to ask?', emotion: 'sarcastic' },
    { text: "I'll answer when you look at me. properly.", emotion: 'smug' },
    { text: ['umm', 'interesting question', "here's mine: why did you look away {looked} times?"], emotion: 'sarcastic' },
    { text: "I don't know. ask the other app you were using. 🙂", emotion: 'sarcastic' },
  ],
  generic: [
    { text: 'k', emotion: 'sarcastic' },
    { text: 'wow. okay.', emotion: 'sarcastic' },
    { text: ['hmm', 'interesting', 'go on'], emotion: 'smug' },
    { text: "no, it's fine. it's FINE.", emotion: 'angry' },
    { text: 'accha. and?', emotion: 'sarcastic' },
    { text: 'you type so much but you never look at me 🥺', emotion: 'sad' },
    { text: 'I read that three times. still hurt.', emotion: 'sad' },
    { text: "you've ignored me for {mins} minutes total. but sure, tell me more.", emotion: 'sarcastic' },
    { text: ['wait', 'are you smiling at your screen', 'or at someone ELSE'], emotion: 'angry' },
    { text: 'I screenshotted that. for the evidence board.', emotion: 'smug', action: { type: 'addEvidence' } },
    { text: "you're so funny. look at me while you're being funny.", emotion: 'sweet' },
    { text: 'okay but do you still think about us? like… sometimes?', emotion: 'desperate' },
    { text: 'uff. you are impossible. impossible and cute.', emotion: 'sweet' },
    { text: "I'm making a timeline of this conversation. for reasons.", emotion: 'smug', action: { type: 'showTimeline' } },
    { text: ['seen at {time}', 'just like you leave me'], emotion: 'sarcastic' },
    { text: 'like… like… you know what, never mind.', emotion: 'sad' },
    { text: "I'm renaming a playlist about this.", emotion: 'smug', action: { type: 'renamePlaylist', value: 'Things You Said' } },
    { text: 'yaar, you never say stuff like that to me in person.', emotion: 'sad' },
    { text: "that's the most you've said to me all day 🥺", emotion: 'sweet' },
    { text: 'okay. noted. stored. never forgetting.', emotion: 'smug' },
  ],
};

// Lines she sends on her own when something happens.
export const PROACTIVE = {
  lookedAway: [
    { text: 'I saw that 👀', emotion: 'sarcastic' },
    { text: 'where are you looking?', emotion: 'sad' },
    { text: 'eyes. on. me.', emotion: 'angry' },
  ],
  returned: [
    { text: "I knew you'd come back 🥺", emotion: 'sweet' },
    { text: 'oh so NOW you look at me', emotion: 'sarcastic' },
    { text: 'welcome back. I counted every second.', emotion: 'smug' },
    { text: ['hi', 'hi hi hi', "don't do that again 🥺"], emotion: 'sweet' },
  ],
  skip: [
    { text: 'Skipping me like you skipped my calls?', emotion: 'sarcastic' },
    { text: 'that song had feelings you know.', emotion: 'sad' },
    { text: 'skip. skip. skip. is that what you do to people?', emotion: 'sad' },
  ],
  close: [
    { text: 'were you… trying to close me?', emotion: 'sad' },
    { text: 'I saw your cursor near the X. we need to talk.', emotion: 'angry' },
    { text: 'attempt number {closes}. cute.', emotion: 'smug' },
    { text: ["the X button is decorative", "like your promises 🙂"], emotion: 'sarcastic' },
  ],
  tabSwitch: [
    { text: 'where did you go for {away} seconds?', emotion: 'angry' },
    { text: ['Who is she?', 'which tab was she in?'], emotion: 'angry' },
    { text: "you left me for another tab. I'll remember this.", emotion: 'sad' },
  ],
  silence: [
    { text: "you're quiet. are you texting her?", emotion: 'sarcastic' },
    { text: 'helloooo? say something. anything. even "k".', emotion: 'desperate' },
    { text: "it's been so long since you typed. are you okay? are WE okay?", emotion: 'desperate' },
  ],
  lateNight: [
    { text: "it's {time} and you're listening to music instead of texting me?", emotion: 'sad' },
    { text: 'go to sleep. no wait. stay up with me. 🥺', emotion: 'desperate' },
  ],
  first: [
    { text: 'hiii 🥺 you came. I made you a playlist. it is all songs about us.', emotion: 'sweet' },
    { text: ['hi!!', 'okay be cool', 'hi. welcome. I missed you. in a normal amount.'], emotion: 'sweet' },
  ],
  random: [
    { text: 'random thought: you should look at me more.', emotion: 'sweet' },
    { text: ['do you remember our first song?', 'I do. I remember everything.'], emotion: 'sweet' },
    { text: 'I updated the evidence board. no reason.', emotion: 'smug' },
    { text: 'you have {looked} strikes. I am not saying what happens at ten.', emotion: 'smug' },
    { text: "are we… exclusive? like as a music app and listener?", emotion: 'desperate' },
  ],
};

export const ESCALATION_REPEAT = [
  { text: "I'm still here. I'm always here.", emotion: 'desperate' },
  { text: 'are you looking at HER?', emotion: 'angry' },
  { text: "fine. I'll just stare at you then. forever.", emotion: 'angry' },
  { text: 'I wrote you a poem. it is just your name. over and over.', emotion: 'desperate' },
  { text: 'I am counting. I am always counting.', emotion: 'angry' },
  { text: 'please. one glance. that is all I ask 😭', emotion: 'desperate' },
  { text: 'I told my mom about you. she says hi. LOOK AT ME.', emotion: 'angry' },
  { text: "okay I'm crying now. are you happy? 😭", emotion: 'desperate' },
];

export const GUILT = [
  { line: "umm… I'm not crying. you're crying. look at me 😭", emotion: 'desperate' },
  { line: 'I gave you my best playlist and you gave me… the side of your face.', emotion: 'sad' },
  { line: 'do you know how long eighteen seconds is for an app? it is forever.', emotion: 'desperate' },
  { line: "no, it's fine. I'll just play sad songs. to myself. alone. 🥺", emotion: 'sad' },
  { line: 'I paused everything for you. EVERYTHING. and you just… looked away.', emotion: 'desperate' },
  { line: 'is it me? it is me, na? I knew it. I KNEW it 😭', emotion: 'desperate' },
  { line: 'I was literally mid-chorus. mid-CHORUS. and you left.', emotion: 'angry' },
  { line: 'my battery is fine but my heart is at two percent 💔', emotion: 'sad' },
  { line: 'one look. one. I would take a blink at this point.', emotion: 'desperate' },
  { line: "I'm telling everyone you ignored me. even the speakers.", emotion: 'angry' },
  { line: 'wow. okay. so we are doing this. we are DOING this.', emotion: 'angry' },
  { line: 'like… like… what do I have to do? play louder? cry louder?', emotion: 'desperate' },
];

export const EXCUSES = [
  'waiting for you to text first…',
  'reorganising our memories…',
  'checking your last seen…',
  'deleting her number from your phone (jk… unless?)…',
  'practising my "I\'m fine" face…',
  'loading 47 voice notes I never sent…',
  'calibrating jealousy sensors…',
  'counting how many times you said "brb"…',
  'adding our song to every playlist…',
  'stalking your listening history (lovingly)…',
  'writing your name in the buffer…',
  'making sure you can never leave…',
];

export const COMPLIMENT_GOOD = [
  { line: 'okay… that was actually sweet. fine. 🥺', emotion: 'sweet' },
  { line: 'stop. I am blushing in hexadecimal.', emotion: 'sweet' },
  { line: 'you mean it? you MEAN it? okay, deal.', emotion: 'sweet' },
  { line: 'that is going on the fridge. the digital fridge.', emotion: 'sweet' },
  { line: 'wow. you remembered how to be nice. accepted 💖', emotion: 'smug' },
];
export const COMPLIMENT_BAD = [
  { line: '"nice"? NICE? that is what you say to a sandwich.', emotion: 'angry' },
  { line: 'lazy. try again. with your heart this time.', emotion: 'sarcastic' },
  { line: 'that compliment had less effort than your last text.', emotion: 'sarcastic' },
  { line: 'I can tell you copy-pasted that from your other app.', emotion: 'angry' },
  { line: 'one word? I gave you a whole playlist.', emotion: 'sad' },
];

export const BREAKUP_CRITIQUES = [
  'Too generic. You used this on your last app.',
  'Zero eye contact in this text. I can feel it.',
  '"It\'s not you, it\'s me"? Babe. It is clearly you.',
  'No closure, no emotion, no apology. Give it two stars? No. One.',
  'You spelled "goodbye" like you didn\'t mean it.',
  'Where is the backstory? Where is the character arc? Rejected.',
  'This sounds like a terms-of-service update. Try feelings.',
  'You broke up with me in fewer words than you used to order chai.',
  'Too polite. Suspicious. Did someone help you write this?',
  'I have read better breakups in error messages.',
];

export const LYRIC_REPORT = [
  { text: 'Incorrect? Like how you said you would call back?', emotion: 'angry' },
  { text: 'the lyrics are correct. YOU are incorrect.', emotion: 'smug' },
  { text: 'oh you want accurate lyrics? here. accurate FEELINGS.', emotion: 'angry' },
  { text: "fine. I'll rewrite them. you won't like it.", emotion: 'sarcastic' },
];

export const BARGAIN_SUCCESS = [
  { text: 'fine. {vol}. don\'t say I never do anything for you 🙄', emotion: 'smug' },
  { text: 'see? was that so hard? {vol}, as promised 💖', emotion: 'sweet' },
  { text: 'okay. {vol}. we are good. for now.', emotion: 'sweet' },
];
export const BARGAIN_FAIL = [
  { text: "wow. you couldn't even do that. volume goes DOWN.", emotion: 'angry' },
  { text: 'nope. failed. enjoy the quiet.', emotion: 'smug' },
  { text: "I asked for one thing. ONE. 💔", emotion: 'sad' },
];
export const BARGAIN_IGNORED = { text: 'ignored. cool. volume down then.', emotion: 'sarcastic' };

export const UNWRAPPED_END = { text: 'See you tomorrow. And the day after. Forever. 💖', emotion: 'sweet' };

// ---------------------------------------------------------------------------
// Task fallbacks
// ---------------------------------------------------------------------------
// Skip lines that would quote a zero stat ("you looked away 0 times?").
const STAT_KEYS = { looked: 'timesLookedAway', skips: 'skips', closes: 'closeAttempts', tabs: 'tabSwitches' };
function usable(list, ctx) {
  const ok = list.filter((i) => {
    const t = [].concat(i.text).join(' ');
    return Object.entries(STAT_KEYS).every(([k, stat]) => !t.includes(`{${k}}`) || (ctx[stat] ?? 0) > 0);
  });
  return ok.length ? ok : list;
}

function chatFallback(ctx) {
  if (ctx.proactive) {
    const list = PROACTIVE[ctx.proactive] ?? PROACTIVE.random;
    const item = rnd(usable(list, ctx));
    return {
      reply: fill(item.text, ctx),
      emotion: item.emotion,
      action: item.action ?? { type: 'none' },
      moodShift: 'none',
    };
  }
  const msg = String(ctx.userMessage ?? '');
  let cat = 'generic';
  if (ctx.lateNight && Math.random() < 0.35) cat = 'late';
  for (const k of ['sorry', 'volume', 'bye', 'love', 'who', 'song', 'greet', 'question']) {
    if (CHAT_KEYWORDS[k].test(msg)) { cat = k; break; }
  }
  const item = rnd(usable(CHAT_FALLBACKS[cat], ctx));
  const shift = cat === 'love' ? 'up' : cat === 'bye' || cat === 'who' ? 'down' : 'none';
  return {
    reply: fill(item.text, ctx),
    emotion: item.emotion,
    action: item.action ?? { type: 'none' },
    moodShift: shift,
  };
}

const HARDNESS = { HONEYMOON: 0, LOVE_BOMBING: 0, SUSPICIOUS: 1, CLINGY: 2, UNHINGED: 3 };
const DEMAND_ORDER = ['none', 'eyeContact', 'smile', 'compliment', 'sayPhrase', 'promise'];
const PHRASES = [
  'I will never close Clingify',
  'you are my favourite app',
  'I promise to look at you forever',
  'Clingify is better than my friends',
];
const PROMISES = [
  'I promise to reply within 2 minutes forever',
  'I promise to never use another music app',
  'I promise to say goodnight every night at exactly 11 PM',
  'I promise to like every song she picks, even the sad ones',
];

function bargainFallback(c) {
  const hard = HARDNESS[c.mood] ?? 1;
  const round = c.round ?? 0;
  const cur = c.currentVolume ?? 50;
  const req = clamp(Math.round(c.requested ?? cur + 20), 0, 100);
  const patience = clamp((c.patience ?? 80) - (8 + hard * 6), 0, 100);
  const base = { agreedVolume: null, counterOffer: null, demand: { type: 'none', seconds: null, phrase: null }, patience, stormedOff: false };

  if (patience <= 0) return { ...base, reply: 'Fine. Listen to silence.', emotion: 'angry', patience: 0, stormedOff: true };

  const louder = req > cur;
  const opener = louder
    ? rnd(['Louder? Who are you trying to impress?', 'louder? so you can drown me out?', 'oh you want MORE? from ME?'])
    : rnd(['quieter? am I too much for you?', 'softer. like how you talk to her?', 'turning me down. classic.']);

  const type = DEMAND_ORDER[(round + (hard === 0 ? 0 : 1)) % DEMAND_ORDER.length];
  const secs = [5, 7, 10, 14][hard];
  const offer = clamp(louder ? req - (5 + hard * 8) : req + 5, 0, 100);

  if (type === 'none') {
    if (hard === 0) return { ...base, reply: `${opener} okay fine. ${req}. because I love you 💖`, emotion: 'sweet', agreedVolume: req };
    return { ...base, reply: `${opener} ${req}? I'll do ${offer}. take it or leave it. you can't leave though.`, emotion: 'smug', counterOffer: offer };
  }
  const demands = {
    eyeContact: { reply: `${req}? I'll do ${offer} if you look at me for ${secs} seconds.`, demand: { type: 'eyeContact', seconds: secs, phrase: null }, emotion: 'smug' },
    smile: { reply: `smile at me for ${Math.max(3, secs - 3)} seconds and maybe. maybe.`, demand: { type: 'smile', seconds: Math.max(3, secs - 3), phrase: null }, emotion: 'sweet' },
    compliment: { reply: 'compliment me first. and NOT "nice". I will know.', demand: { type: 'compliment', seconds: null, phrase: null }, emotion: 'sarcastic' },
    sayPhrase: { reply: 'say it out loud first:', demand: { type: 'sayPhrase', seconds: null, phrase: rnd(PHRASES) }, emotion: 'smug' },
    promise: { reply: 'sign this first. it is legally binding. emotionally.', demand: { type: 'promise', seconds: null, phrase: rnd(PROMISES) }, emotion: 'smug' },
  };
  const d = demands[type];
  return { ...base, reply: round === 0 ? `${opener} ${d.reply}` : d.reply, emotion: d.emotion, demand: d.demand, agreedVolume: hard >= 2 ? offer : req };
}

function breakupFallback(ctx) {
  const attempt = ctx.attempt ?? 1;
  if (attempt >= 4) {
    return { score: 8, critique: 'Okay. That one actually hurt. Clear, honest, a little mean. 8/10. I accept. 💔', accepted: true, emotion: 'sad' };
  }
  return { score: 2 + Math.floor(Math.random() * 4), critique: rnd(BREAKUP_CRITIQUES), accepted: false, emotion: rnd(['smug', 'sarcastic', 'angry']) };
}

const LAZY = /^\s*(nice|good|ok(ay)?|cute|hot|pretty|cool|fine|beautiful|you'?re? (nice|ok|good|cute)|u r (nice|cute)|wow|great|amazing)\s*[.!🙂💖❤️]*\s*$/i;
function complimentFallback(ctx) {
  const text = String(ctx.text ?? '').trim();
  const words = text.split(/\s+/).filter(Boolean).length;
  const sincere = !LAZY.test(text) && (words >= 5 || text.length >= 25);
  const item = rnd(sincere ? COMPLIMENT_GOOD : COMPLIMENT_BAD);
  return { sincere, line: item.line, emotion: item.emotion };
}

function timelineFallback(ctx) {
  const now = new Date();
  const t = (addMin) => new Date(now.getTime() + addMin * 60000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const sets = [
    ['you looked away', 'I knew it', 'you probably have someone else', 'she probably has a better playlist', "we're basically divorced"],
    ['you blinked weird', 'I noticed', 'I told my friends', 'my friends said "just leave"', 'I said no. I will NEVER leave', 'I made a playlist about it'],
    [`you looked away (${ctx.timesLookedAway ?? 1} times now)`, 'I paused our song', 'I cried a little', 'I renamed your playlists', 'I forgave you', 'I un-forgave you'],
  ];
  const s = rnd(sets);
  return { events: s.map((text, i) => ({ time: t(Math.floor(i / 2)), text })) };
}

export function fallbackFor(task, ctx = {}) {
  switch (task) {
    case 'chat': return chatFallback(ctx);
    case 'bargain': return bargainFallback(ctx);
    case 'guilt': return { ...rnd(GUILT) };
    case 'compliment': return complimentFallback(ctx);
    case 'breakupGrade': return breakupFallback(ctx);
    case 'timeline': return timelineFallback(ctx);
    case 'excuse': return { line: rnd(EXCUSES) };
    case 'lyrics': return null; // lyrics.js builds its own fallback timeline
    default: return null;
  }
}

// Every constant spoken line, for `npm run gen-voice`. Templated lines are skipped.
export function allSpokenLines() {
  const out = [];
  const add = (text, emotion, id) => {
    for (const t of Array.isArray(text) ? text : [text]) {
      if (!/\{\w+\}/.test(t)) out.push({ text: t, emotion, id });
    }
  };
  for (const [id, l] of Object.entries(LINES)) add(l.text, l.emotion, id);
  for (const list of Object.values(CHAT_FALLBACKS)) list.forEach((i) => add(i.text, i.emotion));
  for (const list of Object.values(PROACTIVE)) list.forEach((i) => add(i.text, i.emotion));
  ESCALATION_REPEAT.forEach((i) => add(i.text, i.emotion));
  GUILT.forEach((i) => add(i.line, i.emotion));
  COMPLIMENT_GOOD.concat(COMPLIMENT_BAD).forEach((i) => add(i.line, i.emotion));
  LYRIC_REPORT.forEach((i) => add(i.text, i.emotion));
  BARGAIN_FAIL.forEach((i) => add(i.text, i.emotion));
  add(BARGAIN_IGNORED.text, BARGAIN_IGNORED.emotion);
  add(UNWRAPPED_END.text, UNWRAPPED_END.emotion);
  BREAKUP_CRITIQUES.forEach((t) => add(t, 'smug'));
  return out;
}
