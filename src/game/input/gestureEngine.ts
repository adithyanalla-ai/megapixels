/**
 * Pure (DOM-free, Phaser-free) touch-gesture recogniser.
 *
 * Coordinates are CSS pixels and timestamps are milliseconds, both supplied by the caller, so the whole thing is
 * deterministic and unit-testable.  The engine never moves the player: it only exposes the same kind of commands a
 * keyboard produces (left / right held, jump held + a jump edge counter, a "down" edge counter).
 *
 * Gesture vocabulary
 *  - drag horizontally past `moveThreshold`  -> run that way until the finger lifts (direction flips after a
 *    `reverseDeadZone` reversal)
 *  - quick, small tap                          -> one jump
 *  - upward swipe (also up-left / up-right)    -> one jump (diagonals also run); the jump stays held while the finger
 *                                                 stays down, up to `jumpHoldMaxMs`
 *  - downward swipe                            -> one "down" edge (secret tunnel)
 *  - a second finger tap / up-swipe            -> jump without disturbing the finger that owns the movement
 */
export interface GestureConfig {
  /** horizontal travel (px) before a drag starts moving the player */
  moveThreshold: number;
  /** travel against the current direction (px) before the direction flips */
  reverseDeadZone: number;
  /** upward travel (px) inside the swipe window that counts as a jump swipe */
  jumpThreshold: number;
  /** downward travel (px) inside the swipe window that counts as an interaction swipe */
  downThreshold: number;
  tapMaxMs: number;
  tapMaxMove: number;
  /** a swipe must complete within this many ms */
  swipeWindowMs: number;
  /** movement needs |dx| >= moveRatio * |dy| (measured from the touch-down point) */
  moveRatio: number;
  /** jump swipe needs up >= jumpRatio * |dx| (about 35 degrees above the horizontal) */
  jumpRatio: number;
  /** down swipe needs down >= downRatio * |dx| (mostly vertical) */
  downRatio: number;
  /** finger must travel back this far before the same finger can fire another jump / down swipe */
  rearmDistance: number;
  /**
   * Every jump gesture holds the jump input at least this long (so a flick is not a 1-pixel hop).  Measured on
   * World 1-1: 120 ms is marginal for the 64 px gaps, 140 ms clears them, so the floor sits a little above.
   */
  minJumpHoldMs: number;
  /** a tap holds the jump for (press duration + this), clamped to [minJumpHoldMs, tapHoldMaxMs]: a snappy tap is a
   *  short hop, a slightly longer tap a full-height jump (variable jump height without a second control) */
  tapHoldBonusMs: number;
  tapHoldMaxMs: number;
  /** a held-down finger keeps the jump input for at most this long */
  jumpHoldMaxMs: number;
}

export const DEFAULT_GESTURE_CONFIG: GestureConfig = {
  moveThreshold: 20,
  reverseDeadZone: 15,
  jumpThreshold: 28,
  downThreshold: 36,
  tapMaxMs: 200,
  tapMaxMove: 10,
  swipeWindowMs: 280,
  moveRatio: 0.6,
  jumpRatio: 0.7,
  downRatio: 1.4,
  rearmDistance: 16,
  minJumpHoldMs: 160,
  tapHoldBonusMs: 80,
  tapHoldMaxMs: 230,
  jumpHoldMaxMs: 350,
};

export interface GestureOutput {
  left: boolean;
  right: boolean;
  jumpHeld: boolean;
  /** increments once per discrete jump gesture */
  jumpSeq: number;
  /** increments once per discrete downward swipe */
  downSeq: number;
}

interface Sample { x: number; y: number; t: number }

interface Pointer {
  id: number;
  x0: number;
  y0: number;
  t0: number;
  x: number;
  y: number;
  trail: Sample[];
  maxTravel: number;
  /** this pointer started a run (even if the run later ended) -> never a tap */
  ranMovement: boolean;
  jumpArmed: boolean;
  downArmed: boolean;
  /** lowest/highest y since the last jump / down swipe, used to re-arm */
  minYSinceJump: number;
  maxYSinceDown: number;
  jumpAt: number;
  jumpFired: boolean;
  downFired: boolean;
}

export class GestureEngine {
  private pointers = new Map<number, Pointer>();
  private owner: number | null = null;
  private dir: -1 | 0 | 1 = 0;
  private extreme = 0;
  private jumpSeq = 0;
  private downSeq = 0;
  private holdUntil = 0;
  private scale = 1;

  constructor(readonly cfg: GestureConfig = DEFAULT_GESTURE_CONFIG) {}

  /** Multiplies every pixel threshold (small phones -> slightly smaller, tablets -> larger). */
  setScale(k: number): void {
    this.scale = Math.min(1.6, Math.max(0.7, k));
  }

  private px(v: number): number {
    return v * this.scale;
  }

  get activePointers(): number {
    return this.pointers.size;
  }

  has(id: number): boolean {
    return this.pointers.has(id);
  }

  pointerDown(id: number, x: number, y: number, t: number): void {
    this.pointers.set(id, {
      id, x0: x, y0: y, t0: t, x, y, trail: [{ x, y, t }], maxTravel: 0, ranMovement: false,
      jumpArmed: true, downArmed: true, minYSinceJump: y, maxYSinceDown: y, jumpAt: 0, jumpFired: false, downFired: false,
    });
  }

  pointerMove(id: number, x: number, y: number, t: number): void {
    const p = this.pointers.get(id);
    if (!p) return;
    p.x = x;
    p.y = y;
    p.maxTravel = Math.max(p.maxTravel, Math.hypot(x - p.x0, y - p.y0));
    p.trail.push({ x, y, t });
    while (p.trail.length > 1 && t - p.trail[0].t > this.cfg.swipeWindowMs) p.trail.shift();
    this.updateMovement(p, x, y);
    this.updateJump(p, x, y, t);
    this.updateDown(p, x, y, t);
  }

  pointerUp(id: number, x: number, y: number, t: number): void {
    const p = this.pointers.get(id);
    if (!p) return;
    // fold in the final position (up events often carry the last coordinates)
    if (x !== p.x || y !== p.y) this.pointerMove(id, x, y, t);
    const isTap = p.maxTravel <= this.px(this.cfg.tapMaxMove) && t - p.t0 <= this.cfg.tapMaxMs
      && !p.ranMovement && !p.jumpFired && !p.downFired;
    this.release(p);
    if (isTap) this.fireJump(t, null, Math.min(this.cfg.tapHoldMaxMs, Math.max(this.cfg.minJumpHoldMs, t - p.t0 + this.cfg.tapHoldBonusMs)));
    else if (p.jumpFired) this.holdUntil = Math.max(this.holdUntil, p.jumpAt + this.cfg.minJumpHoldMs);
  }

  /** pointercancel / lostpointercapture: the finger is gone, but a cancelled touch is never a tap. */
  pointerCancel(id: number): void {
    const p = this.pointers.get(id);
    if (p) this.release(p);
  }

  /** Drops every pointer and all held input (pause, blur, orientation change, restart, ...). */
  reset(): void {
    this.pointers.clear();
    this.owner = null;
    this.dir = 0;
    this.holdUntil = 0;
  }

  /** Current commands.  Time-dependent (jump hold expiry), so the caller passes "now". */
  sample(t: number): GestureOutput {
    let jumpHeld = t < this.holdUntil;
    if (!jumpHeld) {
      for (const p of this.pointers.values()) {
        if (!p.jumpFired) continue;
        const age = t - p.jumpAt;
        if (age < this.cfg.minJumpHoldMs || age < this.cfg.jumpHoldMaxMs) { jumpHeld = true; break; }
      }
    }
    return { left: this.dir < 0, right: this.dir > 0, jumpHeld, jumpSeq: this.jumpSeq, downSeq: this.downSeq };
  }

  // ------------------------------------------------------------------------------------ internals
  private release(p: Pointer): void {
    this.pointers.delete(p.id);
    if (this.owner === p.id) {
      this.owner = null;
      this.dir = 0; // the existing deceleration brings the player to a stop
    }
  }

  private fireJump(t: number, p: Pointer | null, tapHoldMs = this.cfg.minJumpHoldMs): void {
    this.jumpSeq++;
    if (p) {
      p.jumpFired = true;
      p.jumpAt = t;
      p.jumpArmed = false;
      p.minYSinceJump = p.y;
      p.trail = [{ x: p.x, y: p.y, t }];
    } else {
      // tap: no finger left to hold the button, so hold it for the minimum time
      this.holdUntil = Math.max(this.holdUntil, t + tapHoldMs);
    }
  }

  private updateMovement(p: Pointer, x: number, y: number): void {
    if (this.owner === p.id) {
      if (this.dir > 0) {
        this.extreme = Math.max(this.extreme, x);
        if (x < this.extreme - this.px(this.cfg.reverseDeadZone)) { this.dir = -1; this.extreme = x; }
      } else {
        this.extreme = Math.min(this.extreme, x);
        if (x > this.extreme + this.px(this.cfg.reverseDeadZone)) { this.dir = 1; this.extreme = x; }
      }
      return;
    }
    if (this.owner !== null) return; // another finger owns the run; this one may only jump / interact
    const dx = x - p.x0;
    const dy = y - p.y0;
    if (Math.abs(dx) >= this.px(this.cfg.moveThreshold) && Math.abs(dx) >= this.cfg.moveRatio * Math.abs(dy)) {
      this.owner = p.id;
      this.dir = dx > 0 ? 1 : -1;
      this.extreme = x;
      p.ranMovement = true;
    }
  }

  private updateJump(p: Pointer, x: number, y: number, t: number): void {
    if (!p.jumpArmed) {
      p.minYSinceJump = Math.min(p.minYSinceJump, y);
      if (y - p.minYSinceJump >= this.px(this.cfg.rearmDistance)) {
        p.jumpArmed = true;
        p.trail = [{ x, y, t }];
      }
      return;
    }
    const thr = this.px(this.cfg.jumpThreshold);
    for (const s of p.trail) {
      const up = s.y - y;
      if (up >= thr && up >= this.cfg.jumpRatio * Math.abs(x - s.x)) { this.fireJump(t, p); return; }
    }
  }

  private updateDown(p: Pointer, x: number, y: number, t: number): void {
    if (!p.downArmed) {
      p.maxYSinceDown = Math.max(p.maxYSinceDown, y);
      if (p.maxYSinceDown - y >= this.px(this.cfg.rearmDistance)) {
        p.downArmed = true;
        p.trail = [{ x, y, t }];
      }
      return;
    }
    const thr = this.px(this.cfg.downThreshold);
    for (const s of p.trail) {
      const down = y - s.y;
      if (down >= thr && down >= this.cfg.downRatio * Math.abs(x - s.x)) {
        this.downSeq++;
        p.downFired = true;
        p.downArmed = false;
        p.maxYSinceDown = y;
        p.trail = [{ x, y, t }];
        return;
      }
    }
  }
}
