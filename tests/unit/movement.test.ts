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
