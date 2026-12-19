# MEGA PIXELS — World 1-1: Palletoori Racha

A Telugu side-scrolling retro platformer with **exactly one level** (World 1-1). Phaser 3 + TypeScript + Vite,
Arcade Physics, LocalStorage for saves. No backend, no accounts, no API keys. Builds to a static site.

World 1-2 / 1-3 and bosses are intentionally **not** included.

## Quick start

```bash
npm ci
npm run dev          # http://localhost:5173
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Vite dev server (debug hook enabled) |
| `npm run build` | `tsc --noEmit` then production build into `dist/` |
| `npm run preview` | Serves `dist/` on `127.0.0.1:4173` (used by Playwright) |
| `npm run lint` | ESLint (flat config) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Playwright end-to-end tests (desktop + mobile landscape + mobile portrait); builds and serves first |
| `npm run screenshots` | Re-captures `docs/screenshots/{desktop,mobile-landscape,mobile-portrait}/` |
| `npm run assets` | Re-runs the reproducible asset pipeline (`scripts/prepare_assets.py`, needs Python 3 + Pillow/NumPy) |
| `npm run audio:copy` | Copies the supplied MP3s from `assets-original/` into `public/assets/audio/` |

Playwright uses the system Chrome (`/usr/bin/google-chrome`, override with `PW_CHROME_PATH`) so no browser download
is needed.

## Controls

| Action | Keyboard | Touch (gestures) |
| --- | --- | --- |
| Move | ← → / A D | Touch and drag left / right; keep the finger down to keep running; reverse to turn; lift to stop |
| Jump (hold = higher) | Space / ↑ / W | Quick tap anywhere, or swipe up (up-left / up-right also run); keep the finger down for a higher jump; a second finger can tap to jump while the first keeps running |
| Double jump | press jump again in the air | Another tap or separate swipe up while airborne (second finger, or the same finger after a small downward re-arm); a third is ignored until you land |
| Enter secret tunnel | ↓ / S | Swipe down while standing at the entrance ("Swipe down" prompt) |
| Pause | P / Esc | pause icon |
| Mute | M | speaker icon |
| Restart run | R | pause menu → Restart |
| Fullscreen | F | — |

### Mobile gesture controls

There are **no on-screen buttons** by default: the whole screen is the gameplay surface (only the HUD pause / sound
icons in the top-right corner are excluded from gestures).  The code lives in `src/game/input/`:

- `gestureEngine.ts` — pure, deterministic gesture recogniser (CSS-pixel thresholds, `DEFAULT_GESTURE_CONFIG`).
- `MobileGestureController.ts` — Pointer Events wiring (pointer capture, per-pointer tracking, resets on pause /
  blur / tab hide / orientation change / restart / tunnel transition / life lost / page close).  Only `touch` and
  `pen` pointers drive gestures; a mouse never does.
- `InputController` merges the result with the keyboard into the same `MoveInput` the physics already used, so
  acceleration, coyote time, jump buffering and variable jump height are untouched.

Default thresholds (scaled by screen size, tune in `DEFAULT_GESTURE_CONFIG`): move 20 px, reversal dead zone 15 px,
jump swipe 28 px within 280 ms, down swipe 36 px, tap ≤ 200 ms and ≤ 10 px, jump hold 160 ms minimum (a tap holds
160–230 ms depending on how long it was pressed) and 350 ms maximum for a held swipe.

A first-visit hint (`ui/GestureTutorial.ts`) explains the three gestures, fades after the first gesture, and is
stored in `localStorage` (`megapixels.controls.v1`); it can be reopened from pause → GESTURE HELP.  Pause →
`TOUCH: GESTURES / CLASSIC BUTTONS` switches to the old on-screen buttons (kept only as an accessibility option;
they are not in the DOM unless selected).  `?touch=1` forces touch mode on, `?touch=0` off.

## Gameplay summary

- **Golden tickets** +100 (unique IDs, never respawn). **Chickens (Kodi)**: stomp +200, side contact = 1 heart and 1 s
  invulnerability. **Rolling coconuts**, **Dappu drum** (automatic bounce), **surprise boxes** (hit from below),
  **clay blocks** (2 hits, 1 hit in Mass Mode), **secret tunnel** → bonus room (state preserved).
- **Power-ups**: film reel +500, heart, **chai** (+20 % speed for 6 s), extra life, **Mass emblem** (8 s invulnerable),
  **mystery gift** (pool is beneficial-only: reel / chai / heart / tickets).
- **Mass meter**: ticket +2, chicken +10, reel +20, max 100.
  **Design choice (documented):** when the meter reaches 100, Mass Mode **activates automatically** (8 s,
  invulnerable, clay breaks in one hit) and the meter resets to 0. There is no activate button.
- **3 hearts / 3 lives**. Mid-level **INTERVAL** checkpoint at x = 3340. Game Over offers *Try Again* / *Exit*; restart
  restores the exact initial state. Reaching the cinema shows **BLOCKBUSTER!** with stats, best score/time, and
  persists completion. World 1-2 is never offered as playable.

## Rendering

Logical world 480×270 on a 960×540 canvas (camera zoom 2, sprites at 0.5 scale ⇒ 2 texels per logical pixel),
`pixelArt: true`, `roundPixels: true`, Scale FIT with integer scaling when the wasted area is under 20 %.
Resizing/rotating never resets the run.

## Audio

`AudioManager` is event-driven, with priority arbitration (low/mid/high), run tokens so stale async callbacks cannot
fire after a restart, master/music/sfx volume, mute, auto-pause on tab hide, and persisted preferences.

| Slot | File | Behaviour |
| --- | --- | --- |
| Running music | `running.mp3` (supplied `Running-[AudioTrimmer.com].mp3`, ~38 s) | The one looping gameplay soundtrack. Starts after the first user interaction; never two at once; pauses/resumes at the same position; never restarted on jump/turn (only a new run restarts it) |
| Running reaction | `running-alt.mp3` (supplied `Runnning-…`, three n's, ~1.1 s) | **Not a soundtrack.** An occasional comedic reaction while actively running, at a random 25–45 s interval. It only *ducks* the soundtrack (quick dip, ~0.6 s smooth recovery); the soundtrack is never paused or restarted. One reaction at a time; any defeat or reward clip outranks it |
| Defeat 1 / 2 | `out-1.mp3` (`Out 1-…`, 1.25 s) / `out-2.mp3` (`Out 2-…`, 3.11 s) | Alternate on each lost life with DEFEAT_01 / DEFEAT_02. Running music stops immediately, the clip plays exactly once (duplicate defeat events are ignored) and the defeat pose holds its last frame. Control returns when the clip ends (1.5–3.6 s), **or immediately on Space** (desktop, after 0.35 s) / **a deliberate tap** (touch, after 0.65 s), which also cancels the clip. The skip, the timer and restart all go through one guarded `endDefeat`, so a stale callback can never respawn twice or replay audio |
| Waaaaw reaction | `waaaaw.mp3` (**not supplied**) | Plays once with the REWARD_REACTION animation while music ducks temporarily; missing file → synthesised chime, no errors |

Browser rules: the `AudioContext` and every `<audio>` element are unlocked on the first click / tap / key press /
Start Game (each element is primed with a muted play-then-pause so iOS Safari allows later programmatic playback);
a rejected `play()` (autoplay policy) is retried on the next gesture instead of failing. Nothing starts before an
interaction. Mute is persisted.

The supplied files have `[AudioTrimmer.com]` in their names (and `Runnning` has a typo); `npm run audio:copy`
normalises them into the lowercase names above, so the source filenames never reach the code or the deployed URLs.

All gameplay SFX and the fallback music loop are generated at runtime with WebAudio (original, no samples).
Availability of each MP3 is probed (HEAD, then a 1-byte ranged GET for hosts that refuse HEAD; one retry; an HTML
routing fallback counts as "missing"). **The recordings always win:** while the probe is pending the game waits instead
of starting the synth, transient media errors reload the file twice, and only a confirmed 404 / HTML response, a decode
error or repeated play failures switch to the synthesised version (no console errors). Saved preferences are sanitised
on load (volumes below 0.5 master / 0.5 music / 0.4 sfx are restored; an explicit mute is kept and shown by the red
slash on the speaker icon). Set `VITE_USE_SUPPLIED_AUDIO=false` to force synthesised audio.

Diagnostics: `?debug=1` then `__MEGAPIXELS__.audio.diagnostics()` returns the source (`mp3` / `synth` / `pending`),
resolved URL, load and playback status, position, duration, loop, effective volume, mute state, `AudioContext` state,
whether the synth fallback is active, the last `play()` rejection and the last decode/network error.

### Audio tooling
- `npm run audio:copy` — installs the four recordings from `assets-original/` (or `--from <dir>`). It matches exact
  normalised names (hash prefixes ignored), **validates each file is a real MP3 of the approved length** (38.112 s,
  1.097 s, 1.254 s, 3.109 s ±0.15 s) and refuses wrong, older/longer or conflicting duplicates instead of picking one.
- `npm run audio:verify` — checks `public/assets/audio`; `node scripts/verify-audio.mjs dist/assets/audio` checks a
  build; `node scripts/verify-audio.mjs https://<host>` checks a live deployment (HTTP 200/206, `audio/*`, not HTML,
  valid MP3 frames, expected length). For a host behind Vercel Deployment Protection set
  `VERCEL_AUTOMATION_BYPASS_SECRET` (sent as `x-vercel-protection-bypass`).

**Never imitate or synthesise a real person's voice.** To add the Waaaaw slot, drop a recording you are licensed to
distribute at `public/assets/audio/waaaaw.mp3`; no code change is needed.

## ⚠️ Distribution permissions — review before publishing

1. **Audio.** The four supplied MP3s appear to be a commercial film song and film-meme clips. They are **git-ignored by
   default** (`public/assets/audio/*.mp3`, `assets-original/*.mp3` in `.gitignore`). A deployment built from a fresh
   clone therefore ships with the synthesised audio (verified: a build of a fresh checkout contains no MP3s, the
   probe finds nothing, and the game plays the WebAudio soundtrack and defeat sounds with no errors).
   Once the project owner has confirmed the distribution rights, commit **only the four production files** and keep
   `assets-original/` ignored so the bracketed originals and duplicates never reach git: add these lines under the
   existing `public/assets/audio/*.mp3` rule in `.gitignore` (or delete that rule), run `npm run audio:copy`, then
   `git add -f` is not needed:
   ```
   !public/assets/audio/running.mp3
   !public/assets/audio/running-alt.mp3
   !public/assets/audio/out-1.mp3
   !public/assets/audio/out-2.mp3
   ```
   Afterwards `git ls-files public/assets/audio` must list exactly those four files and `npm run build` must put the
   same four in `dist/assets/audio/`.
2. **Likeness.** The character art depicts a real, identifiable public figure. The PNGs are **not** gated — the game
   cannot run without them — so confirm you have the right to publish that likeness before pushing to a public repo
   or deploying publicly.

This project makes no claim that either is cleared.

## Deploying (GitHub → Vercel, static)

`vercel.json` sets the Vite framework preset, `dist` output, and rewrites `/games/mega-pixels` to `index.html`.

- **Root hosting:** import the repo in Vercel; defaults work (`VITE_BASE=/`).
- **Sub-path hosting (e.g. `/games/mega-pixels/`):** set `VITE_BASE=/games/mega-pixels/` at build time.
- **"Back to Games" integration:** set `VITE_BACK_URL=<url>`; the **title screen** gains a "BACK TO GAMES" item.
  With it unset, no such item appears.

See `.env.example`. No secrets or API keys are used anywhere.

## Project layout

```
assets-original/        unchanged supplied files + CHECKSUMS.sha256
scripts/                asset pipeline (Python) + audio copy script
public/assets/processed atlases, backgrounds, manifest.json (pipeline output, committed)
src/game/
  config/ physics/ systems/ levels/ audio/ animations/ player/ entities/ scenes/ ui/ layout/ storage/ utils/
tests/unit/             Vitest (pure logic: movement, level, state, audio arbitration, storage, layout, assets)
tests/e2e/              Playwright against the real built game in real Chrome
docs/                   screenshots/ and asset-previews/
```

Levels are authored as data (`src/game/levels/world1-1.ts`) behind a registry (`levels/registry.ts`); the
`levelValidator` checks every gap, rise and spacing against the actual jump physics.

## Debug helpers

`window.__MEGAPIXELS__` (`{ game, audio, gestures, tutorial, hub, touch }`) exists in dev or with `?debug=1`.
`?scene=game` boots straight into the level, `?scene=preview` shows the sprite sheet on baselines,
`?bodies=1` draws physics bodies, `?touch=1` forces touch mode (gestures by default).

## Verification status

These are the results of commands actually executed on the final tree (all from a clean run, after the last code change):

- `npm run lint` (0 errors, 0 warnings), `npm run typecheck`, `npm run build` — succeed; `dist/assets/audio/` holds the four
  MP3s in a local build.
- `npm test` — 8 files, **102 tests passed** (movement/double-jump rules, level-integrity guard, gestures, audio arbitration).
- `npm run test:e2e` — **126 passed, 0 failed** (desktop 64; mobile landscape 31; mobile portrait 31), including the new
  double-jump regression/level-integrity specs, audio/defeat-skip specs and the mobile multitouch specs.
- `npm run screenshots` — 3 passed (desktop, mobile landscape, mobile portrait).
- Fresh-checkout build (only git-tracked files, so **no MP3s**): `dist` contains 0 MP3s; a smoke run played the synthesised
  soundtrack, a defeat and a respawn with no page errors and no failed requests.
- A clean run needed test fixes: three tests had fixed waits that predate the defeat pose lasting as long as its clip,
  and four swipe tests raced the slow CDP touch events; all were rewritten to wait on game state.
- Audio is verified through element state and HTTP responses only. **Audible playback has not been verified.**
- `npm audit --omit=dev` — 0 vulnerabilities (re-checked on this tree).

## Manual verification still required (not possible in headless CI)

- **Audible playback** of `running.mp3`, the 1.1 s reaction, `out-1.mp3`/`out-2.mp3`: all automated checks read element
  state (`paused`, `currentTime`, ducking flag, which clips are playing), never actual sound.
- **iOS Safari (iPhone) and Android Chrome on real devices:** first-tap audio unlock, `AudioContext` resume after
  locking/unlocking the phone and after a call or Siri interruption, silent-switch behaviour, background-tab pause.
- **Gesture feel on glass:** swipe/tap thresholds (`DEFAULT_GESTURE_CONFIG`), the 0.65 s tap-to-continue protection
  after a defeat, double-jump timing with real thumbs, notch/safe-area layout, pull-to-refresh and edge-swipe back
  gestures inside the playfield, landscape/portrait rotation mid-run.
- **Real-device checklist** (iPhone Safari, Android Chrome, desktop Chrome/Firefox, with the sound switch on): tap Start →
  `running.mp3` is audible within ~1 s and keeps looping with no restart on run / turn / jump / double jump / landing /
  tickets / standing still; volume is comfortable (~60–70%); wait 25–45 s of running for the short reaction (music dips
  and recovers, never restarts); die repeatedly → music stops at once, out-1 / out-2 alternate and play once; Space / tap
  skips; lock and unlock the phone, take a call, switch tabs and return → music resumes; mute icon (red slash) silences
  everything and persists across reload; `__MEGAPIXELS__.audio.diagnostics().source` is `mp3`, not `synth`.
- **The deployed site** once the four MP3s are cleared and committed: run `node scripts/verify-audio.mjs https://<host>`, then open the Vercel URL, hit `/assets/audio/running.mp3`
  etc. directly (each must return `audio/mpeg`, not the SPA's HTML), then play through a defeat and a reaction.

## Double jump

`PHYSICS.maxJumps = 2`, `doubleJumpVelocity = -265` (first jump unchanged at -340, so every existing gap/validator
check still holds). The air jump is weaker: measured best-case double-jump height is ~89 px (one jump ≈ 57 px). It was
-300 (≈99 px) until a level-integrity test showed that could reach the Dappu-only reward platform (96 px up) without the
drum; at -265 that platform needs the drum again, while wooden steps up to 84 px are still reachable. The 320 px final
gap still cannot be cleared without the pE steps, and the level walls hold (all tested).

**The 128 px moving-platform gap (x 4352–4480).** A single running jump never reaches the far ground (it lands on the
mover or falls). A double jump *can* clear it without the mover, but only with a launch within ~6 px of the edge and a
second press roughly 260–380 ms into the jump (measured: landings 4482–4503 vs far ground at 4480; an early or late
launch falls). Nothing in that gap gates progression — no box, clay, pickup, checkpoint, tunnel or goal, only three
optional tickets — and a miss costs a life, so it is kept as an optional skilled route. Physics and layout were left
unchanged (`tests/unit/level.test.ts`, `tests/e2e/doublejump-regression.spec.ts`). Walking off a ledge or a drum/stomp bounce counts as the
first jump (one air jump remains); landing on ground, floating or moving platforms resets the counter; holding the key
never chains jumps. The second jump spawns a small dust puff (`fx_dust` from the existing atlas) and reuses the
existing jump frames. Level data was not changed.

## Known limitations

- Audio is verified through the engine's own state (`AudioManager.debug()`), not by listening; headless Chrome cannot
  confirm what is audible. Please play it once with sound on.
- No real-device testing (iOS Safari / physical Android); mobile was exercised in Chrome device emulation with real
  (CDP) multitouch.  The gesture thresholds in `DEFAULT_GESTURE_CONFIG` are starting values and should be tuned on
  physical phones.
- Portrait phones show the 16:9 game across the full width with the rest of the screen black (that area is still a
  valid gesture surface); the playfield is small there by design.
- A tap holds the jump for 160–230 ms (a snappy tap is a ~75 % height hop, not a minimal one) so every 64 px gap stays
  crossable with a tap; full height needs a swipe-up held with the finger down.
- A downward swipe must cover ≥36 px within 280 ms (`swipeWindowMs`); a slow drag is deliberately not a swipe. This is a
  starting value to tune on real phones. (An earlier flaky tunnel-exit test was a test-pacing artefact, not an input bug:
  its seven slow CDP events took ~560 ms; it now sends one fast swipe and is checked 5 times in a row.)
- Swipe-down tunnel entry is not buffered: the swipe must happen while standing in the entrance range.
- The Phaser chunk is ~1.48 MB (340 KB gzip); it loads once and is cacheable.
- The title-screen HEAD probe for the missing `waaaaw.mp3` produces one expected 404 in the browser network log.
