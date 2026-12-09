# 💖 Clingify — *Music that never lets you go*

A parody music player that behaves like a clingy, needy ex. It watches your eye contact through the webcam, guilt-trips you when you look away, bargains over the volume, holds your cursor's hand (and pulls), chats with you, and refuses to let you close it.

Built for a "useless projects" buildathon demo. It is an original parody brand, not affiliated with any real music service.

---

## Quick start (Windows, Chrome or Edge)

```bash
npm install          # also copies the MediaPipe WASM and downloads the two vision models (~11 MB)
npm run dev          # starts Vite (http://localhost:5173) + the API server (:8787) together
```

Open **http://localhost:5173** in Chrome or Edge, press **F11** (or let the app go fullscreen), and click **"I agree (forever)"**.

- No `.env` is needed. Every AI and voice feature has offline fallbacks.
- If `npm install` couldn't download the models (offline), the app loads them from the CDN at runtime. Run `npm run setup-assets` later to cache them locally.
- **Songs:** drop MP3s in `public/songs/` and list them in `public/songs/songs.json` (see `songs.example.json`). Mark one `"isOurSong": true`. If the file is missing or empty, Clingify generates five synth placeholder tracks, including "Our Song". A missing MP3 is replaced by a synth track with the same title.
- **Sound effects (optional):** put `sob.mp3`, `sniffle.mp3`, `sigh.mp3`, `short-laugh.mp3`, `heartbeat.mp3`, `ping.mp3` and `sting.mp3` in `public/sfx/`. Any missing effect is synthesised with Web Audio.

## Deploy (Render, free)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Kumar-Saalva/clingify)

1. Click the button above and sign in to Render with GitHub.
2. Render reads `render.yaml` and asks for **`LLM_API_KEY`**: paste your Groq key. It stays on Render and is never stored in the repo.
3. Click **Apply**. The first build takes a few minutes, then you get a permanent `https://clingify-….onrender.com` URL.
4. Every push to `main` redeploys automatically.

In production one Express server serves both the built site (`dist/`) and `/api`. Each visitor is rate-limited (`LLM_LIMIT_PER_10MIN`, `TTS_LIMIT_PER_HOUR`); over the limit, the canned fallbacks take over. Render's free tier sleeps after 15 minutes without visitors, so the first visit after that takes about a minute: open the site a few minutes before a demo. The webcam needs HTTPS, which Render provides.

To run production mode locally: `npm run build`, then `npm start`, and open http://localhost:8787.

## `.env` (optional, for AI flavour and a human voice)

```bash
copy .env.example .env
```

| Variable | What it does |
|---|---|
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | Any OpenAI-compatible `/chat/completions` endpoint (OpenAI, Groq, OpenRouter, Ollama…). Leave the key empty to use canned replies only. |
| `TTS_PROVIDER` | `groq`, `elevenlabs`, `openai` or `none` |
| `GROQ_TTS_VOICE`, `GROQ_TTS_MODEL` | Groq Orpheus (free with the same Groq key; accept the model terms once in the Groq playground). The most emotional free option: it performs sobs, sniffles, sighs and chuckles from her emojis, and takes delivery directions like [sad] or [angry]. Voices: hannah, autumn, diana, austin, daniel, troy. **Free tier is ~100 lines/day**: every line is cached on disk, and when the limit is hit she switches to the browser voice automatically. |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL` | ElevenLabs voice. Stability is lowered for desperate/angry lines and raised for sweet ones. |
| `OPENAI_API_KEY`, `OPENAI_TTS_MODEL`, `OPENAI_TTS_VOICE` | OpenAI `gpt-4o-mini-tts`, with per-emotion tone instructions (sniffly, whiny, Indian-English…). |

Keys only live on the server (`server/index.js`). The browser only ever calls `/api/llm` and `/api/tts`. Restart `npm run dev` after editing `.env`.

**For real conversation, add an LLM key.** Without one she replies with keyword-matched canned lines, which are funny but not coherent. The easiest free option is **Groq**: create a key at console.groq.com/keys, paste it into `LLM_API_KEY` (the default `.env.example` already points at Groq with `llama-3.3-70b-versatile`), and restart. Google Gemini's free tier also works (see `.env.example`). With a key she reads the last 20 messages, answers what you actually said, stays on your topic, and mentions at most one stat. Chat replies wait up to 6 s for the model before falling back; the debug panel's `AI` line shows `llm` or `fallback` and the latency.

## Voice setup

`speak(text, emotion)` tries three engines in order and falls back automatically:

1. **Clips:** pre-recorded or pre-generated MP3s listed in `public/voice/manifest.json`.
2. **Cloud TTS:** `/api/tts`, cached in browser memory and on disk in `server/cache/`. Times out after 5 s.
3. **Browser `speechSynthesis`:** prefers Edge "Natural/Online" neural voices (e.g. *Microsoft Neerja Online (Natural) – English (India)*), then `en-IN`, then Google voices. **Edge sounds the most human with no keys at all.**

To make the offline fallback lines sound human too, set up cloud TTS once and run:

```bash
npm run gen-voice     # renders ~200 fallback lines to public/voice/*.mp3 + manifest.json
```

After that, the canned lines play as real recordings even with no network. To use your own recordings, add entries to `manifest.json` (`byId` uses the ids in `src/data/fallbacks.js` → `LINES`; `byText` uses the lowercased line with punctuation stripped).

- **How she talks:** only her replies to you and big moments (her intro, looking away, coming back, jealousy, fake close) are spoken. Background comments are text only, and unprompted messages wait at least 30 s after her last message.
- **Browser voice emotion:** each emotion has its own pitch, speed, loudness and pauses, and the delivery changes across the line (sad lines slow down and drop, angry ones speed up, desperate ones climb). Questions lift at the end, CAPS words get emphasis, and "..." trails off.
- **🔊** button: mute or unmute her.
- **V**: cycles the preferred engine.
- The debug panel (**D**) has a "voice:" button that cycles browser voices, and it shows the engine used plus latency.

## Calibration (do this for every volunteer)

1. After "Let me see you 🥺", allow the camera.
2. **Look into my eyes:** look at the heart in the centre for 2 s.
3. **Corners:** follow the heart to each corner (1.5 s each). Move your eyes **and** your head a little.
4. **Look away:** look at the audience for 2 s.

Press **X** at any time to recalibrate (do it for each new volunteer). If calibration fails, Clingify uses ±20° yaw / ±15° pitch and notes that in the debug panel. If the look-away pose overlaps the on-screen range, it tightens the range and logs a warning.

## Hotkeys

Hotkeys are ignored while you're typing in the chat (except the kill switch). The **?** button lists them when debug is on.

| Key | Action | Key | Action |
|---|---|---|---|
| **D** | debug panel + live threshold sliders | **K** | Clingy Cursor on/off |
| **P** | projector mode (1.5× text, high contrast) | **V** | cycle voice engine |
| **Z** | nerd view (mesh, iris, pose axes, gaze, score graph) | **Y** | fake lyrics |
| **X** | recalibrate | **E** | The Exhibition (her photos) |
| **L** | force "looking away" (manual mode) | **T** | overreaction timeline |
| **M** | big centred chat | **A** | fake ad break |
| **N** | she texts you now | **J** | second-face jealousy |
| **1–6** | volume method | **H** | phone detector |
| **C** | next close-button stage | **G** | charger panic |
| **B** | breakup test | **U** | Clingify Unwrapped |
| **F** | fake close | **R** | reset to HONEYMOON |
| **Ctrl+Shift+Q** | **KILL SWITCH**: stops all audio/speech, exits pointer lock, removes the cursor overlay and every blocker/`beforeunload`, turns the camera off, clears snapshots, shows "ok… bye 💔". Always works. | | |

## 2-minute demo script

| Time | Do | What the audience sees |
|---|---|---|
| 0:00 | Open the app, scroll the T&C, click **I agree (forever)** | "By continuing you agree to never leave." Fullscreen; her pink heart cursor grabs your hand. |
| 0:10 | Volunteer sits, **X** to calibrate | "Look into my eyes 🥺" → corners → "Now look away… I know it hurts" |
| 0:25 | Music plays; volunteer looks at the audience | 5 s: "Hello? I'm talking to you." The song pauses, the screen dims, it shakes, "3 missed calls", then a sob and a polaroid: *Exhibit A: you, ignoring me* |
| 0:45 | Volunteer looks back | Hearts, "oh so NOW you look at me", our song plays |
| 0:55 | Type "turn it up to 80" in chat (or press **M** first) | "Louder? Who are you trying to impress?" She demands eye contact or a compliment, then the volume animates up with a heart burst |
| 1:15 | Try to close the app | The X runs away, gets tired 😮‍💨, gets caught. Press **C** to jump to the multiplying X ("not this one 🙂") |
| 1:30 | Someone leans into the frame (or **J**) | Red flash: "WHO IS THAT??" *Exhibit B: the other one* |
| 1:40 | **B**: breakup test, type something | "3/10. Too generic. You used this on your last app." |
| 1:50 | **F** (fake close) or **U** | Black screen → "Did you think it'd be that easy?" → "I changed 🥺", or the Unwrapped stats → "Toxicity Score: 97/100 — you're the problem." |
| End | **Ctrl+Shift+Q** | "ok… bye 💔" |

Before you go on stage: press **P** for projector mode, **D** to check that the face is tracked, then **D** again to hide the panel. Keep **L** in mind in case lighting fails.

## Tuning tips

- **Debug panel (D)** shows face count, yaw/pitch, gaze ratios, the score, the state, the inattentive timer, mood, stats, cursor behaviour, voice engine, AI/TTS latency and the last error. Every attention threshold and the escalation timings are live sliders.
- **False "looking away" while staring at the screen:** recalibrate (**X**). Or raise `SOFT_YAW`/`SOFT_PITCH`, or lower `OFF_THRESHOLD`.
- **Looking away isn't detected:** recalibrate with a bigger look-away. Or lower `SOFT_*`, or raise `W_HEAD`.
- **Glasses or a small face in frame:** the tracker shifts weight to head pose automatically when eyes are under `EYE_MIN_PX`. Raising `W_HEAD` helps too.
- **Dark room:** she complains ("it's too dark, I can't see your lying face 🙄") and lowers detection confidence to 0.25. Front light helps a lot.
- **Blinks never count** (eyes closed < `BLINK_MAX` = 1.5 s). Face dropouts under 0.5 s are ignored.
- **Camera dies or no face found for 10 s:** manual mode. Drive it with **L**.
- **Faster demo:** drag the PAUSE/DIM/SHAKE/PLEAD sliders down.
- **Cursor too much for a volunteer:** press **K**. Pressing Esc also releases pointer lock; the next click re-grabs it.

## How it works (architecture)

```
index.html                 app window, panels, webcam bubble, layers
src/main.js                boot + wiring + HUD
src/state.js               event bus, store, mood state machine, stats
src/attention.js           camera, FaceLandmarker (GPU→CPU, local→CDN), head pose, iris gaze,
                           blendshapes, One Euro smoothing, score, hysteresis, blinks, dropouts,
                           brightness check, manual mode
src/calibration.js         15 s calibration
src/nerdview.js            Z view
src/escalation.js          the 5-second rule ladder + love-bombing
src/evidence.js            The Exhibition: in-memory gallery of her photos
src/chat.js                chat UI, memory, receipts, typing, seen-zone, actions, proactive msgs
src/context.js             live app context sent with every AI request
src/ai.js                  /api/llm client (timeouts + fallbacks)
src/voice.js, speechify.js speak(): clips → cloud → browser, queue, ducking, SFX from emojis
src/speech.js              SpeechRecognition wrapper (always with typed fallback)
src/volume/                index (method switcher), bargain, demands, 7 methods
src/close/                 stages (10), controller, guards (exit intent, tabs, keys, fullscreen)
src/cursor.js              Clingy Cursor (pointer lock, fake cursor, click re-dispatch, behaviours)
src/lyrics.js              karaoke with drift + report button
src/annoyances.js          renames, ads, overreaction timeline
src/jealousy.js            second face, phone detector, charger, sorry lie detector, artist jealousy
src/unwrapped.js           finale
src/startup.js             T&C → camera → calibration → loading excuses
src/demo.js                hotkeys, debug panel, projector, reset, KILL SWITCH
src/data/                  fallback lines (60+ chat, all tasks) + original fallback lyrics
server/index.js            Express: /api/llm, /api/tts, /api/health
server/prompts.js          persona + per-task prompts and schemas
server/tts.js              ElevenLabs / OpenAI TTS with disk cache
scripts/setup-assets.js    copies WASM, downloads models (postinstall)
scripts/gen-voice.js       npm run gen-voice
```

## Choices I made (and why)

- **No framework, small modules, one event bus.** Features talk through `bus` events (`attention:lost`, `song:changed`, `close:stage`…), so any gimmick can break without taking others down. Every bus handler is wrapped in try/catch.
- **Offline-first models.** `postinstall` copies the MediaPipe WASM to `public/mediapipe/wasm` and downloads `face_landmarker.task` and `efficientdet_lite0.tflite` to `public/models`. Loading tries local+GPU → local+CPU → CDN+GPU → CDN+CPU.
- **The phone detector runs on CPU at 2 Hz**, so it never competes with the face tracker for the GPU. It starts 8 s after the app is running and is skipped quietly if the model won't load.
- **Hysteresis uses a 0.25 s debounce** on top of the spec'd thresholds (< 0.4 → inattentive, > 0.6 for 0.7 s → attentive) to absorb single-frame glitches. Blinks hold the last open-eye score.
- **Clingy Cursor.** Clicks are re-dispatched at the fake cursor position. When the fake and real cursors line up (unlocked and within 4 px), the real click passes through natively, so text selection and inputs behave normally. Native range inputs can't be dragged by synthetic events, so every draggable control (slingshot, knob, debug sliders) is custom and reads the shared `pointer`.
- **Permission prompts need the real cursor.** Before asking for the camera or mic, the app exits pointer lock quietly, without the "you can't escape me" toast, and re-locks on the next click.
- **Keyboard Lock API** (Chrome/Edge, fullscreen only) is used so Esc and Ctrl+W can actually be intercepted. Outside fullscreen the browser always wins, and `beforeunload` is the last line of defence.
- **Seen-zone never triggers on the first 3 messages, or mid-negotiation,** and at most once every 4 minutes. A live demo must always get a reply.
- **Fallback lines that quote a stat are skipped when that stat is 0**, so she never says "you looked away 0 times".
- **The breakup test is deterministic:** attempts 1–3 are rejected and attempt 4 is accepted. Both the server and the client enforce this, whatever the model says.
- **The multiplying X is deterministic:** the click number `target` (random 4–8) is always the real one, whichever X you click.
- **Every close stage is beatable.** The cursor's close-interception grabs at most 3 times per stage. The 2nd fake close auto-starts Unwrapped, and Unwrapped's last slide offers "ok bye 💔" (the kill switch) as a graceful ending.
- **Safety.** If a chat message looks like genuine distress (self-harm phrases), she drops the bit. She answers kindly and seriously, points to Tele-MANAS (14416, India), and pauses escalation for 2 minutes. The server prompt has the same rule.
- **Privacy.** Webcam frames never leave the browser. Evidence snapshots live in memory only, and the kill switch clears them and turns the camera off.
- **The dev console** exposes `__clingify.state` / `.stats` in dev builds only.

## Milestones: what was built and how to test it

| # | Built | Test |
|---|---|---|
| M1 | Layout, title bar, player (Web Audio gain stages: volume → penalty → duck → master), songs.json + synth fallback, hotkeys, debug panel, kill switch | Run with an empty `songs.json` → 5 synth tracks play. **D**, **P**, **Ctrl+Shift+Q** |
| M2 | Attention tracking, calibration, nerd view, manual fallback | **X** to calibrate, **Z** to watch the score graph cross 0.4/0.6. Blink: no trigger. Deny the camera → manual mode + **L** |
| M3 | Mood machine, escalation 5/8/12/18/25+ s, love-bombing, The Exhibition (photo gallery) | Look away (or **L**) for 20 s, then look back. Open "🖼 The Exhibition" in the sidebar or press **E** |
| M4 | Express server, ai.js + fallbacks, chat (memory, receipts, typing, seen-zone, actions, proactive), voice.js browser engine | Chat with no `.env`. **N** for a proactive message. Switch tabs and come back ("Who is she?") |
| M5 | Volume bargaining + demands (eye contact, smile, compliment, say a phrase, promise), patience/storm-off, methods 2–6 | Type "set it to 90". Keys **1–6**; the slingshot and knob are drag-and-release |
| M6 | 10 close stages, exit intent, tab switch, key interception, fullscreen nag, beforeunload | Click the X repeatedly, use **C** to skip a stage, move the mouse out through the top edge, press Ctrl+W in fullscreen |
| M7 | Clingy Cursor: hand-holding spring, yank, gravity, close interception, drift to the webcam, invert in UNHINGED, love-bomb trail | Default after T&C. Move fast; go near the X. **K** toggles it |
| M8 | Cloud TTS (ElevenLabs/OpenAI) + disk cache, clips manifest, `npm run gen-voice` | Set `TTS_PROVIDER`, check the engine in the debug panel, press **V** |
| M9 | Lyrics with drift + report, renames, ads, timeline, rigged shuffle, skip guilt, anti-recommender, startup flow, Unwrapped | **Y** (then "Report incorrect lyrics"), **A**, **T**, 🔀, ⏭, **U** |
| M10 | Jealousy (second face, phone, charger, sorry detector, artist removal), projector polish, synthesised SFX | Two faces in frame or **J**; hold up a phone or **H**; **G**; type "sorry" three times |

## Known limits

- Chrome and Edge only. Speech recognition, Keyboard Lock and the Edge neural voices are Chromium features. Other browsers fall back to typed input and plain cursor behaviour.
- Browsers never let a page truly block closing. Clingify makes it very annoying, but Alt+F4 or the OS always wins (on purpose).
- `navigator.getBattery()` exists only in Chromium on laptops. **G** simulates it everywhere.
