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

| Action | Keyboard | Touch |
| --- | --- | --- |
| Move | ← → / A D | ◀ ▶ buttons |
| Jump (hold = higher) | Space / ↑ / W | JUMP |
| Enter secret tunnel | ↓ / S | ENTER (appears only at a tunnel) |
| Pause | P / Esc | pause icon |
| Mute | M | speaker icon |
| Restart run | R | pause menu → Restart |
| Fullscreen | F | — |

Touch controls are DOM buttons with per-pointer multitouch, and are released on blur, tab hide, pointer cancel and
lost capture so they cannot get stuck. They show automatically on touch devices; `?touch=1` forces them on.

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
| Main soundtrack | `running.mp3` | Starts only after the first user interaction; never restarted on jump/turn |
| Alternate clip | `running-alt.mp3` (from the supplied `Runnning.mp3`) | Every 25–40 s of *active* running: ducks the main track, switches to the song-running animation, then main resumes |
| Defeat 1 / 2 | `out-1.mp3` / `out-2.mp3` | Alternate on each lost life with DEFEAT_01 / DEFEAT_02; player is not forced to wait for the clip |
| Waaaaw reaction | `waaaaw.mp3` (**not supplied**) | Falls back to an original synthesised chime + the REWARD_REACTION animation |

All gameplay SFX and the fallback music loop are generated at runtime with WebAudio (original, no samples).
Availability of each MP3 is probed (HEAD request); anything missing degrades to the synthesised version with no
console errors. Set `VITE_USE_SUPPLIED_AUDIO=false` to force synthesised audio.

**Never imitate or synthesise a real person's voice.** To add the Waaaaw slot, drop a recording you are licensed to
distribute at `public/assets/audio/waaaaw.mp3`; no code change is needed.

## ⚠️ Distribution permissions — review before publishing

1. **Audio.** The four supplied MP3s appear to be a commercial film song and film-meme clips. They are **git-ignored by
   default** (`public/assets/audio/*.mp3`, `assets-original/*.mp3` in `.gitignore`). A deployment built from a fresh
   clone therefore ships with the synthesised audio. Once you have confirmed you may distribute the recordings,
   remove those two ignore lines, run `npm run audio:copy`, and commit the files.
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

`window.__MEGAPIXELS__` (`{ game, audio, touch }`) exists in dev or with `?debug=1`.
`?scene=game` boots straight into the level, `?scene=preview` shows the sprite sheet on baselines,
`?bodies=1` draws physics bodies, `?touch=1` forces touch controls.

## Verification status

These are the results of commands actually executed on the final tree:

- `npm ci`, `npm run lint` (0 errors, 0 warnings), `npm run typecheck`, `npm run build` — succeed.
- `npm test` — 7 files, **52 tests passed**.
- Playwright — **47 tests passed** (20 flow/audio/robustness + 11 gameplay/physics on desktop; 8 each on mobile
  landscape and mobile portrait).
- `npm audit --omit=dev` — 0 vulnerabilities. `npm audit` reports 6 in dev-only test tooling (vitest/esbuild dev
  server); they do not ship in the build.

## Known limitations

- Audio is verified through the engine's own state (`AudioManager.debug()`), not by listening; headless Chrome cannot
  confirm what is audible. Please play it once with sound on.
- No real-device testing (iOS Safari / physical Android); mobile was exercised in Chrome device emulation with
  synthetic multitouch.
- Portrait phones show the game in the top third with controls below; the playfield is small there by design (16:9).
- The Phaser chunk is ~1.48 MB (340 KB gzip); it loads once and is cacheable.
- The title-screen HEAD probe for the missing `waaaaw.mp3` produces one expected 404 in the browser network log.
