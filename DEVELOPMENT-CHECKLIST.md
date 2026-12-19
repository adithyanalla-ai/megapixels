# DEVELOPMENT CHECKLIST — MEGA PIXELS World 1-1

`[x]` = implemented **and** covered by an executed test or inspected in a real screenshot.
`[~]` = implemented, verified only partially (reason given). `[ ]` = not done.

## Assets
- [x] Originals preserved unchanged with SHA-256 checksums (`assets-original/CHECKSUMS.sha256`)
- [x] Reproducible pipeline (`scripts/prepare_assets.py`) + `ASSET-MANIFEST.md` + `public/assets/processed/manifest.json`
- [x] Shared feet baseline, normalised scale, uniform player cells (`tests/unit/assets.test.ts`, sprite preview screenshot)
- [x] Seamless ground/soil tiling (cap/mid seam found in screenshot review and fixed); background repeat seam not separately inspected

## Engine
- [x] Phaser 3 + TS + Vite, Arcade Physics, pixel-perfect nearest-neighbour rendering, integer scaling
- [x] Movement feel: coyote 100 ms, buffer 120 ms, variable jump, faster descent (`movement.test.ts`, e2e jump test)
- [x] Player animation state machine incl. SONG_RUNNING, REWARD_REACTION, DEFEAT_01/02, CELEBRATION
- [~] Camera dead zone, look-ahead, end-of-level clamps, slow parallax (implemented and seen in screenshots; not asserted by a test)

## Level & objects
- [x] Level authored as data + validator (0 errors) + real-control hop test for every required gap/ledge
- [x] Tickets (unique, no respawn), surprise boxes, clay (2 hits / 1 in Mass Mode), chickens, coconuts, drum, moving platform
- [x] Secret tunnel + bonus room with state preserved (keyboard Down / S, touch swipe down)
- [x] Checkpoint, pit death, 3 hearts / 3 lives, Game Over, restart restores initial state, completion + persistence

## Power-ups
- [x] Reel +500, heart, chai (+20 % for 6 s, measured ratio 1.15–1.25), extra life, Mass emblem
- [x] Mass meter (+2/+10/+20) and auto-activation at 100 (documented design choice)
- [x] Mystery gift is beneficial-only
- [x] Pause freezes power-up timers

## Audio
- [x] Event-driven AudioManager; priority arbitration; run tokens; mute persisted; graceful missing files
- [x] Soundtrack starts only after first interaction and is not restarted on jump/turn (engine-state assertions)
- [x] Alternate clip ducks/pauses main, drives SONG_RUNNING, then main resumes
- [x] Defeat clips alternate and never block player control
- [x] Waaaaw slot: visual reaction + original chime; no voice imitation
- [~] Audible output not verified by listening (headless); engine state and fallbacks are tested
- [ ] Distribution permission for supplied audio and likeness — **owner must confirm** (see README)

## UI
- [x] Title screen (Start / Controls / Sound), HUD, pause, Game Over, completion ("BLOCKBUSTER!"), controls panel
- [x] "Back to Games" appears only when `VITE_BACK_URL` is set
- [x] World 1-2 never shown as playable (asserted in completion test)
- [x] Menu operable by tap on both phone orientations

## Mobile / robustness
- [x] Mobile gesture controls (swipe move, tap / swipe-up jump, swipe-down tunnel, second-finger jump); no stuck inputs after blur / hide / pointer-cancel / orientation change; optional Classic Touch Controls
- [x] Portrait and landscape layouts; resize/rotate keeps the run
- [x] Auto-pause when the tab is hidden
- [~] Emulated in Chrome only; no physical-device testing

## Performance
- [~] Chicken activation distance, coconut spawn/cull, static-body terrain (see LEVEL-1-DESIGN.md); 60 FPS not measured on real hardware

## Quality gates (executed on the final tree)
- [x] `npm ci` · `npm run lint` · `npm run typecheck` · `npm run build`
- [x] `npm test` — 52 passed
- [x] Playwright — 47 passed (desktop, mobile landscape, mobile portrait)
- [x] Desktop and mobile screenshots captured to `docs/screenshots/` and inspected
- [x] `npm audit --omit=dev` — 0 vulnerabilities

## Out of scope (deliberately not built)
World 1-2 and later levels, bosses, backend, accounts, leaderboards.
