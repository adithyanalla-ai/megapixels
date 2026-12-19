import { PHYSICS } from '../config/constants';

export interface MoveInput {
  left: boolean;
  right: boolean;
  /** true only on the frame the jump input went down */
  jumpPressed: boolean;
  jumpHeld: boolean;
}

export interface MoveOutput {
  vx: number;
  vy: number;
  /** multiplier applied on top of base gravity this frame */
  gravityScale: number;
  jumped: boolean;
  /** true on the frame the mid-air (second) jump fired */
  doubleJumped: boolean;
  landed: boolean;
}

/**
 * Pure movement/jump logic (no Phaser): horizontal acceleration, coyote time, jump buffering and variable
 * jump height.  `PlayerSprite` feeds it the physics body state every frame and applies the result.
 */
export class MovementModel {
  private coyote = 0;
  private buffer = 0;
  private wasGrounded = false;
  /** jumps spent since the last landing (ground jump = 1, double jump = 2) */
  private jumpsUsed = 0;
  /** while true the jump-cut is ignored (drum bounce / stomp bounce rise to full height) */
  forcedHold = false;
  speedMultiplier = 1;

  reset(): void {
    this.coyote = 0;
    this.buffer = 0;
    this.wasGrounded = false;
    this.jumpsUsed = 0;
    this.forcedHold = false;
  }

  get jumpCount(): number {
    return this.jumpsUsed;
  }

  update(dt: number, input: MoveInput, grounded: boolean, vx: number, vy: number): MoveOutput {
    const p = PHYSICS;
    const maxSpeed = p.maxRunSpeed * this.speedMultiplier;
    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);

    // ---- timers -------------------------------------------------------------------------------
    const landed = grounded && !this.wasGrounded && vy >= 0;
    this.coyote = grounded ? p.coyoteMs / 1000 : Math.max(0, this.coyote - dt);
    this.buffer = input.jumpPressed ? p.jumpBufferMs / 1000 : Math.max(0, this.buffer - dt);
    this.wasGrounded = grounded;
    // The jump counter resets on a real landing only (not on the frame we are still leaving the ground).
    if (grounded && vy >= -1) this.jumpsUsed = 0;
    // Walking off a ledge spends the ground jump once the coyote window has closed: one air jump remains.
    if (!grounded && this.coyote <= 0 && this.jumpsUsed === 0) this.jumpsUsed = 1;

    // ---- horizontal ---------------------------------------------------------------------------
    let nvx = vx;
    if (dir !== 0) {
      const turning = Math.sign(vx) !== 0 && Math.sign(vx) !== dir;
      const acc = grounded ? (turning ? p.groundTurn : p.groundAccel) : p.airAccel;
      nvx += dir * acc * dt;
      if (Math.abs(nvx) > maxSpeed) {
        // Never snap down from a boosted speed (e.g. chai expiring) — decelerate toward the cap instead.
        nvx = Math.sign(nvx) * Math.max(maxSpeed, Math.abs(vx) - p.groundDecel * dt);
      }
    } else {
      const dec = (grounded ? p.groundDecel : p.airDecel) * dt;
      nvx = Math.abs(nvx) <= dec ? 0 : nvx - Math.sign(nvx) * dec;
    }

    // ---- jump ---------------------------------------------------------------------------------
    let nvy = vy;
    let jumped = false;
    let doubleJumped = false;
    if (this.buffer > 0 && this.coyote > 0) {
      nvy = p.jumpVelocity;
      jumped = true;
      this.jumpsUsed = 1;
      this.buffer = 0;
      this.coyote = 0;
      this.forcedHold = false;
    } else if (input.jumpPressed && !grounded && this.jumpsUsed < p.maxJumps) {
      // Mid-air jump: fresh presses only (jumpPressed is an edge), so holding the button can never chain jumps.
      nvy = p.doubleJumpVelocity;
      doubleJumped = true;
      this.jumpsUsed = p.maxJumps;
      this.buffer = 0;
      this.forcedHold = false;
    }

    // ---- variable height / gravity ------------------------------------------------------------
    let gravityScale = 1;
    const held = input.jumpHeld || this.forcedHold;
    if (nvy < 0) {
      if (!held) {
        if (nvy < p.jumpCutVelocity) nvy = p.jumpCutVelocity;
        gravityScale = p.releaseGravityMultiplier;
      }
    } else if (nvy > 0) {
      gravityScale = p.fallGravityMultiplier;
      this.forcedHold = false;
    }
    return { vx: nvx, vy: nvy, gravityScale, jumped, doubleJumped, landed };
  }

  /**
   * Consume the coyote window (e.g. after a drum / stomp bounce) so the player can't also ground-jump mid-air.
   * A bounce counts as the first jump: exactly one mid-air jump is still available afterwards.
   */
  consumeCoyote(): void {
    this.coyote = 0;
    this.jumpsUsed = 1;
  }
}
