import { DEFEAT_SLOTS, PRIORITY_RANK, type DefeatSlot, type Priority, type VoiceSlot } from './audioConfig';

export interface VoiceClaim {
  id: number;
  slot: VoiceSlot;
  priority: Priority;
}

export type ArbiterDecision =
  | { allowed: true; interrupt: VoiceClaim | null; claim: VoiceClaim }
  | { allowed: false; reason: 'busy' | 'cooldown' };

/**
 * Decides which spoken/meme clip may play.  Only ONE voice clip is ever audible:
 *  - a strictly higher priority interrupts the current clip,
 *  - a new defeat replaces the previous defeat,
 *  - anything else waits.
 * Pure (time is injected) so the rules are unit tested.
 */
export class VoiceArbiter {
  private current: VoiceClaim | null = null;
  private nextId = 1;
  private lastPlayed = new Map<VoiceSlot, number>();

  get active(): VoiceClaim | null {
    return this.current;
  }

  request(slot: VoiceSlot, priority: Priority, nowMs: number, cooldownMs = 0): ArbiterDecision {
    const last = this.lastPlayed.get(slot);
    if (cooldownMs > 0 && last !== undefined && nowMs - last < cooldownMs) return { allowed: false, reason: 'cooldown' };
    const cur = this.current;
    if (cur) {
      const higher = PRIORITY_RANK[priority] > PRIORITY_RANK[cur.priority];
      const defeatReplacesDefeat = priority === 'defeat' && cur.priority === 'defeat';
      if (!higher && !defeatReplacesDefeat) return { allowed: false, reason: 'busy' };
    }
    const claim: VoiceClaim = { id: this.nextId++, slot, priority };
    this.current = claim;
    this.lastPlayed.set(slot, nowMs);
    return { allowed: true, interrupt: cur, claim };
  }

  /** Returns true if `id` was the active claim (stale callbacks return false and must do nothing). */
  release(id: number): boolean {
    if (this.current?.id === id) {
      this.current = null;
      return true;
    }
    return false;
  }

  clear(): void {
    this.current = null;
  }
}

/**
 * Picks the defeat recording: random among the available ones, never the same clip twice in a row (when there is a choice).
 * The two existing defeat poses (DEFEAT_01 / DEFEAT_02) alternate strictly, whichever recording is drawn.
 */
export class DefeatPicker {
  private last: DefeatSlot | null = null;
  private lastVariant: 1 | 2 | null = null;
  constructor(private rand: () => number = Math.random) {}

  pick(available: Record<DefeatSlot, boolean> = { out1: true, out2: true, out3: true }): { slot: DefeatSlot; variant: 1 | 2 } {
    const pool = DEFEAT_SLOTS.filter((s) => available[s]);
    const candidates = pool.length === 0 ? [...DEFEAT_SLOTS] : pool;
    const fresh = candidates.filter((s) => s !== this.last);
    const from = fresh.length ? fresh : candidates;
    const slot = from[Math.min(from.length - 1, Math.floor(this.rand() * from.length))];
    const variant: 1 | 2 = this.lastVariant === 1 ? 2 : 1;
    this.last = slot;
    this.lastVariant = variant;
    return { slot, variant };
  }
}

/** Plays the background tracks in a random order, never the same track twice in a row (when there is a choice). */
export class TrackShuffler<T extends string> {
  private last: T | null = null;
  constructor(private rand: () => number = Math.random) {}

  next(available: T[]): T | null {
    if (!available.length) return null;
    const fresh = available.filter((t) => t !== this.last);
    const from = fresh.length ? fresh : available;
    const t = from[Math.min(from.length - 1, Math.floor(this.rand() * from.length))];
    this.last = t;
    return t;
  }

  /** Forget the last pick (new session): the first track of the session may be any available one. */
  forget(): void {
    this.last = null;
  }

  get previous(): T | null {
    return this.last;
  }
}

/** Counts *active* running time and says when the next alternate clip is due (25-45 s of active play). */
export class AltRunScheduler {
  private acc = 0;
  private due: number;
  constructor(private range: [number, number], private rand: () => number = Math.random) {
    this.due = this.roll();
  }

  private roll(): number {
    return (this.range[0] + this.rand() * (this.range[1] - this.range[0])) * 1000;
  }

  /** @returns true when a clip should start now */
  tick(dtMs: number, activeRunning: boolean): boolean {
    if (!activeRunning) return false;
    this.acc += dtMs;
    return this.acc >= this.due;
  }

  reset(): void {
    this.acc = 0;
    this.due = this.roll();
  }
}
