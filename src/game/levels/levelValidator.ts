import { PLAYER_BODY, PHYSICS } from '../config/constants';
import { bounceHeight, reachSummary } from '../physics/jumpMath';
import type { LevelData, PlatformKind } from './types';
import { S } from './world1-1';

/** Logical widths of the platform artwork (from the processed atlas: texels / 2). */
export const PLATFORM_WIDTH: Record<PlatformKind, number> = {
  wood_small: 29.5, wood_med: 85.5, wood_long: 132,
  grass_small: 29, grass_med: 85.5, grass_long: 132,
  roof_med: 87.5, roof_long: 134.5, ornate: 39,
};

export interface Issue { level: 'error' | 'warn'; message: string }

interface Node { id: string; x0: number; x1: number; top: number; kind: 'ground' | 'platform' | 'mover' | 'drum' }

/** Safety factor applied to the theoretical maximum so required jumps are comfortably achievable. */
const COMFORT = 0.85;

export function validateLevel(level: LevelData): { issues: Issue[]; stats: Record<string, number> } {
  const issues: Issue[] = [];
  const err = (m: string) => issues.push({ level: 'error', message: m });
  const warn = (m: string) => issues.push({ level: 'warn', message: m });

  const reach = reachSummary();
  const maxGap = reach.maxGap * COMFORT;
  const lowRiskGap = reach.maxGap * 0.65;
  const maxRise = reach.apexHeight * COMFORT;

  // ---- ground sanity -------------------------------------------------------------------------
  const g = [...level.ground].sort((a, b) => a.x - b.x);
  g.forEach((s, i) => {
    if (s.x % 32 || s.w % 32) err(`ground ${i} not on the 32px grid`);
    if (s.x < 0 || s.x + s.w > level.width) err(`ground ${i} outside level`);
    if (i > 0 && g[i - 1].x + g[i - 1].w > s.x) err(`ground ${i} overlaps previous`);
  });
  if (level.width < 5000 || level.width > 7000) warn(`level width ${level.width} outside 5000-7000`);

  // ---- reachability graph --------------------------------------------------------------------
  const nodes: Node[] = [];
  g.forEach((s, i) => nodes.push({ id: `g${i}`, x0: s.x, x1: s.x + s.w, top: S, kind: 'ground' }));
  level.platforms.forEach((p) => {
    const w = PLATFORM_WIDTH[p.kind];
    nodes.push({ id: p.id, x0: p.x - w / 2, x1: p.x + w / 2, top: p.y, kind: 'platform' });
  });
  level.movers.forEach((m) => {
    const w = PLATFORM_WIDTH[m.kind];
    nodes.push({ id: m.id, x0: m.x1 - w / 2, x1: m.x2 + w / 2, top: m.y, kind: 'mover' });
  });
  level.drums.forEach((d) => nodes.push({ id: d.id, x0: d.x - 20, x1: d.x + 20, top: S - 20, kind: 'drum' }));

  const drumApex = bounceHeight(-PHYSICS.drumBounce);
  const edge = (a: Node, b: Node): boolean => {
    const gap = Math.max(b.x0 - a.x1, a.x0 - b.x1, 0);
    const rise = a.top - b.top; // >0: b is higher
    if (a.kind === 'drum') {
      return gap <= 70 && rise <= drumApex * COMFORT;
    }
    if (rise > maxRise) return false;
    if (rise > 0) return gap <= maxGap * (1 - 0.35 * (rise / maxRise));
    return gap <= maxGap + Math.min(-rise, 80) * 0.15;
  };
  const reachable = new Set<string>([nodes.find((n) => n.kind === 'ground' && level.spawn.x >= n.x0 && level.spawn.x <= n.x1)!.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of nodes) {
      if (!reachable.has(a.id)) continue;
      for (const b of nodes) {
        if (!reachable.has(b.id) && edge(a, b)) {
          reachable.add(b.id);
          grew = true;
        }
      }
    }
  }
  nodes.forEach((n) => {
    if (!reachable.has(n.id)) err(`unreachable ${n.kind} ${n.id}`);
  });

  // ---- direct gaps by section ----------------------------------------------------------------
  for (let i = 1; i < g.length; i++) {
    const a = g[i - 1];
    const gapStart = a.x + a.w;
    const gap = g[i].x - gapStart;
    const bridge = [...level.platforms, ...level.movers.map((m) => ({ ...m, x: (m.x1 + m.x2) / 2 }))].some((p) => p.x > gapStart && p.x < g[i].x);
    const sec = level.sections.find((s) => gapStart >= s.from && gapStart < s.to)?.id ?? '?';
    if (!bridge) {
      if (gap > maxGap) err(`gap at ${gapStart} (${gap}px) exceeds comfortable reach ${maxGap.toFixed(0)}px`);
      if (['A', 'B', 'C'].includes(sec) && gap > lowRiskGap) err(`gap at ${gapStart} (${gap}px) too wide for section ${sec} (max ${lowRiskGap.toFixed(0)}px)`);
    }
  }

  // ---- blocks ----------------------------------------------------------------------------------
  [...level.boxes, ...level.clay].forEach((b) => {
    const clearance = S - (b.y + 14);
    if (clearance < PLAYER_BODY.h + 8) err(`${b.id}: block underside only ${clearance}px above ground (player is ${PLAYER_BODY.h}px)`);
    if (clearance > PLAYER_BODY.h + reach.apexHeight * 0.9) err(`${b.id}: block too high to hit from the ground (${clearance}px)`);
  });

  // ---- enemies / hazards ----------------------------------------------------------------------
  level.chickens.forEach((c) => {
    const seg = g.find((s) => c.minX >= s.x && c.maxX <= s.x + s.w);
    if (!seg) err(`${c.id}: patrol range ${c.minX}-${c.maxX} not on one ground segment`);
    if (c.x < c.minX || c.x > c.maxX) err(`${c.id}: start outside patrol range`);
  });
  const firstChicken = Math.min(...level.chickens.map((c) => c.minX));
  if (firstChicken < 700) err(`first enemy too early (${firstChicken}px) — player needs time to learn controls`);
  level.coconuts.forEach((c) => {
    const seg = g.find((s) => c.spawnX >= s.x + 16 && c.spawnX <= s.x + s.w);
    if (!seg) err(`${c.id}: spawn ${c.spawnX} not on ground`);
    else if (c.triggerX < seg.x) warn(`${c.id}: trigger is before its ground segment`);
    const distance = c.spawnX - c.triggerX;
    if (distance < 250) err(`${c.id}: spawns only ${distance}px from the trigger — not enough warning`);
  });

  // ---- ids -------------------------------------------------------------------------------------
  const ids: string[] = [
    ...level.platforms.map((p) => p.id), ...level.movers.map((p) => p.id), ...level.boxes.map((p) => p.id),
    ...level.clay.map((p) => p.id), ...level.tickets.map((p) => p.id), ...level.chickens.map((p) => p.id),
    ...level.coconuts.map((p) => p.id), ...level.drums.map((p) => p.id), ...level.pickups.map((p) => p.id),
    ...level.bonus.tickets.map((p) => p.id), ...level.bonus.pickups.map((p) => p.id), ...level.bonus.platforms.map((p) => p.id),
    level.tunnel.id,
  ];
  const seen = new Set<string>();
  ids.forEach((id) => {
    if (seen.has(id)) err(`duplicate id ${id}`);
    seen.add(id);
  });

  // ---- bounds ----------------------------------------------------------------------------------
  [...level.tickets, ...level.boxes, ...level.clay, ...level.pickups].forEach((o) => {
    if (o.x < 0 || o.x > level.width) err(`${o.id} outside level`);
    if (o.y < 20 || o.y > S) err(`${o.id} y=${o.y} outside playable height`);
  });
  if (level.tickets.length < 60) warn(`only ${level.tickets.length} tickets`);

  return {
    issues,
    stats: {
      tickets: level.tickets.length + level.bonus.tickets.length,
      chickens: level.chickens.length,
      coconuts: level.coconuts.length,
      boxes: level.boxes.length,
      maxGap, lowRiskGap, maxRise,
    },
  };
}
