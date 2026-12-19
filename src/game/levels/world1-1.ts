import { GROUND_SURFACE_OFFSET, GROUND_Y } from '../config/constants';
import type { LevelData, TicketData } from './types';

/** Walkable surface of the ground. */
export const S = GROUND_Y + GROUND_SURFACE_OFFSET;
/** Centre-y of a box/clay block whose underside is 62 px above the ground (28 px block). */
const BLOCK_Y = S - 62 - 14;

/** Ticket helpers (centres). */
const row = (p: string, x0: number, y: number, n: number, dx = 24): TicketData[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${p}${i + 1}`, x: x0 + i * dx, y }));

const arc = (p: string, x0: number, x1: number, yBase: number, peak: number, n: number): TicketData[] =>
  Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.5 : i / (n - 1);
    return { id: `${p}${i + 1}`, x: Math.round(x0 + (x1 - x0) * t), y: Math.round(yBase - peak * 4 * t * (1 - t)) };
  });

/**
 * WORLD 1-1 — PALLETOORI RACHA (authored data, not procedural).
 * Length 6816 px. Sections: A intro, B basic platforming, C interactive rewards, D intermediate, E final approach.
 */
export const world11: LevelData = {
  id: '1-1',
  name: 'PALLETOORI RACHA',
  subtitle: 'WORLD 1-1',
  width: 6816,
  groundY: GROUND_Y,
  spawn: { x: 64 },
  seed: 1103,
  sections: [
    { id: 'A', name: 'Introduction', from: 0, to: 1152 },
    { id: 'B', name: 'Basic platforming', from: 1152, to: 2200 },
    { id: 'C', name: 'Interactive rewards', from: 2200, to: 3552 },
    { id: 'D', name: 'Intermediate platforming', from: 3552, to: 5152 },
    { id: 'E', name: 'Final approach', from: 5152, to: 6816 },
  ],
  ground: [
    { x: 0, w: 1152 },
    { x: 1216, w: 640 },
    { x: 1920, w: 1632 },
    { x: 3616, w: 384 },
    { x: 4064, w: 288 },
    { x: 4480, w: 608 },
    { x: 5152, w: 288 },
    { x: 5760, w: 1056 },
  ],
  platforms: [
    // B
    { id: 'pB1', kind: 'wood_small', x: 1300, y: S - 40 },
    { id: 'pB2', kind: 'wood_med', x: 1412, y: S - 72 },
    // C — Dappu reward platform (only reachable with the drum)
    { id: 'pC1', kind: 'wood_long', x: 2790, y: S - 96 },
    // D
    { id: 'pD1', kind: 'grass_small', x: 3584, y: S - 12 },
    { id: 'pD2', kind: 'grass_small', x: 4840, y: S - 40 },
    { id: 'pD3', kind: 'wood_med', x: 4932, y: S - 76 },
    { id: 'pD4', kind: 'wood_small', x: 5012, y: S - 44 },
    { id: 'pD5', kind: 'wood_small', x: 5120, y: S - 16 },
    // E — final platforming sequence over the long gap: three wide steps up, then a drop to the finish ground
    { id: 'pE1', kind: 'wood_med', x: 5484, y: S - 28 },
    { id: 'pE2', kind: 'wood_med', x: 5588, y: S - 56 },
    { id: 'pE3', kind: 'wood_med', x: 5692, y: S - 84 },
  ],
  movers: [{ id: 'mD1', kind: 'wood_med', x1: 4378, x2: 4454, y: S, speed: 34 }],
  boxes: [
    // A — a single introductory box
    { id: 'bA1', x: 416, y: BLOCK_Y, reward: 'ticket' },
    // C — several boxes, a gift, and one hidden film reel
    { id: 'bC1', x: 2260, y: BLOCK_Y, reward: 'ticket' },
    { id: 'bC2', x: 2288, y: BLOCK_Y, reward: 'chai' },
    { id: 'bC3', x: 2316, y: BLOCK_Y, reward: 'ticket' },
    { id: 'bC4', x: 2420, y: BLOCK_Y, reward: 'gift' },
    { id: 'bC5', x: 2560, y: BLOCK_Y, reward: 'reel', hidden: true },
    // D
    { id: 'bD1', x: 3690, y: BLOCK_Y, reward: 'heart' },
    { id: 'bD2', x: 3718, y: BLOCK_Y, reward: 'mass' },
    { id: 'bD3', x: 4780, y: BLOCK_Y, reward: 'ticket' },
    // E
    { id: 'bE1', x: 6400, y: BLOCK_Y, reward: 'ticket' },
    { id: 'bE2', x: 6428, y: BLOCK_Y, reward: 'ticket' },
  ],
  clay: [
    { id: 'cB1', x: 1520, y: BLOCK_Y },
    { id: 'cB2', x: 1548, y: BLOCK_Y, reveal: 'ticket' },
    { id: 'cB3', x: 1576, y: BLOCK_Y },
    { id: 'cD1', x: 4150, y: BLOCK_Y },
    { id: 'cD2', x: 4178, y: BLOCK_Y, reveal: 'ticket' },
  ],
  tickets: [
    // A
    ...row('tA1_', 192, S - 22, 5),
    ...arc('tA2_', 520, 650, S - 24, 46, 7),
    ...row('tA3_', 720, S - 22, 4),
    // B
    ...arc('tB1_', 1162, 1206, S - 26, 36, 3),
    ...row('tB2_', 1286, S - 40 - 20, 1),
    ...row('tB3_', 1386, S - 72 - 20, 3),
    ...row('tB4_', 1660, S - 22, 3),
    ...arc('tB5_', 1862, 1914, S - 26, 36, 3),
    ...row('tB6_', 1960, S - 22, 4),
    // C
    ...row('tC1_', 2150, S - 22, 4),
    ...row('tC2_', 2490, S - 22, 3),
    ...arc('tC3_', 2600, 2680, S - 58, 22, 5),
    ...row('tC4_', 2740, S - 96 - 22, 4),
    ...row('tC5_', 3120, S - 22, 3),
    // D
    ...arc('tD1_', 3534, 3602, S - 30, 40, 4),
    ...row('tD2_', 3980 - 40, S - 22, 2),
    ...arc('tD3_', 4006, 4058, S - 26, 36, 3),
    ...row('tD4_', 4110, S - 22, 1),
    ...row('tD5_', 4388, S - 22, 3, 28),
    ...row('tD6_', 4510, S - 22, 3),
    ...row('tD7_', 4828, S - 40 - 20, 1),
    ...row('tD8_', 4916, S - 76 - 20, 2, 28),
    ...arc('tD9_', 5060, 5148, S - 20, 40, 4),
    // E
    ...row('tE1_', 5180, S - 22, 3),
    ...arc('tE2_', 5446, 5760, S - 30, 70, 7),
    ...row('tE3_', 5840, S - 22, 4),
    ...arc('tE4_', 6040, 6200, S - 24, 44, 6),
    ...row('tE5_', 6300, S - 22, 3),
    ...arc('tE6_', 6470, 6580, S - 24, 40, 5),
  ],
  chickens: [
    { id: 'kA1', x: 900, minX: 850, maxX: 990 },
    { id: 'kB1', x: 1680, minX: 1610, maxX: 1770 },
    { id: 'kB2', x: 2020, minX: 1990, maxX: 2130 },
    { id: 'kD1', x: 3820, minX: 3770, maxX: 3920 },
    { id: 'kD2', x: 4250, minX: 4220, maxX: 4320, speed: 30 },
    { id: 'kD3', x: 4670, minX: 4610, maxX: 4740 },
    { id: 'kE1', x: 5300, minX: 5240, maxX: 5380 },
    { id: 'kE2', x: 5900, minX: 5850, maxX: 6010 },
    { id: 'kE3', x: 6240, minX: 6190, maxX: 6330, speed: 30 },
  ],
  coconuts: [
    { id: 'nC1', triggerX: 3040, spawnX: 3480, speed: 70 },
    { id: 'nD1', triggerX: 4072, spawnX: 4336, speed: 60 },
    { id: 'nE1', triggerX: 5900, spawnX: 6180, speed: 80 },
  ],
  drums: [{ id: 'dC1', x: 2690 }],
  pickups: [
    { id: 'uC1', type: 'life', x: 2790, y: S - 96 - 26 },
    { id: 'uE1', type: 'reel', x: 5692, y: S - 84 - 28 },
  ],
  signs: [
    { x: 150, text: 'MOVE: ARROWS OR A D', wide: true },
    { x: 330, text: 'JUMP: SPACE' },
    { x: 820, text: 'STOMP THE KODI!' , wide: true },
    { x: 2210, text: 'HIT BOXES FROM BELOW', wide: true },
    { x: 2640, text: 'DAPPU = BOUNCE!' , wide: true },
    { x: 6280, text: 'CINEMA AHEAD!', wide: true },
  ],
  tunnel: { id: 'secretC1', x: 3000 },
  checkpoint: { x: 3340 },
  goal: { x: 6650 },
  bonus: {
    originX: 7000,
    width: 480,
    spawnX: 7064,
    exitX: 7400,
    tickets: [
      ...row('sB1_', 7110, S - 22, 6, 26),
      ...arc('sB2_', 7140, 7300, S - 70, 36, 6),
    ],
    platforms: [{ id: 'pS1', kind: 'wood_med', x: 7220, y: S - 62 }],
    pickups: [{ id: 'uS1', type: 'reel', x: 7220, y: S - 62 - 26 }],
  },
  giftPool: ['reel', 'chai', 'heart', 'tickets'],
};
