import { expect, test } from '@playwright/test';
import { audioDebug, inGame, inUI, killPlayer, openGame, press, S, snapshot, teleport } from './helpers';

test.describe('game flow: checkpoint, lives, game over, restart, completion', () => {
  test('INTERVAL checkpoint activates; a pit death respawns there with the defeat animation and keeps progress', async ({ page }) => {
    await openGame(page);
    await teleport(page, 200);
    await page.waitForTimeout(500);
    const ticketsBefore = (await snapshot(page)).tickets;
    expect(ticketsBefore).toBeGreaterThan(0);
    await teleport(page, 3345);
    await page.waitForTimeout(300);
    expect((await snapshot(page)).checkpoint).toBe(true);
    // fall into the pit after the checkpoint
    await teleport(page, 4000 - 20, 320);
    await page.waitForTimeout(150);
    let sn = await snapshot(page);
    expect(sn.mode).toBe('defeat');
    expect(sn.lives).toBe(2);
    expect(['DEFEAT_01', 'DEFEAT_02']).toContain(sn.pstate);
    expect(Math.abs(sn.x - 3340)).toBeLessThan(2);
    // the pose is held until the (random) defeat clip ends: 1.5-5.8 s
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 8000 });
    await page.waitForTimeout(100);
    sn = await snapshot(page);
    expect(sn.mode).toBe('playing');
    expect(sn.health).toBe(3);
    expect(sn.invuln).toBeGreaterThan(0);
    expect(sn.tickets).toBeGreaterThanOrEqual(ticketsBefore);
    // collected tickets do not respawn when revisiting
    await teleport(page, 200);
    await page.waitForTimeout(300);
    expect((await snapshot(page)).tickets).toBe(sn.tickets);
  });

  test('death before the checkpoint respawns at the start; the two defeat variants alternate', async ({ page }) => {
    await openGame(page);
    await press(page, 'ArrowRight', 50); // first user interaction unlocks audio
    await teleport(page, 1000);
    await killPlayer(page);
    const v1 = await inGame(page, (s) => s.player.pstate);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 8000 });
    await page.waitForTimeout(150);
    expect(Math.abs((await snapshot(page)).x - 64)).toBeLessThan(3);
    await killPlayer(page);
    const v2 = await inGame(page, (s) => s.player.pstate);
    expect(new Set([v1, v2]).size).toBe(2);
    expect(['DEFEAT_01', 'DEFEAT_02']).toContain(v1);
  });

  test('three lives lost → Game Over overlay; Try Again restores the initial state exactly', async ({ page }) => {
    await openGame(page);
    await teleport(page, 250);
    await page.waitForTimeout(500);
    for (let i = 0; i < 3; i++) {
      await killPlayer(page);
      // the defeat pose is held until its clip has finished (1.5 s minimum, 4.5 s maximum)
      await page.waitForFunction((want) => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === want, i < 2 ? 'playing' : 'gameover', { timeout: 8000 });
      await page.waitForTimeout(150);
    }
    expect((await snapshot(page)).mode).toBe('gameover');
    expect(await inUI(page, (u) => u.overlay?.kind)).toBe('gameover');
    await page.keyboard.press('Enter'); // "TRY AGAIN" is pre-selected
    await page.waitForTimeout(1200);
    const sn = await snapshot(page);
    expect(sn).toMatchObject({ score: 0, tickets: 0, health: 3, lives: 3, mass: 0, mode: 'playing', checkpoint: false });
    expect(Math.abs(sn.x - 64)).toBeLessThan(3);
    expect(await inGame(page, (s) => s.state.collected.size + s.state.defeated.size + s.state.broken.size)).toBe(0);
    expect(await inGame(page, (s) => s.boxes.every((b: { used: boolean }) => !b.used))).toBe(true);
    expect(await inUI(page, (u) => u.overlay)).toBeNull();
  });

  test('R restarts the run at any time', async ({ page }) => {
    await openGame(page);
    await teleport(page, 250);
    await page.waitForTimeout(500);
    expect((await snapshot(page)).tickets).toBeGreaterThan(0);
    await page.keyboard.press('r');
    await page.waitForTimeout(1000);
    expect(await snapshot(page)).toMatchObject({ score: 0, tickets: 0, lives: 3 });
  });

  test('reaching the cinema completes World 1-1: BLOCKBUSTER screen, stats, persistence, no World 1-2', async ({ page }) => {
    await openGame(page);
    await teleport(page, 200);
    await page.waitForTimeout(400);
    await teleport(page, 6630);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('UI').overlay?.kind === 'complete', null, { timeout: 15000 });
    const texts = await inUI(page, (u) => u.overlay.objs.filter((o: any) => o.type === 'BitmapText').map((o: any) => o.text));
    expect(texts.join(' ')).toContain('BLOCKBUSTER');
    expect(texts.join(' ')).toContain('PLAY AGAIN');
    expect(texts.join(' ')).toContain('BACK TO MENU');
    expect(texts.join(' ')).not.toMatch(/1-2/);
    expect(await inGame(page, (s) => s.player.pstate)).toBe('CELEBRATION');
    const save = await page.evaluate(() => JSON.parse(localStorage.getItem('megapixels.save.v1') ?? '{}'));
    expect(save.completed['1-1']).toBe(true);
    expect(save.bestScore).toBeGreaterThan(0);
    await page.keyboard.press('Enter'); // PLAY AGAIN
    await page.waitForTimeout(1000);
    expect(await snapshot(page)).toMatchObject({ score: 0, lives: 3, mode: 'playing' });
  });
});

test.describe('pause, power-ups, mass mode', () => {
  test('P / Esc pause freezes the game and power-up timers; resume continues them', async ({ page }) => {
    await openGame(page);
    await inGame(page, (s) => s.powers.activate('chai'));
    await page.waitForTimeout(300);
    await page.keyboard.press('p');
    await page.waitForTimeout(200);
    expect(await inGame(page, (s) => s.scene.isPaused('Game'))).toBe(true);
    expect(await inUI(page, (u) => u.overlay?.kind)).toBe('pause');
    const left = await inGame(page, (s) => s.powers.remainingMs('chai'));
    const x = await inGame(page, (s) => s.player.x);
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(1200);
    await page.keyboard.up('ArrowRight');
    expect(await inGame(page, (s) => s.powers.remainingMs('chai'))).toBe(left);
    expect(await inGame(page, (s) => s.player.x)).toBe(x);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    expect(await inUI(page, (u) => u.overlay)).toBeNull();
    expect(await inGame(page, (s) => s.powers.remainingMs('chai'))).toBeLessThan(left);
  });

  test('chai: +20% speed for 6 s', async ({ page }) => {
    await openGame(page);
    const run = async () => {
      await teleport(page, 150);
      await page.waitForTimeout(150);
      await page.keyboard.down('ArrowRight');
      await page.waitForTimeout(450);
      const v = await inGame(page, (s) => s.player.arcade.velocity.x);
      await page.keyboard.up('ArrowRight');
      return v;
    };
    const normal = await run();
    await inGame(page, (s) => s.powers.activate('chai'));
    const fast = await run();
    expect(fast / normal).toBeGreaterThan(1.15);
    expect(fast / normal).toBeLessThan(1.25);
    expect(await inGame(page, (s) => s.powers.fraction('chai'))).toBeGreaterThan(0.8);
    await page.waitForTimeout(6200);
    expect(await inGame(page, (s) => s.powers.isActive('chai'))).toBe(false);
  });

  test('Mass meter fills (ticket +2, chicken +10, reel +20) and auto-activates 8 s invulnerable Mass Mode', async ({ page }) => {
    await openGame(page);
    await inGame(page, (s) => { s.state.addMass(98); s.state.collectTicket('test-extra'); });
    await page.waitForTimeout(200);
    const sn = await snapshot(page);
    expect(sn.massMode).toBe(true);
    expect(sn.mass).toBe(0); // meter resets when the mode starts
    // invulnerable: a chicken hit does nothing and defeats the chicken instead
    const cx = await inGame(page, (s) => s.chickens[0].x);
    await teleport(page, cx - 24);
    await inGame(page, (s) => { s.inputCtl.override = { right: true }; });
    await page.waitForTimeout(900);
    await inGame(page, (s) => { s.inputCtl.override = null; });
    const hit = await snapshot(page);
    expect(hit.health).toBe(3);
    expect(hit.enemies).toBe(1);
    const left = await inGame(page, (s) => s.powers.remainingMs('mass'));
    expect(left).toBeGreaterThan(5500);
    expect(left).toBeLessThan(8000);
  });

  test('mystery gift only ever gives beneficial rewards', async ({ page }) => {
    await openGame(page);
    const outcomes = await inGame(page, (s) => {
      const seen = new Set<string>();
      for (let i = 0; i < 40; i++) {
        const h0 = s.state.health;
        s.state.health = 2;
        const sc0 = s.state.score;
        const before = { chai: s.powers.isActive('chai') };
        s.openGift(s.player.x, s.player.y - 20);
        s.powers.clear();
        seen.add(`${s.state.health >= 2 ? 'ok' : 'BAD'}:${s.state.score >= sc0 ? 'ok' : 'BAD'}`);
        void h0; void before;
        s.state.health = 3;
      }
      return [...seen];
    });
    expect(outcomes).toEqual(['ok:ok']);
  });
});

test.describe('audio behaviour', () => {
  test('nothing plays before interaction; first key starts the soundtrack once; jumping/turning never restarts it', async ({ page }) => {
    await openGame(page);
    let a = await audioDebug(page);
    expect(a.unlocked).toBe(false);
    expect(a.musicPlaying).toBe(false);
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(1500);
    a = await audioDebug(page);
    expect(a.unlocked).toBe(true);
    expect(a.musicWanted).toBe(true);
    expect(a.musicPlaying || a.synthMusic).toBe(true);
    const t0 = a.musicTime;
    const runs0 = a.runToken;
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Space');
      await page.keyboard.up('ArrowRight');
      await page.keyboard.down('ArrowLeft');
      await page.waitForTimeout(250);
      await page.keyboard.up('ArrowLeft');
      await page.keyboard.down('ArrowRight');
    }
    await page.keyboard.up('ArrowRight');
    const b = await audioDebug(page);
    expect(b.runToken).toBe(runs0);
    expect(b.log.filter((l) => l.startsWith('newRun')).length).toBe(a.log.filter((l) => l.startsWith('newRun')).length);
    if (a.suppliedMusic) expect(b.musicTime).toBeGreaterThanOrEqual(t0); // never rewound
    expect(a.available).toHaveProperty('waaaaw');
  });

  test('the short running reaction only ducks the soundtrack (never pauses or restarts it) and switches to the song animation', async ({ page }) => {
    await openGame(page);
    await press(page, 'ArrowRight', 60);
    await page.waitForTimeout(1200);
    const before = await audioDebug(page);
    const started = await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.forceAltRun());
    expect(started).toBe(true);
    await page.waitForTimeout(150);
    let a = await audioDebug(page);
    expect(a.voice).toBe('altRun');
    expect(a.holds).not.toContain('voice'); // the soundtrack is never paused for it
    expect(a.ducked).toBe(true);
    expect(a.musicPlaying || a.synthMusic).toBe(true);
    if (before.suppliedMusic) expect(a.musicTime).toBeGreaterThanOrEqual(before.musicTime);
    expect(await inGame(page, (s) => s.player.songMode)).toBe(true);
    await inGame(page, (s) => { s.inputCtl.override = { right: true }; });
    await page.waitForTimeout(500);
    expect(await inGame(page, (s) => s.player.pstate)).toBe('SONG_RUNNING');
    await inGame(page, (s) => { s.inputCtl.override = null; });
    await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.cancelVoice());
    await page.waitForTimeout(150);
    a = await audioDebug(page);
    expect(a.holds).not.toContain('voice');
    expect(a.voice).toBeNull();
    expect(await inGame(page, (s) => s.player.songMode)).toBe(false);
    expect(a.musicPlaying || a.synthMusic).toBe(true);
  });

  test('a lost life interrupts the alternate clip (high priority) and the player is not forced to wait', async ({ page }) => {
    await openGame(page);
    await press(page, 'ArrowRight', 60);
    await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.forceAltRun());
    await page.waitForTimeout(100);
    await killPlayer(page);
    await page.waitForTimeout(150);
    const a = await audioDebug(page);
    expect(['out1', 'out2', 'out3']).toContain(a.voice);
    expect(a.holds).not.toContain('voice');
    // control returns once the defeat clip has finished (1.5 s minimum, <= 4.5 s): the final frame is held meanwhile
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 6000 });
    const sn = await snapshot(page);
    expect(sn.mode).toBe('playing');
    expect((await audioDebug(page)).holds).not.toContain('defeat');
  });

  test('missing Waaaaw recording degrades gracefully (chime + visual reaction, no errors)', async ({ page }) => {
    const errors = await openGame(page);
    await press(page, 'ArrowRight', 60);
    const a0 = await audioDebug(page);
    expect(a0.available.waaaaw).toBe(false);
    const ok = await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.special());
    expect(ok).toBe(true);
    await inGame(page, (s) => s.player.reactReward());
    await page.waitForTimeout(500);
    expect(await inGame(page, (s) => s.player.pstate)).toBe('REWARD_REACTION');
    expect(errors).toEqual([]);
  });

  test('M mutes and the preference persists across reloads', async ({ page }) => {
    await openGame(page);
    await press(page, 'm');
    expect((await audioDebug(page)).muted).toBe(true);
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__MEGAPIXELS__?.audio);
    expect((await audioDebug(page)).muted).toBe(true);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('megapixels.audio.v1') ?? '{}'));
    expect(saved.muted).toBe(true);
  });

  test('restart cancels stale audio: new run token, no leftover voice or holds', async ({ page }) => {
    await openGame(page);
    await press(page, 'ArrowRight', 60);
    await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.forceAltRun());
    const before = await audioDebug(page);
    await page.keyboard.press('r');
    await page.waitForTimeout(800);
    const after = await audioDebug(page);
    expect(after.runToken).toBeGreaterThan(before.runToken);
    expect(after.voice).toBeNull();
    expect(after.holds).toEqual([]);
    expect(await inGame(page, (s) => s.player.songMode)).toBe(false);
  });
});

test.describe('robustness', () => {
  test('resizing the window does not reset the run and keeps the aspect ratio', async ({ page }) => {
    await openGame(page);
    await teleport(page, 250);
    await page.waitForTimeout(500);
    const before = await snapshot(page);
    for (const [w, h] of [[800, 450], [1600, 900], [500, 900], [900, 500]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(300);
      const box = await page.locator('#game-parent canvas').boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width / box!.height).toBeCloseTo(16 / 9, 1);
      expect(box!.width).toBeLessThanOrEqual(w + 1);
    }
    const after = await snapshot(page);
    expect(after.score).toBe(before.score);
    expect(after.tickets).toBe(before.tickets);
    expect(after.lives).toBe(before.lives);
    expect(Math.abs(after.x - before.x)).toBeLessThan(5);
  });

  test('integer scaling on a 1920x1080 window', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await openGame(page);
    const box = await page.locator('#game-parent canvas').boundingBox();
    expect(box!.width).toBe(1920);
    expect(box!.height).toBe(1080);
    const css = await page.evaluate(() => getComputedStyle(document.querySelector('#game-parent canvas')!).imageRendering);
    expect(css).toMatch(/pixelated|crisp-edges/);
  });

  test('losing window focus releases held keys (no stuck movement)', async ({ page }) => {
    await openGame(page);
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(500);
    expect((await snapshot(page)).vx).toBeGreaterThan(100);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.waitForTimeout(700);
    expect((await snapshot(page)).vx).toBeLessThan(5);
    await page.keyboard.up('ArrowRight');
  });

  test('hiding the tab auto-pauses', async ({ page }) => {
    await openGame(page);
    await press(page, 'ArrowRight', 40);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(300);
    expect(await inUI(page, (u) => u.overlay?.kind)).toBe('pause');
    expect(await inGame(page, (s) => s.scene.isPaused('Game'))).toBe(true);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    });
  });

  test('menu → start → game works through the real UI', async ({ page }) => {
    const errors = await openGame(page, 'debug=1', 600);
    expect(await page.evaluate(() => (window as any).__MEGAPIXELS__.game.scene.isActive('Menu'))).toBe(true);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.isActive('Game'), null, { timeout: 5000 });
    await page.waitForTimeout(600);
    expect(await inGame(page, (s) => s.mode)).toBe('playing');
    expect((await audioDebug(page)).unlocked).toBe(true);
    expect(errors).toEqual([]);
    // exit to menu through the pause menu
    await page.keyboard.press('p');
    await page.waitForTimeout(300);
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.isActive('Menu'), null, { timeout: 5000 });
    expect(await page.evaluate(() => (window as any).__MEGAPIXELS__.game.scene.isActive('Game'))).toBe(false);
  });
});
void S;
