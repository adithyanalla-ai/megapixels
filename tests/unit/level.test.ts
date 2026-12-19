import { describe, expect, it } from 'vitest';
import { reachSummary, bounceHeight, simulateJump } from '../../src/game/physics/jumpMath';
import { validateLevel } from '../../src/game/levels/levelValidator';
import { world11 } from '../../src/game/levels/world1-1';
import { PHYSICS } from '../../src/game/config/constants';

describe('jump physics', () => {
  it('computes a sensible jump envelope', () => {
    const r = reachSummary();
    console.log('reach', r);
    expect(r.apexHeight).toBeGreaterThan(50);
    expect(r.apexHeight).toBeLessThan(70);
    expect(r.flatReach).toBeGreaterThan(80);
    expect(r.maxGap).toBeGreaterThan(95);
  });
  it('chai (+20%) extends reach', () => {
    expect(simulateJump(PHYSICS.maxRunSpeed * 1.2).distance).toBeGreaterThan(simulateJump(PHYSICS.maxRunSpeed).distance * 1.19);
  });
  it('drum bounce clears the Dappu reward platform', () => {
    expect(bounceHeight(-PHYSICS.drumBounce)).toBeGreaterThan(96 - 20);
  });
});

describe('World 1-1 level data', () => {
  const { issues, stats } = validateLevel(world11);
  it('has no validation errors', () => {
    console.log(stats, issues);
    expect(issues.filter((i) => i.level === 'error').map((i) => i.message)).toEqual([]);
  });
});

describe('moving-platform gap (4352-4480): optional double-jump shortcut is harmless', () => {
  it('has nothing in it that gates progression: no box, clay, pickup, checkpoint, tunnel or goal', async () => {
    const { world11 } = await import('../../src/game/levels/world1-1');
    const inGap = (x: number) => x >= 4352 && x <= 4480;
    expect(world11.boxes.filter((b) => inGap(b.x))).toEqual([]);
    expect(world11.clay.filter((b) => inGap(b.x))).toEqual([]);
    expect(world11.pickups.filter((b) => inGap(b.x))).toEqual([]);
    expect(inGap(world11.checkpoint.x) || inGap(world11.tunnel.x) || inGap(world11.goal.x)).toBe(false);
    // only the optional tickets above the mover live there
    expect(world11.tickets.filter((t) => inGap(t.x)).every((t) => t.id.startsWith('tD5_'))).toBe(true);
  });
});
