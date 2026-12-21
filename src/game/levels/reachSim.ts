import { BLOCK_SIZE, PHYSICS, PLAYER_BODY, TICKET_HIT } from '../config/constants';
import { MovementModel } from '../physics/MovementModel';
import type { LevelData, PlatformKind } from './types';
import { S } from './world1-1';

/**
 * Physics-based reachability analysis.  Instead of an analytic envelope it replays real trajectories through the game's
 * own `MovementModel` (coyote time, jump buffer, double jump, variable height, gravity multipliers) with Arcade-style
 * integration, against the level's actual solids (ground slabs, boxes, clay), one-way platforms and drums.
 * Used by the level tests and by `scripts/reach-report.ts`.
 */

/** Logical widths of the platform artwork (texels / 2); one-way colliders are 2 px narrower than the art. */
export const PLATFORM_WIDTH: Record<PlatformKind, number> = {
  wood_small: 29.5, wood_med: 85.5, wood_long: 132,
  grass_small: 29, grass_med: 85.5, grass_long: 132,
  roof_med: 87.5, roof_long: 134.5, ornate: 39,
};

export type Reach = 'walk' | 'single' | 'double' | 'drum' | 'unreachable';
const RANK: Record<Reach, number> = { walk: 0, single: 1, double: 2, drum: 3, unreachable: 4 };

export interface Surface {
  id: string;
  kind: 'ground' | 'platform' | 'mover-left' | 'mover-right' | 'block' | 'bonus-floor';
  x0: number;
  x1: number;
  top: number;
  /** blocks/ground are solid; platforms/movers are one-way (landable from above only) */
  solid: boolean;
  /** true for objects the player never needs to stand on (block tops) */
  optional?: boolean;
}

export interface Edge {
  from: string;
  to: string;
  /** jumps needed with the best strategy (1 = single jump, 2 = needs the double jump, 3 = drum bounce) */
  need: 1 | 2 | 3;
  /** width (px of take-off position) of the successful window for the most forgiving strategy at that need */
  window: number;
  /** sampled gap/rise between the two surfaces for reporting */
  gap: number;
  rise: number;
  /** a concrete, centred way to make the hop (used by the end-to-end bot): run `d`, jump when the body centre reaches `cx` */
  plan: HopPlan;
}

export interface HopPlan { d: 1 | -1; cx: number; hold1: number; td: number; hold2: number; air: 'keep' | 'stop'; drum: boolean }
const SAMPLE_STEP = 6;

const DT = 1 / 60;
const HALF = PLAYER_BODY.w / 2;

export function surfacesOf(level: LevelData): Surface[] {
  const out: Surface[] = [];
  level.ground.forEach((g, i) => out.push({ id: `ground${i}@${g.x}`, kind: 'ground', x0: g.x, x1: g.x + g.w, top: S, solid: true }));
  level.platforms.forEach((p) => {
    const w = PLATFORM_WIDTH[p.kind] - 2;
    out.push({ id: p.id, kind: 'platform', x0: p.x - w / 2, x1: p.x + w / 2, top: p.y, solid: false });
  });
  level.movers.forEach((m) => {
    const w = PLATFORM_WIDTH[m.kind];
    out.push({ id: `${m.id}:left`, kind: 'mover-left', x0: m.x1 - w / 2, x1: m.x1 + w / 2, top: m.y, solid: false });
    out.push({ id: `${m.id}:right`, kind: 'mover-right', x0: m.x2 - w / 2, x1: m.x2 + w / 2, top: m.y, solid: false });
  });
  [...level.boxes, ...level.clay].forEach((b) => out.push({ id: b.id, kind: 'block', x0: b.x - BLOCK_SIZE / 2, x1: b.x + BLOCK_SIZE / 2, top: b.y - BLOCK_SIZE / 2, solid: true, optional: true }));
  return out;
}

export function bonusSurfaces(level: LevelData): Surface[] {
  const b = level.bonus;
  return [
    { id: 'bonus-floor', kind: 'bonus-floor', x0: b.originX, x1: b.originX + b.width, top: S, solid: true },
    ...b.platforms.map((p): Surface => {
      const w = PLATFORM_WIDTH[p.kind] - 2;
      return { id: p.id, kind: 'platform', x0: p.x - w / 2, x1: p.x + w / 2, top: p.y, solid: false };
    }),
  ];
}

interface Strategy {
  d: 1 | -1;
  cx: number;
  /** speed at take-off (px/s) */
  vx0: number;
  hold1: number;
  /** time of the mid-air jump press (s); <0 = none */
  td: number;
  hold2: number;
  air: 'keep' | 'stop';
  drum: boolean;
}

interface Flight {
  landed: Surface | null;
  jumps: number;
  tickets: Set<string>;
}

function overlapsX(cx: number, s: { x0: number; x1: number }): boolean {
  return cx + HALF > s.x0 + 0.01 && cx - HALF < s.x1 - 0.01;
}

/** Replays one jump through the real MovementModel and returns where (and with how many jumps) it ends. */
type Collectible = { id: string; x: number; y: number; pickup?: boolean };

/** Same overlap rules as GameScene.updateInteractions (tickets: body grown by 4/2 px; pickups: |dx| < 16, ±12 px vertically). */
function collects(k: Collectible, cx: number, bottom: number): boolean {
  const top = bottom - PLAYER_BODY.h;
  if (k.pickup) return Math.abs(k.x - cx) < 16 && k.y > top - 2 - 12 && k.y < bottom + 2 + 12;
  return k.x + TICKET_HIT.w / 2 > cx - HALF - 4 && k.x - TICKET_HIT.w / 2 < cx + HALF + 4 && k.y + TICKET_HIT.h / 2 > top - 2 && k.y - TICKET_HIT.h / 2 < bottom + 2;
}

function fly(st: Strategy, from: Surface, world: Surface[], tickets: Collectible[], collect: boolean): Flight {
  const model = new MovementModel();
  const solids = world.filter((s) => s.solid && s.id !== from.id);
  const oneWays = world.filter((s) => !s.solid);
  let cx = st.cx;
  let bottom = from.top;
  let vx = st.d * st.vx0;
  let vy = st.drum ? PHYSICS.drumBounce : 0;
  const touched = new Set<string>();
  let grounded = true;
  let t = 0;
  model.update(DT, { left: false, right: false, jumpPressed: false, jumpHeld: false }, true, vx, 0); // prime coyote
  if (st.drum) {
    model.forcedHold = true;
    model.consumeCoyote();
    grounded = false;
  }
  for (let f = 0; f < 60 * 4; f++) {
    const pressed = f === 0 && !st.drum;
    const dblPress = st.td >= 0 && f === Math.round(st.td / DT);
    const dir = f === 0 || st.air === 'keep' ? st.d : 0;
    const releaseFrame = st.td >= 0 && f === Math.round(st.td / DT) - 1; // a real second press needs the button released first
    const held = !releaseFrame && (t < st.hold1) || (st.td >= 0 && t >= st.td && t < st.td + st.hold2) || (st.drum && vy < 0 && t < 5);
    const out = model.update(DT, { left: dir < 0, right: dir > 0, jumpPressed: pressed || dblPress, jumpHeld: held }, grounded, vx, vy);
    grounded = false;
    vx = out.vx;
    vy = Math.min(out.vy, PHYSICS.maxFallSpeed);
    vy += out.gravityScale * PHYSICS.gravity * DT;
    t += DT;

    // --- x move (solids block sideways) ---
    const px = cx;
    cx += vx * DT;
    const top = bottom - PLAYER_BODY.h;
    for (const s of solids) {
      const sTop = s.top;
      const sBottom = s.kind === 'block' ? s.top + BLOCK_SIZE : s.top + 120;
      if (overlapsX(cx, s) && bottom > sTop + 0.5 && top < sBottom - 0.5 && !overlapsX(px, s)) { cx = px; vx = 0; }
    }
    // --- y move ---
    const pb = bottom;
    const nb = bottom + vy * DT;
    let landed: Surface | null = null;
    let newBottom = nb;
    if (vy >= 0) {
      for (const s of [...solids, ...oneWays]) {
        if (!overlapsX(cx, s)) continue;
        const tol = s.solid ? 0.01 : 4; // one-way check in the game allows 4 px of slack
        if (pb <= s.top + tol && nb >= s.top && (!landed || s.top < landed.top)) { landed = s; newBottom = s.top; }
      }
    } else {
      const nTop = nb - PLAYER_BODY.h;
      for (const s of solids) {
        if (s.kind !== 'block' || !overlapsX(cx, s)) continue;
        const sBottom = s.top + BLOCK_SIZE;
        if (pb - PLAYER_BODY.h >= sBottom - 0.5 && nTop < sBottom) { newBottom = sBottom + PLAYER_BODY.h; vy = 0; }
      }
    }
    bottom = newBottom;
    if (collect) {
      for (const k of tickets) if (collects(k, cx, bottom)) touched.add(k.id);
    }
    if (landed) return { landed, jumps: model.jumpCount, tickets: touched };
    if (bottom > S + 90) break; // fell into a pit
  }
  return { landed: null, jumps: model.jumpCount, tickets: touched };
}

function* strategies(s: Surface, drumX: number[], pois: number[]): Generator<Strategy> {
  const step = 6;
  const len = s.x1 - s.x0;
  // take-offs matter near the surface edges (gaps) and near anything worth jumping for (tickets, blocks, drums)
  const near = (cx: number) => cx - s.x0 < 150 || s.x1 - cx < 150 || pois.some((x) => Math.abs(x - cx) < 110);
  for (let cx = s.x0 - HALF - 14; cx <= s.x1 + HALF + 14; cx += step) {
    if (!near(cx)) continue;
    for (const d of [1, -1] as const) {
      // coyote only helps beyond the edge the player is running towards
      if (d > 0 && cx < s.x0 - HALF) continue;
      if (d < 0 && cx > s.x1 + HALF) continue;
      if (d > 0 && cx > s.x1 + HALF + 14) continue;
      if (d < 0 && cx < s.x0 - HALF - 14) continue;
      if (d > 0 && cx < s.x0 - HALF + 0) continue;
      const run = d > 0 ? Math.max(0, cx - s.x0) : Math.max(0, s.x1 - cx);
      const vx0 = Math.min(PHYSICS.maxRunSpeed, Math.sqrt(2 * PHYSICS.groundAccel * Math.max(run, 4)) + (len < 80 ? 90 : 0));
      for (const hold1 of [0.09, 5]) {
        for (let k = -1; k <= 11; k++) {
          const td = k < 0 ? -1 : 0.08 + k * 0.065;
          for (const hold2 of td < 0 ? [0] : [0.09, 5]) {
            for (const air of td < 0 ? (['keep', 'stop'] as const) : (['keep'] as const)) yield { d, cx, vx0, hold1, td, hold2, air, drum: false };
          }
        }
      }
    }
  }
  if (s.kind === 'ground') {
    for (const dx of drumX) {
      if (dx < s.x0 || dx > s.x1) continue;
      for (let cx = dx - 20; cx <= dx + 20; cx += 8) {
        for (const d of [1, -1] as const) {
          for (const vx0 of [0, 70, PHYSICS.maxRunSpeed]) {
            for (let k = -1; k <= 14; k++) {
              const td = k < 0 ? -1 : 0.1 + k * 0.05;
              for (const air of ['keep', 'stop'] as const) yield { d, cx, vx0, hold1: 5, td, hold2: 5, air, drum: true };
            }
          }
        }
      }
    }
  }
}

export interface ReachResult {
  surfaces: Surface[];
  reach: Map<string, Reach>;
  edges: Edge[];
  /** per ticket / pickup / block: how it can be obtained */
  tickets: Map<string, Reach>;
}

/** Full analysis of the main level (spawn on ground 0) or of the secret room (spawn on its floor). */
export function analyse(level: LevelData, area: 'main' | 'bonus' = 'main'): ReachResult {
  const world = area === 'main' ? surfacesOf(level) : bonusSurfaces(level);
  const spawnX = area === 'main' ? level.spawn.x : level.bonus.spawnX;
  const start = world.find((s) => s.top === S && spawnX >= s.x0 && spawnX <= s.x1)!;
  const tickets: Collectible[] = area === 'main'
    ? [...level.tickets, ...level.pickups.map((p) => ({ id: p.id, x: p.x, y: p.y, pickup: true }))]
    : [...level.bonus.tickets, ...level.bonus.pickups.map((p) => ({ id: p.id, x: p.x, y: p.y, pickup: true }))];
  const drumX = area === 'main' ? level.drums.map((d) => d.x) : [];
  const pois = [...tickets.map((k) => k.x), ...world.filter((w) => w.kind === 'block').map((b) => (b.x0 + b.x1) / 2)];
  const reach = new Map<string, Reach>([[start.id, 'walk']]);
  const ticketReach = new Map<string, Reach>();
  const edges = new Map<string, Edge>();
  const mark = (id: string, r: Reach) => {
    const cur = ticketReach.get(id);
    if (cur === undefined || RANK[r] < RANK[cur]) ticketReach.set(id, r);
  };
  const classes: Array<{ cls: Reach; maxNeed: 1 | 2 | 3 }> = [
    { cls: 'single', maxNeed: 1 }, { cls: 'double', maxNeed: 2 }, { cls: 'drum', maxNeed: 3 },
  ];
  for (const { cls, maxNeed } of classes) {
    let grew = true;
    const done = new Set<string>();
    while (grew) {
      grew = false;
      for (const s of world) {
        if (!reach.has(s.id) || done.has(s.id)) continue;
        done.add(s.id);
        // walking on a reachable surface collects what stands on it
        const walkClass: Reach = reach.get(s.id)!;
        for (let cx = s.x0 - HALF; cx <= s.x1 + HALF; cx += 4) {
          for (const k of tickets) if (collects(k, cx, s.top)) mark(k.id, walkClass);
        }
        // to -> need -> strategy key -> successful take-off positions
        const windows = new Map<string, Map<number, Map<string, { st: Strategy; cxs: Set<number> }>>>();
        for (const st of strategies(s, drumX, pois)) {
          const needHint = st.drum ? 3 : st.td >= 0 ? 2 : 1;
          if (needHint > maxNeed) continue;
          const f = fly(st, s, world, tickets, true);
          const jumpsNeed = (st.drum ? 3 : f.jumps >= 2 ? 2 : 1) as 1 | 2 | 3;
          if (jumpsNeed > maxNeed) continue;
          const flightClass: Reach = st.drum ? 'drum' : jumpsNeed === 2 ? 'double' : 'single';
          // a collectible's class is the hardest requirement along the way: how the launch surface was reached + this flight
          const cls2: Reach = RANK[reach.get(s.id)!] > RANK[flightClass] ? reach.get(s.id)! : flightClass;
          for (const id of f.tickets) mark(id, cls2);
          if (f.landed && f.landed.id !== s.id) {
            const t = f.landed;
            if (!reach.has(t.id)) { reach.set(t.id, cls); grew = true; }
            const byNeed = windows.get(t.id) ?? new Map<number, Map<string, { st: Strategy; cxs: Set<number> }>>();
            const byKey = byNeed.get(jumpsNeed) ?? new Map<string, { st: Strategy; cxs: Set<number> }>();
            const key = `${st.d}|${st.hold1}|${st.td}|${st.hold2}|${st.air}|${st.drum}|${st.vx0 > 100 ? 'f' : 's'}`;
            const entry = byKey.get(key) ?? { st, cxs: new Set<number>() };
            entry.cxs.add(st.cx);
            byKey.set(key, entry);
            byNeed.set(jumpsNeed, byKey);
            windows.set(t.id, byNeed);
          }
        }
        for (const [to, byNeed] of windows) {
          const need = Math.min(...byNeed.keys()) as 1 | 2 | 3;
          const t = world.find((w) => w.id === to)!;
          const key = `${s.id}>${to}`;
          // the most forgiving strategy: longest contiguous run of successful take-off positions
          let bestRun: { len: number; centre: number; st: Strategy } = { len: 0, centre: 0, st: null as unknown as Strategy };
          for (const { st: sst, cxs } of byNeed.get(need)!.values()) {
            const xs = [...cxs].sort((a, b) => a - b);
            let a = 0;
            for (let i = 1; i <= xs.length; i++) {
              if (i === xs.length || xs[i] - xs[i - 1] > SAMPLE_STEP + 0.5) {
                const len = (xs[i - 1] - xs[a]) + SAMPLE_STEP;
                if (len > bestRun.len) bestRun = { len, centre: (xs[a] + xs[i - 1]) / 2, st: sst };
                a = i;
              }
            }
          }
          const b = bestRun.st;
          const e: Edge = {
            from: s.id, to, need, window: bestRun.len, gap: Math.max(t.x0 - s.x1, s.x0 - t.x1, 0), rise: s.top - t.top,
            plan: { d: b.d, cx: bestRun.centre, hold1: b.hold1, td: b.td, hold2: b.hold2, air: b.air, drum: b.drum },
          };
          const old = edges.get(key);
          if (!old || e.need < old.need || (e.need === old.need && e.window > old.window)) edges.set(key, e);
        }
      }
    }
  }
  const out = new Map<string, Reach>();
  world.forEach((s) => out.set(s.id, reach.get(s.id) ?? 'unreachable'));
  tickets.forEach((k) => { if (!ticketReach.has(k.id)) ticketReach.set(k.id, 'unreachable'); });
  return { surfaces: world, reach: out, edges: [...edges.values()], tickets: ticketReach };
}

/** Widest-bottleneck route from the spawn surface to the surface holding `x` (needs ≤ maxNeed). */
export function bottleneck(res: ReachResult, targetId: string, maxNeed: 1 | 2 | 3, startId: string): { window: number; path: string[]; need: number } | null {
  const best = new Map<string, { w: number; need: number; prev: string | null }>([[startId, { w: 1e9, need: 1, prev: null }]]);
  const queue = [startId];
  while (queue.length) {
    queue.sort((a, b) => best.get(b)!.w - best.get(a)!.w);
    const cur = queue.shift()!;
    for (const e of res.edges) {
      if (e.from !== cur || e.need > maxNeed) continue;
      const w = Math.min(best.get(cur)!.w, e.window);
      const old = best.get(e.to);
      if (!old || w > old.w) { best.set(e.to, { w, need: Math.max(best.get(cur)!.need, e.need), prev: cur }); queue.push(e.to); }
    }
  }
  const end = best.get(targetId);
  if (!end) return null;
  const path: string[] = [];
  for (let c: string | null = targetId; c; c = best.get(c)!.prev) path.unshift(c);
  return { window: end.w, path, need: end.need };
}

/** Fingerprint of everything the reach plan depends on (level data + physics); used to detect a stale docs/reach-plan.json. */
export function planHash(level: LevelData): string {
  const text = JSON.stringify([level, PHYSICS, PLAYER_BODY]);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, '0');
}
