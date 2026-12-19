import { describe, expect, it } from 'vitest';
import { MovementModel, type MoveInput } from '../../src/game/physics/MovementModel';
import { PHYSICS } from '../../src/game/config/constants';

const none: MoveInput = { left: false, right: false, jumpPressed: false, jumpHeld: false };
const DT = 1 / 60;

function run(m: MovementModel, frames: number, input: MoveInput, grounded: boolean, vx = 0, vy = 0) {
  let o = { vx, vy, gravityScale: 1, jumped: false, landed: false };
  for (let i = 0; i < frames; i++) o = m.update(DT, i === 0 ? input : { ...input, jumpPressed: false }, grounded, o.vx, o.vy);
  return o;
}

describe('MovementModel', () => {
  it('accelerates to (and never beyond) max run speed', () => {
    const m = new MovementModel();
    const o = run(m, 60, { ...none, right: true }, true);
    expect(o.vx).toBeCloseTo(PHYSICS.maxRunSpeed, 5);
  });

  it('decelerates to a full stop when no direction is held', () => {
    const m = new MovementModel();
    const o = run(m, 30, none, true, 120);
    expect(o.vx).toBe(0);
  });

  it('turning around on the ground is faster than plain deceleration', () => {
    const a = new MovementModel().update(DT, { ...none, left: true }, true, 100, 0).vx;
    const b = new MovementModel().update(DT, none, true, 100, 0).vx;
    expect(a).toBeLessThan(b);
  });

  it('jumps from the ground with the configured velocity', () => {
    const m = new MovementModel();
    const o = m.update(DT, { ...none, jumpPressed: true, jumpHeld: true }, true, 0, 0);
    expect(o.jumped).toBe(true);
    expect(o.vy).toBe(PHYSICS.jumpVelocity);
  });

  it('coyote time: can still jump shortly after leaving a ledge, but not after the window', () => {
    const early = new MovementModel();
    early.update(DT, none, true, 100, 0); // standing
    let o = { vx: 100, vy: 0 } as ReturnType<MovementModel['update']>;
    for (let i = 0; i < 4; i++) o = early.update(DT, none, false, o.vx, o.vy); // ~67 ms airborne
    const j = early.update(DT, { ...none, jumpPressed: true, jumpHeld: true }, false, o.vx, o.vy);
    expect(j.jumped).toBe(true);

    const late = new MovementModel();
    late.update(DT, none, true, 100, 0);
    let l = { vx: 100, vy: 0 } as ReturnType<MovementModel['update']>;
    for (let i = 0; i < 9; i++) l = late.update(DT, none, false, l.vx, l.vy); // ~150 ms airborne
    const jl = late.update(DT, { ...none, jumpPressed: true, jumpHeld: true }, false, l.vx, l.vy);
    expect(jl.jumped).toBe(false);
  });

  it('jump buffer: pressing just before landing still jumps; pressing far too early does not', () => {
    const ok = new MovementModel();
    // both jumps already spent (a free mid-air jump would otherwise take the press): a buffered ground jump remains
    ok.update(DT, { ...none, jumpPressed: true, jumpHeld: true }, true, 0, 0);
    ok.update(DT, { ...none, jumpPressed: true, jumpHeld: true }, false, 0, -200);
    ok.update(DT, none, false, 0, 200);
    ok.update(DT, { ...none, jumpPressed: true, jumpHeld: true }, false, 0, 200); // pressed in the air
    ok.update(DT, { ...none, jumpHeld: true }, false, 0, 200);
    const landing = ok.update(DT, { ...none, jumpHeld: true }, true, 0, 0); // ~50 ms later we land
    expect(landing.jumped).toBe(true);

    const bad = new MovementModel();
    bad.update(DT, { ...none, jumpPressed: true, jumpHeld: true }, false, 0, 200);
    for (let i = 0; i < 12; i++) bad.update(DT, { ...none, jumpHeld: true }, false, 0, 200); // 200 ms > 120 ms buffer
    expect(bad.update(DT, { ...none, jumpHeld: true }, true, 0, 0).jumped).toBe(false);
  });

  it('variable jump height: releasing the button cuts the rise and increases gravity', () => {
    const held = new MovementModel().update(DT, { ...none, jumpHeld: true }, false, 0, -300);
    const released = new MovementModel().update(DT, none, false, 0, -300);
    expect(held.vy).toBe(-300);
    expect(released.vy).toBe(PHYSICS.jumpCutVelocity);
    expect(released.gravityScale).toBeGreaterThan(held.gravityScale);
  });

  it('falling applies the extra descent gravity', () => {
    const o = new MovementModel().update(DT, none, false, 0, 100);
    expect(o.gravityScale).toBe(PHYSICS.fallGravityMultiplier);
  });

  it('forced hold (drum / stomp bounce) ignores the jump cut until the player starts falling', () => {
    const m = new MovementModel();
    m.forcedHold = true;
    expect(m.update(DT, none, false, 0, -400).vy).toBe(-400);
    expect(m.update(DT, none, false, 0, 50).gravityScale).toBe(PHYSICS.fallGravityMultiplier);
    expect(m.forcedHold).toBe(false);
  });

  it('chai raises top speed by 20% and does not snap down when it expires', () => {
    const m = new MovementModel();
    m.speedMultiplier = PHYSICS.chaiSpeedMultiplier;
    const fast = run(m, 90, { ...none, right: true }, true);
    expect(fast.vx).toBeCloseTo(PHYSICS.maxRunSpeed * 1.2, 4);
    m.speedMultiplier = 1;
    const after = m.update(DT, { ...none, right: true }, true, fast.vx, 0);
    expect(after.vx).toBeLessThan(fast.vx);
    expect(after.vx).toBeGreaterThan(fast.vx - 30); // eased, not snapped
  });
});

describe('double jump', () => {
  const press: MoveInput = { ...none, jumpPressed: true, jumpHeld: true };
  const held: MoveInput = { ...none, jumpHeld: true };

  /** ground jump, then 8 airborne frames (ground jump already used) */
  function airborne(m: MovementModel) {
    let o = m.update(DT, press, true, 0, 0);
    for (let i = 0; i < 8; i++) o = m.update(DT, held, false, o.vx, o.vy);
    return o;
  }

  it('a fresh press in mid-air fires exactly one extra jump with the (weaker) double-jump velocity', () => {
    const m = new MovementModel();
    const o = airborne(m);
    const d = m.update(DT, press, false, o.vx, o.vy);
    expect(d.doubleJumped).toBe(true);
    expect(d.jumped).toBe(false);
    expect(d.vy).toBe(PHYSICS.doubleJumpVelocity);
    expect(Math.abs(PHYSICS.doubleJumpVelocity)).toBeLessThan(Math.abs(PHYSICS.jumpVelocity));
    expect(m.jumpCount).toBe(2);
  });

  it('a third airborne press does nothing', () => {
    const m = new MovementModel();
    let o = airborne(m);
    o = m.update(DT, press, false, o.vx, o.vy);
    for (let i = 0; i < 6; i++) o = m.update(DT, held, false, o.vx, o.vy);
    const third = m.update(DT, press, false, o.vx, o.vy);
    expect(third.doubleJumped).toBe(false);
    expect(third.jumped).toBe(false);
    expect(third.vy).toBe(o.vy); // no new upward impulse
  });

  it('holding the button never chains jumps (only jumpPressed edges count)', () => {
    const m = new MovementModel();
    let o = airborne(m);
    let extra = 0;
    for (let i = 0; i < 120; i++) {
      o = m.update(DT, held, false, o.vx, o.vy);
      if (o.doubleJumped) extra++;
    }
    expect(extra).toBe(0);
  });

  it('landing resets the counter so the next sequence gets two jumps again', () => {
    const m = new MovementModel();
    const o = airborne(m);
    m.update(DT, press, false, o.vx, o.vy);
    expect(m.jumpCount).toBe(2);
    m.update(DT, none, true, 0, 0); // landed
    expect(m.jumpCount).toBe(0);
    const j = m.update(DT, press, true, 0, 0);
    expect(j.jumped).toBe(true);
    const o2 = m.update(DT, held, false, 0, j.vy);
    const d = m.update(DT, press, false, 0, o2.vy);
    expect(d.doubleJumped).toBe(true);
  });

  it('the frame the player is still leaving the ground (grounded flag stale, rising) does not reset the counter', () => {
    const m = new MovementModel();
    const j = m.update(DT, press, true, 0, 0);
    m.update(DT, held, true, 0, j.vy); // stale grounded=true but vy is strongly upward
    expect(m.jumpCount).toBe(1);
  });

  it('walking off a ledge leaves exactly one air jump (no free extra jump)', () => {
    const m = new MovementModel();
    m.update(DT, none, true, 100, 0);
    let o = { vx: 100, vy: 0 } as ReturnType<MovementModel['update']>;
    for (let i = 0; i < 12; i++) o = m.update(DT, none, false, o.vx, o.vy); // coyote (100 ms) long gone
    const a = m.update(DT, press, false, o.vx, o.vy);
    expect(a.doubleJumped).toBe(true);
    const b = m.update(DT, held, false, a.vx, a.vy);
    const c = m.update(DT, press, false, b.vx, b.vy);
    expect(c.doubleJumped).toBe(false);
  });

  it('a drum / stomp bounce counts as the first jump: one mid-air jump remains, not two', () => {
    const m = new MovementModel();
    m.consumeCoyote();
    let o = m.update(DT, none, false, 0, PHYSICS.stompBounce);
    const a = m.update(DT, press, false, o.vx, o.vy);
    expect(a.doubleJumped).toBe(true);
    o = m.update(DT, held, false, a.vx, a.vy);
    expect(m.update(DT, press, false, o.vx, o.vy).doubleJumped).toBe(false);
  });

  it('a press just before landing after the double jump is spent still buffers a ground jump', () => {
    const m = new MovementModel();
    let o = airborne(m);
    o = m.update(DT, press, false, o.vx, o.vy); // double jump
    o = m.update(DT, press, false, o.vx, 200); // early press while falling, no jumps left -> buffered
    expect(o.doubleJumped).toBe(false);
    const land = m.update(DT, held, true, 0, 0);
    expect(land.jumped).toBe(true);
  });

  it('the second jump keeps variable height (release cuts it short)', () => {
    const m = new MovementModel();
    let o = airborne(m);
    o = m.update(DT, press, false, o.vx, o.vy);
    const cut = m.update(DT, none, false, o.vx, o.vy);
    expect(cut.vy).toBe(PHYSICS.jumpCutVelocity);
  });
});

describe('double jump reach', () => {
  it('adds about one extra hop of height, far less than two full jumps', async () => {
    const { doubleJumpApex, simulateJump } = await import('../../src/game/physics/jumpMath');
    const first = simulateJump(0).apex;
    const total = doubleJumpApex();
    expect(total).toBeGreaterThan(first + 25);
    expect(total).toBeLessThan(first * 2 - 5);
  });

  it('cannot reach the Dappu-only reward platform without the drum (level-integrity guard)', async () => {
    const { doubleJumpApex } = await import('../../src/game/physics/jumpMath');
    const { world11, S } = await import('../../src/game/levels/world1-1');
    const pc1 = world11.platforms.find((p) => p.id === 'pC1')!;
    expect(S - pc1.y).toBeGreaterThan(doubleJumpApex() + 2);
  });
});
