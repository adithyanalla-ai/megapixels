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
