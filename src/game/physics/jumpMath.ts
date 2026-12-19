import { PHYSICS, PLAYER_BODY } from '../config/constants';

export interface JumpResult {
  apex: number; // max height above take-off (px)
  airTime: number; // seconds until back at take-off height
  distance: number; // horizontal distance travelled by the body centre at constant speed
}

/**
 * Simulates a full-height jump (button held to the apex) using the exact gravity model of the player:
 * normal gravity while rising, `fallGravityMultiplier` while falling.
 */
export function simulateJump(speed: number, jumpV: number = PHYSICS.jumpVelocity, dt = 1 / 600): JumpResult {
  let y = 0;
  let vy = jumpV;
  let t = 0;
  let apex = 0;
  while (t < 5) {
    const g = PHYSICS.gravity * (vy > 0 ? PHYSICS.fallGravityMultiplier : 1);
    vy = Math.min(vy + g * dt, PHYSICS.maxFallSpeed);
    y += vy * dt; // y negative = up
    t += dt;
    apex = Math.min(apex, y);
    if (y >= 0 && vy > 0) break;
  }
  return { apex: -apex, airTime: t, distance: speed * t };
}

export interface ReachSummary {
  runSpeed: number;
  apexHeight: number;
  airTime: number;
  flatReach: number;
  /** Largest gap whose far edge can be cleared, counting the 16 px body overhang at take-off and landing. */
  maxGap: number;
  /** Extra clearance granted by coyote time. */
  coyoteBonus: number;
}

export function reachSummary(speed: number = PHYSICS.maxRunSpeed, jumpV: number = PHYSICS.jumpVelocity): ReachSummary {
  const j = simulateJump(speed, jumpV);
  const coyoteBonus = speed * (PHYSICS.coyoteMs / 1000);
  return {
    runSpeed: speed,
    apexHeight: j.apex,
    airTime: j.airTime,
    flatReach: j.distance,
    maxGap: j.distance + PLAYER_BODY.w,
    coyoteBonus,
  };
}

/** Bounce height when starting at `v` upward speed (drum / stomp bounce), button treated as held. */
export function bounceHeight(v: number): number {
  return (v * v) / (2 * PHYSICS.gravity);
}

/**
 * Total height gained by a ground jump followed by the best-timed double jump (taken at the apex of the first),
 * both held.  Used to document / test that the double jump adds reach without trivialising the level.
 */
export function doubleJumpApex(): number {
  const first = (PHYSICS.jumpVelocity * PHYSICS.jumpVelocity) / (2 * PHYSICS.gravity);
  const second = (PHYSICS.doubleJumpVelocity * PHYSICS.doubleJumpVelocity) / (2 * PHYSICS.gravity);
  return first + second;
}
