import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { world11 } from '../../src/game/levels/world1-1';
import { analyse, bottleneck, planHash, type ReachResult } from '../../src/game/levels/reachSim';
import { ONE_WAY_THICKNESS, PHYSICS, PLAYER_BODY } from '../../src/game/config/constants';
import { MovementModel } from '../../src/game/physics/MovementModel';

/**
 * Physics-simulated reachability (replays real trajectories through MovementModel).  The analysis takes ~30 s, so it
 * runs once for the whole file.  `npx vite-node scripts/reach-report.ts` regenerates docs/REACHABILITY.md and the plan
 * the end-to-end level-run bot follows.
 */
let main: ReachResult;
let bonus: ReachResult;
beforeAll(() => {
  main = analyse(world11, 'main');
  bonus = analyse(world11, 'bonus');
}, 180_000);

const groundIdOf = (x: number) => main.surfaces.find((s) => s.kind === 'ground' && x >= s.x0 && x <= s.x1)!.id;

describe('World 1-1 reachability (simulated with the real jump physics)', () => {
  it('every platform, mover and ground segment can be reached from the spawn', () => {
    const bad = main.surfaces.filter((s) => !s.optional && main.reach.get(s.id) === 'unreachable').map((s) => s.id);
    expect(bad).toEqual([]);
  });

  it('every visible ticket and pickup can be collected by an intended method', () => {
    const bad = [...main.tickets].filter(([, r]) => r === 'unreachable').map(([id]) => id);
    expect(bad).toEqual([]);
    expect(main.tickets.size).toBe(world11.tickets.length + world11.pickups.length);
  });

  it('the mandatory route from the spawn to the cinema needs single jumps only (casual friendly)', () => {
    const r = bottleneck(main, groundIdOf(world11.goal.x), 1, groundIdOf(world11.spawn.x));
    expect(r, 'route exists with single jumps').not.toBeNull();
    expect(r!.need).toBe(1);
  });

  it('every hop on that route has a forgiving take-off window (no frame-perfect jumps)', () => {
    const r = bottleneck(main, groundIdOf(world11.goal.x), 1, groundIdOf(world11.spawn.x))!;
    expect(r.window).toBeGreaterThanOrEqual(24);
  });

  it('the Dappu platform still needs the drum to stand on, and the drum does reach it', () => {
    expect(main.reach.get('pC1')).toBe('drum');
  });

  it('only the Dappu platform area and a few high ticket arcs ask for more than a single jump', () => {
    const hard = [...main.tickets].filter(([, r]) => r === 'double' || r === 'drum').map(([id]) => id);
    expect(hard.sort()).toEqual(['tC4_1', 'tC4_2', 'tC4_3', 'tC4_4', 'uC1']);
  });

  it('the secret room: the reel platform needs the double jump and is reachable with a comfortable window; all its rewards are collectable', () => {
    expect(bonus.reach.get('pS1')).toBe('double');
    const e = bonus.edges.find((x) => x.from === 'bonus-floor' && x.to === 'pS1')!;
    expect(e.need).toBe(2);
    expect(e.window).toBeGreaterThanOrEqual(24);
    expect([...bonus.tickets].filter(([, r]) => r === 'unreachable')).toEqual([]);
  });

  it('the moving-platform gap needs the mover for a single jump, and the 128 px gap itself is a double-jump shortcut only', () => {
    expect(main.reach.get('mD1:left')).toBe('single');
    const direct = main.edges.find((e) => e.from.startsWith('ground4') && e.to.startsWith('ground5'))!;
    expect(direct.need).toBe(2);
  });

  it('docs/reach-plan.json (used by the end-to-end bot) matches the current level and physics', () => {
    const plan = JSON.parse(readFileSync('docs/reach-plan.json', 'utf8')) as { levelHash: string };
    expect(plan.levelHash, 'run: npx vite-node scripts/reach-report.ts').toBe(planHash(world11));
  });
});

describe('collision safety and jump rules', () => {
  it('nothing can tunnel through a one-way platform: the largest per-step fall is smaller than the collider', () => {
    const step = ((PHYSICS.maxFallSpeed + PHYSICS.gravity * PHYSICS.fallGravityMultiplier / 60) / 60);
    expect(step).toBeLessThan(ONE_WAY_THICKNESS);
    // the player body cannot be shorter than a step either
    expect(PLAYER_BODY.h).toBeGreaterThan(step);
  });

  it('coyote time is ~100 ms and the jump buffer ~120 ms', () => {
    expect(PHYSICS.coyoteMs).toBe(100);
    expect(PHYSICS.jumpBufferMs).toBe(120);
  });

  it('mashing jump every frame never produces more than two jumps between landings (no third jump)', () => {
    const m = new MovementModel();
    let vy = 0;
    let y = 0;
    let jumps = 0;
    m.update(1 / 60, { left: false, right: false, jumpPressed: false, jumpHeld: false }, true, 0, 0);
    for (let f = 0; f < 120; f++) {
      const grounded = y >= 0 && f === 0;
      const o = m.update(1 / 60, { left: false, right: true, jumpPressed: f % 2 === 0, jumpHeld: f % 2 === 0 }, grounded, 0, vy);
      if (o.jumped || o.doubleJumped) jumps++;
      vy = o.vy + o.gravityScale * PHYSICS.gravity / 60;
      y += vy / 60;
      if (y >= 0 && f > 3) break;
    }
    expect(jumps).toBeLessThanOrEqual(2);
  });

  it('a press just before landing is buffered and jumps on touchdown; a press just after walking off a ledge still jumps (coyote)', () => {
    const idle = { left: false, right: false, jumpPressed: false, jumpHeld: false };
    const buf = new MovementModel();
    buf.update(1 / 60, idle, true, 0, 0);
    expect(buf.update(1 / 60, { ...idle, jumpPressed: true, jumpHeld: true }, true, 0, 0).jumped).toBe(true); // first jump
    buf.update(1 / 60, idle, false, 0, -200);
    expect(buf.update(1 / 60, { ...idle, jumpPressed: true, jumpHeld: true }, false, 0, -100).doubleJumped).toBe(true); // second jump
    // both jumps are spent: a press 3 frames before touchdown is remembered ...
    expect(buf.update(1 / 60, { ...idle, jumpPressed: true, jumpHeld: true }, false, 0, 200).jumped).toBe(false);
    buf.update(1 / 60, idle, false, 0, 220);
    // ... and fires on the landing frame (within the 120 ms buffer)
    expect(buf.update(1 / 60, idle, true, 0, 0).jumped).toBe(true);
    const coy = new MovementModel();
    coy.update(1 / 60, { left: false, right: false, jumpPressed: false, jumpHeld: false }, true, 0, 0);
    for (let i = 0; i < 4; i++) coy.update(1 / 60, { left: false, right: true, jumpPressed: false, jumpHeld: false }, false, 100, 50); // ~66 ms in the air
    const o = coy.update(1 / 60, { left: false, right: true, jumpPressed: true, jumpHeld: true }, false, 100, 50);
    expect(o.jumped).toBe(true); // coyote jump = a real first jump
    expect(o.vy).toBe(PHYSICS.jumpVelocity);
  });
});
