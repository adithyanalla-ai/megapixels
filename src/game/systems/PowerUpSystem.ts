import { POWER } from '../config/constants';
import { Emitter } from '../utils/emitter';

export type TimedPower = 'chai' | 'mass';

export interface PowerEvents extends Record<string, unknown> {
  start: { kind: TimedPower; ms: number };
  end: { kind: TimedPower };
}

/**
 * Central timer system for time-limited power-ups.  It only advances through `update(dt)`, and the game
 * scene only calls that while not paused, so timers freeze with the game.  Re-collecting an active
 * power-up refreshes (never stacks) its duration; chai and mass are independent of each other.
 */
export class PowerUpSystem extends Emitter<PowerEvents> {
  private remaining: Record<TimedPower, number> = { chai: 0, mass: 0 };
  private total: Record<TimedPower, number> = { chai: 0, mass: 0 };

  activate(kind: TimedPower, ms: number = kind === 'chai' ? POWER.chaiMs : POWER.massMs): void {
    this.remaining[kind] = ms;
    this.total[kind] = ms;
    this.emit('start', { kind, ms });
  }

  isActive(kind: TimedPower): boolean {
    return this.remaining[kind] > 0;
  }

  remainingMs(kind: TimedPower): number {
    return this.remaining[kind];
  }

  /** 0..1 fraction of the effect that is left (for HUD bars). */
  fraction(kind: TimedPower): number {
    return this.total[kind] > 0 ? this.remaining[kind] / this.total[kind] : 0;
  }

  update(dtMs: number): void {
    (['chai', 'mass'] as const).forEach((k) => {
      if (this.remaining[k] > 0) {
        this.remaining[k] = Math.max(0, this.remaining[k] - dtMs);
        if (this.remaining[k] === 0) this.emit('end', { kind: k });
      }
    });
  }

  clear(): void {
    (['chai', 'mass'] as const).forEach((k) => {
      const was = this.remaining[k] > 0;
      this.remaining[k] = 0;
      this.total[k] = 0;
      if (was) this.emit('end', { kind: k });
    });
  }
}
