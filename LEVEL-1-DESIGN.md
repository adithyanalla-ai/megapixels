# LEVEL 1-1 DESIGN — Palletoori Racha

Authoritative data: `src/game/levels/world1-1.ts`. This document describes what that file contains; the
`levelValidator` and the in-engine hop tests (`tests/e2e/gameplay.spec.ts`) enforce it.

## Dimensions

- Level width **6816 px** (multiple of the 32 px terrain cell). Ground surface at y = 209. Spawn x = 64.
- Checkpoint (INTERVAL) x = 3340. Goal (cinema) x = 6650; completion fires at x ≥ 6620.
- Secret tunnel entrance x = 3000 → bonus room (off-screen, x 7000–7480), exit tunnel at x = 7400.
- Totals: **115 golden tickets**, 9 chickens, 3 coconut spawners, 11 surprise boxes, 5 clay blocks, 1 Dappu drum,
  1 moving platform, 11 static platforms.

## Layers (back → front)

Parallax village background (scrolls at 25 %) → decor (palms, houses, signs) → terrain and platforms → items and
enemies → player → effects → HUD (separate UI scene).

## Physics envelope (measured by `reachSummary()`)

| Quantity | Value |
| --- | --- |
| Run speed | 140 px/s |
| Jump apex | 57.5 px |
| Air time | 0.63 s |
| Flat jump reach | 88.4 px (+14 with coyote time) |
| Coyote / jump buffer | 100 ms / 120 ms |
| Drum bounce | −470 px/s |
| Chai | ×1.2 run speed for 6 s |

Validator stats: largest ground gap that must be jumped **88.8 px**, "low-risk" gap **67.9 px**, largest rise
**48.9 px** (apex 57.5 px). Validator errors: **0**.

## Sections

| | Section | x range | Teaching goal |
| --- | --- | --- | --- |
| A | Introduction | 0 – 1152 | Move, jump, tickets, a first surprise box, signs, a first chicken (x 900). Flat, no pits. |
| B | Basic platforming | 1152 – 2200 | First 64 px gap (1152→1216), two stepping platforms (pB1/pB2), chickens at 1680 and 2020, second 64 px gap (1856→1920). |
| C | Interactive rewards | 2200 – 3552 | Box row (bC1–bC3, bC4, bC5), clay blocks, **Dappu drum** at 2690 bouncing to the long reward platform (pC1, extra-life pickup), secret tunnel at 3000, first coconut (trigger 3040), then the **INTERVAL** checkpoint gantry at 3340. |
| D | Intermediate platforming | 3552 – 5152 | 64 px gaps at 3552 and 4000, **moving platform** over the 128 px gap (4352→4480), second coconut (trigger 4072), a platform cluster pD2–pD4 (x 4840–5012, at varied heights) and a final 64 px gap (5088→5152). |
| E | Final approach | 5152 – 6816 | 320 px pit (5440→5760) crossed by three evenly spaced rising platforms pE1–pE3 (film-reel pickup on the highest), third coconut (trigger 5900), end boxes, last chicken (6240), then the cinema. |

Ground segments: `0–1152, 1216–1856, 1920–3552, 3616–4000, 4064–4352, 4480–5088, 5152–5440, 5760–6816`.

## Design decisions driven by in-engine testing

- Originally two ground gaps were 96 px. Real-control hop tests showed mid-length jumps could overshoot the
  landing, so they were reduced to **64 px**.
- Section E first used four narrow platforms (29 px wide); they were too punishing. It is now **three 85 px platforms
  spaced 104 px apart, rising 28 px each** — every hop is comfortably inside the jump envelope.
- A ticket arc overlapped the Dappu sign and was moved; sign boards got posts so nothing floats.
- A manual "carry the player" routine for the moving platform double-counted Arcade's friction carry; it was removed
  and the platform now carries the player 1:1 (verified by test).

## Safety nets

- Falling into a pit costs a life and respawns at the checkpoint (x = 3340) if reached, else at spawn.
- Respawn grants 1.8 s invulnerability; stomp or damage grace is 1 s.
- Coconuts are cleared on respawn so the player never respawns into a hit.

## Activation distances (performance)

- **Chickens** patrol only while within 200 px of the viewport; outside that they are held still.
- **Coconuts** do not exist until the player crosses their trigger x; they are destroyed when they fall into a pit or
  fall 120 px behind the camera.
- **Terrain, one-way platforms and the drum** are static bodies (invisible zones), so they cost nothing per frame.
- **Tickets** share one frame animation and use a manual rectangle overlap test rather than a physics body each.

The level is small (9 chickens, 3 coconuts, 115 tickets), so frame cost is dominated by rendering, not logic. No
frame-rate measurement was taken on real hardware; the e2e runs used software GL in headless Chrome.
