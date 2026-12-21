import { existsSync } from 'node:fs';
import type { Page } from '@playwright/test';

/** The recordings are git-ignored until distribution rights are confirmed, so a fresh checkout has none. */
export const HAVE_MP3S = ['running', 'running-alt', 'out-1', 'out-2', 'running-unq-1', 'running-unq-2', 'out-3', 'chicken-defeat'].every((f) => existsSync(`public/assets/audio/${f}.mp3`));

 
export const S = 209; // walkable ground surface of World 1-1

export async function openGame(page: Page, query = 'scene=game', waitMs = 800): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  await page.goto(`/?debug=1&${query}`);
  await page.waitForFunction(() => !!(window as any).__MEGAPIXELS__?.game?.scene?.getScene('Boot'));
  if (query.includes('scene=game')) await page.waitForFunction(() => !!(window as any).__MEGAPIXELS__.game.scene.getScene('Game')?.player);
  await page.waitForTimeout(waitMs);
  return errors;
}

/** Evaluate against the live Game scene. */
export function inGame<T, A = undefined>(page: Page, fn: (scene: any, arg: A) => T, arg?: A): Promise<T> {
  return page.evaluate(
    ([src, a]) => {
      const scene = (window as any).__MEGAPIXELS__.game.scene.getScene('Game');
      return new Function('scene', 'arg', `return (${src})(scene, arg)`)(scene, a);
    },
    [fn.toString(), arg as unknown] as const,
  ) as Promise<T>;
}

export async function teleport(page: Page, x: number, y = S): Promise<void> {
  await inGame(page, (s, a: { x: number; y: number }) => {
    s.player.arcade.reset(a.x, a.y);
    s.player.setPosition(a.x, a.y);
    s.camCx = a.x + 40;
  }, { x, y });
}

export async function snapshot(page: Page) {
  return inGame(page, (s) => ({
    x: s.player.x, y: s.player.y, vx: s.player.arcade.velocity.x, vy: s.player.arcade.velocity.y,
    grounded: s.player.grounded, pstate: s.player.pstate, mode: s.mode,
    score: s.state.score, tickets: s.state.tickets, health: s.state.health, lives: s.state.lives, mass: s.state.mass,
    inBonus: s.inBonus, checkpoint: s.checkpointReached, enemies: s.state.enemiesDefeated,
    chai: s.powers.isActive('chai'), massMode: s.powers.isActive('mass'), invuln: s.player.invulnerableMs,
  }));
}

/**
 * Scripted "player": holds right, presses jump when the body centre passes `jumpAt`, keeps it held for `holdMs`,
 * and resolves when the player is grounded again (or died).
 */
export async function hop(page: Page, o: { startX: number; startY?: number; jumpAt: number; holdMs?: number; dir?: 1 | -1; maxMs?: number }) {
  await teleport(page, o.startX, o.startY ?? S);
  await page.waitForTimeout(120);
  return inGame(page, (s, a) => new Promise((resolve) => {
    const t0 = performance.now();
    let jumped = false;
    let jumpAt0 = 0;
    const lives0 = s.state.lives;
    s.inputCtl.override = () => {
      const now = performance.now();
      const o2: any = { right: a.dir !== -1, left: a.dir === -1 };
      const passed = a.dir === -1 ? s.player.x <= a.jumpAt : s.player.x >= a.jumpAt;
      if (!jumped && passed) { jumped = true; jumpAt0 = now; }
      if (jumped && now - jumpAt0 < a.holdMs) o2.jump = true;
      return o2;
    };
    const iv = setInterval(() => {
      const air = !s.player.grounded;
      const done = (jumped && !air && performance.now() - jumpAt0 > 250) || s.state.lives < lives0 || performance.now() - t0 > a.maxMs;
      if (done) {
        clearInterval(iv);
        s.inputCtl.override = null;
        resolve({ x: s.player.x, y: s.player.y, grounded: s.player.grounded, jumped, diedOrPit: s.state.lives < lives0, timeout: performance.now() - t0 > a.maxMs });
      }
    }, 16);
  }), { jumpAt: o.jumpAt, holdMs: o.holdMs ?? 700, dir: o.dir ?? 1, maxMs: o.maxMs ?? 4000 }) as unknown as Promise<{ x: number; y: number; grounded: boolean; jumped: boolean; diedOrPit: boolean; timeout: boolean }>;
}

export async function press(page: Page, key: string, ms = 80): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

export function inUI<T, A = undefined>(page: Page, fn: (ui: any, arg: A) => T, arg?: A): Promise<T> {
  return page.evaluate(
    ([src, a]) => {
      const ui = (window as any).__MEGAPIXELS__.game.scene.getScene('UI');
      return new Function('ui', 'arg', `return (${src})(ui, arg)`)(ui, a);
    },
    [fn.toString(), arg as unknown] as const,
  ) as Promise<T>;
}

export function audioDebug(page: Page) {
  return page.evaluate(() => (window as any).__MEGAPIXELS__.audio.debug()) as Promise<{
    unlocked: boolean; muted: boolean; runToken: number; musicWanted: boolean; holds: string[]; suppliedMusic: boolean; musicPlaying: boolean;
    musicTime: number; synthMusic: boolean; voice: string | null; available: Record<string, boolean>; log: string[];
    playingTracks: string[]; track: string | null; ducked: boolean; voicePlaying: string[];
    diag: { source: string; url: string | null; probeDone: boolean; loadStatus: string; playbackStatus: string; position: number; duration: number; loop: boolean | null; effectiveVolume: number; muted: boolean; elementMuted: boolean | null; synthFallbackActive: boolean; lastPlayRejection: string | null; lastError: { where: string; name: string; message: string } | null; contextState: string };
  }>;
}

/** Kill the player with `n` heart-losing hits (bypassing grace periods) so game flow can be tested quickly. */
export async function killPlayer(page: Page): Promise<void> {
  await inGame(page, (s) => {
    s.player.invulnerableMs = 0;
    s.powers.clear();
    s.state.health = 1;
    s.takeDamage(s.player.x + 20);
  });
}
