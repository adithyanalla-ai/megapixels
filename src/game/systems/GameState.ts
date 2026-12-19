import { HEALTH, MASS, SCORE } from '../config/constants';
import { Emitter } from '../utils/emitter';

export interface StateEvents extends Record<string, unknown> {
  changed: undefined;
  ticket: { id: string; total: number };
  damage: { health: number };
  heal: { health: number };
  lifeLost: { lives: number; gameOver: boolean };
  lifeGained: { lives: number };
  massFull: undefined;
}

/**
 * Single source of truth for one run: score, tickets, health, lives and the Mass meter.
 * Health and lives are separate values; collected-object IDs make scoring idempotent.
 */
export class GameState extends Emitter<StateEvents> {
  score = 0;
  tickets = 0;
  health: number = HEALTH.max;
  readonly maxHealth: number = HEALTH.max;
  lives: number = HEALTH.startLives;
  mass = 0;
  enemiesDefeated = 0;
  elapsedMs = 0;
  readonly collected = new Set<string>();
  readonly defeated = new Set<string>();
  readonly broken = new Set<string>();

  private touch(): void {
    this.emit('changed', undefined);
  }

  tick(dtMs: number): void {
    this.elapsedMs += dtMs;
  }

  addScore(n: number): void {
    this.score += n;
    this.touch();
  }

  /** Returns false (and awards nothing) when this ticket id was already collected in this run. */
  collectTicket(id: string, points: number = SCORE.ticket, massGain: number = MASS.ticket): boolean {
    if (this.collected.has(id)) return false;
    this.collected.add(id);
    this.tickets += 1;
    this.score += points;
    this.emit('ticket', { id, total: this.tickets });
    this.addMass(massGain);
    return true;
  }

  /** Marks a one-off object (power-up, reel...) as collected. */
  collectOnce(id: string): boolean {
    if (this.collected.has(id)) return false;
    this.collected.add(id);
    return true;
  }

  defeatEnemy(id: string, points: number = SCORE.chickenStomp, massGain: number = MASS.chicken): boolean {
    if (this.defeated.has(id)) return false;
    this.defeated.add(id);
    this.enemiesDefeated += 1;
    this.score += points;
    this.addMass(massGain);
    this.touch();
    return true;
  }

  breakBlock(id: string, points: number = SCORE.clayBreak): boolean {
    if (this.broken.has(id)) return false;
    this.broken.add(id);
    this.score += points;
    this.touch();
    return true;
  }

  /** @returns true when this hit reduced health to zero */
  damage(): boolean {
    if (this.health <= 0) return false;
    this.health -= 1;
    this.emit('damage', { health: this.health });
    this.touch();
    return this.health <= 0;
  }

  heal(n = 1): boolean {
    if (this.health >= this.maxHealth) return false;
    this.health = Math.min(this.maxHealth, this.health + n);
    this.emit('heal', { health: this.health });
    this.touch();
    return true;
  }

  restoreHealth(): void {
    this.health = this.maxHealth;
    this.touch();
  }

  addLife(): void {
    this.lives += 1;
    this.emit('lifeGained', { lives: this.lives });
    this.touch();
  }

  /** @returns true when that was the last life (game over) */
  loseLife(): boolean {
    this.lives = Math.max(0, this.lives - 1);
    const gameOver = this.lives <= 0;
    this.emit('lifeLost', { lives: this.lives, gameOver });
    this.touch();
    return gameOver;
  }

  addMass(n: number): void {
    const before = this.mass;
    this.mass = Math.min(MASS.max, this.mass + n);
    if (before < MASS.max && this.mass >= MASS.max) this.emit('massFull', undefined);
    this.touch();
  }

  resetMass(): void {
    this.mass = 0;
    this.touch();
  }
}
