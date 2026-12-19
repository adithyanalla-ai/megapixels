import { PRIORITY_RANK, type Priority, type VoiceSlot } from './audioConfig';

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
 *  - HIGH replaces HIGH (a new life-loss supersedes the previous one),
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
      const highReplacesHigh = priority === 'high' && cur.priority === 'high';
      if (!higher && !highReplacesHigh) return { allowed: false, reason: 'busy' };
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

/** Alternates between the two defeat recordings and never repeats one back-to-back when both are available. */
export class DefeatPicker {
  private last: 1 | 2 | null = null;
  constructor(private rand: () => number = Math.random) {}

  pick(available: { 1: boolean; 2: boolean } = { 1: true, 2: true }): 1 | 2 {
    let choice: 1 | 2;
    if (available[1] && available[2]) {
      choice = this.last === null ? (this.rand() < 0.5 ? 1 : 2) : this.last === 1 ? 2 : 1;
    } else if (available[1]) choice = 1;
    else if (available[2]) choice = 2;
    else choice = this.last === 1 ? 2 : 1; // no recordings: still alternate the animation
    this.last = choice;
    return choice;
  }
}

/** Counts *active* running time and says when the next alternate clip is due (25-40 s of active play). */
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
