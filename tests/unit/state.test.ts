import { describe, expect, it } from 'vitest';
import { GameState } from '../../src/game/systems/GameState';
import { PowerUpSystem } from '../../src/game/systems/PowerUpSystem';
import { HEALTH, MASS, SCORE } from '../../src/game/config/constants';

describe('GameState', () => {
  it('starts with 3 hearts, 3 lives and nothing collected', () => {
    const s = new GameState();
    expect([s.health, s.lives, s.score, s.tickets, s.mass]).toEqual([3, 3, 0, 0, 0]);
  });

  it('tickets give 100 points + 2 mass once per unique id', () => {
    const s = new GameState();
    expect(s.collectTicket('a')).toBe(true);
    expect(s.collectTicket('a')).toBe(false);
    expect(s.score).toBe(SCORE.ticket);
    expect(s.tickets).toBe(1);
    expect(s.mass).toBe(MASS.ticket);
  });

  it('stomping a chicken gives 200 points + 10 mass, once per enemy id', () => {
    const s = new GameState();
    expect(s.defeatEnemy('k1')).toBe(true);
    expect(s.defeatEnemy('k1')).toBe(false);
    expect(s.score).toBe(SCORE.chickenStomp);
    expect(s.mass).toBe(MASS.chicken);
  });

  it('mass is capped at 100 and emits massFull exactly when it fills', () => {
    const s = new GameState();
    let full = 0;
    s.on('massFull', () => full++);
    s.addMass(95);
    s.addMass(20);
    s.addMass(20);
    expect(s.mass).toBe(MASS.max);
    expect(full).toBe(1);
  });

  it('damage removes hearts; the third hit reports death; heal is capped', () => {
    const s = new GameState();
    expect(s.damage()).toBe(false);
    expect(s.damage()).toBe(false);
    expect(s.heal()).toBe(true);
    expect(s.health).toBe(2);
    expect(s.heal()).toBe(true);
    expect(s.heal()).toBe(false);
    s.damage(); s.damage();
    expect(s.damage()).toBe(true);
    expect(s.health).toBe(0);
  });

  it('losing the last life reports game over; extra life adds one', () => {
    const s = new GameState();
    s.addLife();
    expect(s.lives).toBe(4);
    s.loseLife(); s.loseLife(); s.loseLife();
    expect(s.loseLife()).toBe(true);
    expect(s.lives).toBe(0);
  });

  it('a fresh GameState fully restores the initial state (restart)', () => {
    const s = new GameState();
    s.collectTicket('a'); s.defeatEnemy('k'); s.damage(); s.loseLife();
    const fresh = new GameState();
    expect(fresh.score + fresh.tickets + fresh.mass).toBe(0);
    expect([fresh.health, fresh.lives]).toEqual([HEALTH.max, HEALTH.startLives]);
    expect(fresh.collected.size + fresh.defeated.size).toBe(0);
  });
});

describe('PowerUpSystem', () => {
  it('chai lasts 6 s and mass 8 s, then emits end', () => {
    const p = new PowerUpSystem();
    const ended: string[] = [];
    p.on('end', ({ kind }) => ended.push(kind));
    p.activate('chai'); p.activate('mass');
    p.update(5900);
    expect(p.isActive('chai')).toBe(true);
    p.update(200);
    expect(p.isActive('chai')).toBe(false);
    expect(p.isActive('mass')).toBe(true);
    p.update(2000);
    expect(ended).toEqual(['chai', 'mass']);
  });

  it('re-collecting refreshes instead of stacking', () => {
    const p = new PowerUpSystem();
    p.activate('chai');
    p.update(4000);
    p.activate('chai');
    expect(p.remainingMs('chai')).toBe(6000);
  });

  it('timers only advance through update() so a paused game freezes them', () => {
    const p = new PowerUpSystem();
    p.activate('mass');
    p.update(3000);
    const left = p.remainingMs('mass');
    // (paused: no update calls happen)
    expect(p.remainingMs('mass')).toBe(left);
    expect(p.fraction('mass')).toBeCloseTo(left / 8000, 5);
  });

  it('clear() ends everything', () => {
    const p = new PowerUpSystem();
    p.activate('chai'); p.activate('mass');
    p.clear();
    expect(p.isActive('chai') || p.isActive('mass')).toBe(false);
  });
});
