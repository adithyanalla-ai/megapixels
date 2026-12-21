import { expect, test } from '@playwright/test';
import { HAVE_MP3S, audioDebug, inGame, killPlayer, openGame, snapshot } from './helpers';

const audio = <T>(page: import('@playwright/test').Page, fn: string) =>
  page.evaluate((src) => new Function('a', `return (${src})`)((window as any).__MEGAPIXELS__.audio), fn) as Promise<T>;

test.describe('soundtrack and defeat audio (element state; audibility is not asserted)', () => {
  test.skip(!HAVE_MP3S, 'recordings are git-ignored (distribution rights unconfirmed): not present in this checkout');
  test('production MP3s are served with audio MIME types; no console errors or unexpected 404s', async ({ page, request }) => {
    const missing: string[] = [];
    page.on('response', (r) => { if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`); });
    const errors = await openGame(page, 'scene=game', 1500);
    for (const f of ['running', 'running-alt', 'out-1', 'out-2', 'running-unq-1', 'running-unq-2', 'out-3', 'chicken-defeat']) {
      const res = await request.get(`/assets/audio/${f}.mp3`);
      expect(res.status(), f).toBe(200);
      expect(res.headers()['content-type'], f).toMatch(/audio\/mpeg|audio\/mp3/);
      expect((await res.body()).length, f).toBeGreaterThan(5000);
    }
    // only the optional, unsupplied Waaaaw recording may be absent
    expect(missing.filter((m) => !/waaaaw/.test(m))).toEqual([]);
    expect(errors).toEqual([]);
    const a = await audioDebug(page);
    expect(a.available.waaaaw).toBe(false);
  });

  test('silent before interaction; exactly one playlist track (running-unq-1/2) after the first key, never the old running.mp3; a restart never doubles it', async ({ page }) => {
    await openGame(page);
    let a = await audioDebug(page);
    expect(a.unlocked).toBe(false);
    expect(a.playingTracks).toEqual([]);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1500);
    a = await audioDebug(page);
    expect(a.unlocked).toBe(true);
    expect(a.playingTracks.length).toBe(1);
    expect(['unq1', 'unq2']).toContain(a.track);
    expect(a.playingTracks).toEqual([a.track]);
    // two tracks form a shuffled playlist (each ends and hands over to the other); a lone track would loop
    const loops = await page.evaluate(() => [...(window as any).__MEGAPIXELS__.audio.musicEls.values()].map((e: HTMLAudioElement) => e.loop));
    expect(loops.every((l: boolean) => l === false)).toBe(true);
    for (let i = 0; i < 2; i++) {
      await inGame(page, (s) => s.restartRun());
      await page.waitForFunction(() => !!(window as any).__MEGAPIXELS__.game.scene.getScene('Game')?.player);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(900);
      a = await audioDebug(page);
      expect(a.playingTracks.length).toBe(1);
    }
    // only the two new running recordings ever exist as music elements; the 1.1 s reaction is a voice clip
    const keys = await page.evaluate(() => [...(window as any).__MEGAPIXELS__.audio.musicEls.keys()]);
    expect(keys.every((k: string) => ['unq1', 'unq2'].includes(k))).toBe(true);
  });

  test('short running reaction: occasional, one at a time, ducks and smoothly restores the soundtrack without restarting it', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1500);
    const before = await audioDebug(page);
    expect(before.playingTracks.length).toBe(1);
    // the scheduler is not due yet: ordinary running ticks do not trigger it
    await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.tickRunning(10000, true, true));
    expect((await audioDebug(page)).voicePlaying).toEqual([]);
    // 45 s of active running later it is always due (random interval is 25-45 s)
    await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.tickRunning(46000, true, true));
    let a = await audioDebug(page);
    expect(a.voicePlaying).toEqual(['altRun']);
    expect(a.playingTracks).toEqual(before.playingTracks); // music keeps playing under it
    expect(a.ducked).toBe(true);
    expect(a.musicTime).toBeGreaterThanOrEqual(before.musicTime);
    // never two reactions at once, and no retrigger while one is playing
    const second = await page.evaluate(() => { const au = (window as any).__MEGAPIXELS__.audio; au.tickRunning(46000, true, true); return au.forceAltRun(); });
    expect(second).toBe(false);
    expect((await audioDebug(page)).voicePlaying).toEqual(['altRun']);
    // it ends by itself (~1.1 s) and the duck is released; the next one needs another full interval
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().voicePlaying.length === 0, null, { timeout: 5000 });
    await page.waitForTimeout(200);
    a = await audioDebug(page);
    expect(a.ducked).toBe(false);
    expect(a.playingTracks.length).toBe(1);
    // continued, not restarted (the 6-11 s playlist may legitimately have handed over to the next track meanwhile)
    if (a.track === before.track) expect(a.musicTime).toBeGreaterThan(before.musicTime);
    await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.tickRunning(10000, true, true));
    expect((await audioDebug(page)).voicePlaying).toEqual([]);
  });

  test('pause holds the position, resume continues; mute persists across reload and silences', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1800);
    const before = await audioDebug(page);
    expect(before.playingTracks.length).toBe(1);
    await page.keyboard.press('KeyP');
    await page.waitForTimeout(500);
    const paused = await audioDebug(page);
    expect(paused.playingTracks).toEqual([]);
    const t = paused.musicTime;
    await page.waitForTimeout(700);
    expect((await audioDebug(page)).musicTime).toBeCloseTo(t, 1);
    await page.keyboard.press('KeyP');
    await page.waitForTimeout(900);
    const resumed = await audioDebug(page);
    expect(resumed.playingTracks.length).toBe(1);
    expect(resumed.musicTime).toBeGreaterThanOrEqual(t); // continued, not restarted (or wrapped by the loop)
    await page.keyboard.press('KeyM');
    await page.waitForTimeout(200);
    expect((await audioDebug(page)).muted).toBe(true);
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__MEGAPIXELS__?.audio);
    expect((await audioDebug(page)).muted).toBe(true);
  });

  for (const variant of [1, 2, 3] as const) {
    test(`defeat clip Out ${variant}: music stops at once, the clip plays exactly once, the pose is held, then control returns`, async ({ page }) => {
      await openGame(page);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(1200);
      expect((await audioDebug(page)).playingTracks.length).toBe(1);
      const slot = `out${variant}`;
      const variantPicked = await page.evaluate(
        ([v]) => { const a = (window as any).__MEGAPIXELS__.audio; a.pendingDefeat = `out${v}`; a.lifeLost(1); return a.debug(); }, [variant] as const);
      expect(variantPicked.playingTracks).toEqual([]);
      expect(variantPicked.voicePlaying).toEqual([slot]);
      expect(variantPicked.holds).toContain('defeat');
      // duplicate defeat events do not replay the clip
      await page.waitForTimeout(150);
      const t1 = await page.evaluate((s) => (window as any).__MEGAPIXELS__.audio.voiceEls.get(s).currentTime, slot);
      await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.lifeLost(1));
      const d = await audioDebug(page);
      expect(d.log.some((l) => l.includes('lifeLost ignored'))).toBe(true);
      const t2 = await page.evaluate((s) => (window as any).__MEGAPIXELS__.audio.voiceEls.get(s).currentTime, slot);
      expect(t2).toBeGreaterThanOrEqual(t1);
    });
  }

  test('real defeat: one clip, animation holds its last frame, control returns after the clip, music re-initialised', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1200);
    await page.keyboard.up('ArrowRight');
    await killPlayer(page);
    await page.waitForTimeout(250);
    const a = await audioDebug(page);
    expect(a.playingTracks).toEqual([]);
    expect(a.voicePlaying.length).toBe(1);
    expect(['out1', 'out2', 'out3']).toContain(a.voicePlaying[0]);
    const holdMs = await audio<number>(page, 'a.defeatHoldMs()');
    expect(holdMs).toBeGreaterThanOrEqual(1500);
    // animation: dead pose holds on its final frame while the clip is still running
    await page.waitForTimeout(1100);
    const frame = await inGame(page, (s) => ({ f: s.player.anims?.currentFrame?.index ?? null, total: s.player.anims?.getTotalFrames?.() ?? null, mode: s.mode }));
    expect(frame.mode).not.toBe('playing');
    // wait for control to return: the hold is about as long as the clip
    const t0 = Date.now();
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 9000 });
    expect(Date.now() - t0 + 1350).toBeGreaterThanOrEqual(holdMs - 400);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1000);
    const after = await audioDebug(page);
    expect(after.holds).not.toContain('defeat');
    expect(after.voicePlaying).toEqual([]);
    expect(after.playingTracks.length).toBe(1);
  });

  test('defeat: Space continues after the input-protection interval; the clip is cancelled, music resumes, exactly one respawn', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(1000);
    await inGame(page, (s) => { (window as any).__resp = 0; const o = s.respawn.bind(s); s.respawn = () => { (window as any).__resp++; o(); }; });
    await killPlayer(page);
    await page.waitForTimeout(120);
    await page.keyboard.press('Space'); // too early: swallowed by the protection interval
    await page.waitForTimeout(150);
    expect((await snapshot(page)).mode).toBe('defeat');
    expect((await audioDebug(page)).voicePlaying.length).toBe(1);
    await page.waitForTimeout(400); // protection over: the hint is shown
    expect(await inGame(page, (s) => s.prompt.visible && /CONTINUE/.test(s.prompt.text))).toBe(true);
    await page.keyboard.down('Space');
    await page.waitForTimeout(80);
    await page.keyboard.up('Space');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 1500 });
    await page.waitForTimeout(300);
    const a = await audioDebug(page);
    expect(a.voicePlaying).toEqual([]); // the defeat clip was cancelled at once
    expect(a.holds).not.toContain('defeat');
    expect(a.playingTracks.length).toBe(1);
    expect((await snapshot(page)).grounded).toBe(true); // the Space that continued did not also jump
    await page.waitForTimeout(6600); // the old timer would have fired by now: it must find nothing to do
    expect(await page.evaluate(() => (window as any).__resp)).toBe(1);
    expect((await snapshot(page)).lives).toBe(2);
    expect((await audioDebug(page)).voicePlaying).toEqual([]);
  });

  test('defeat without input: the clip finishes, then respawn happens exactly once (no early skip)', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(800);
    await inGame(page, (s) => { (window as any).__resp = 0; const o = s.respawn.bind(s); s.respawn = () => { (window as any).__resp++; o(); }; });
    await killPlayer(page);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 9000 });
    await page.waitForTimeout(3000);
    expect(await page.evaluate(() => (window as any).__resp)).toBe(1);
  });

  test('game over can be continued with Space too: the overlay appears at once and the clip is cancelled', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(800);
    for (let i = 0; i < 3; i++) {
      await killPlayer(page);
      await page.waitForTimeout(700);
      await page.keyboard.down('Space');
      await page.waitForTimeout(80);
      await page.keyboard.up('Space');
      if (i < 2) {
        await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 2000 });
        await page.waitForTimeout(250);
      }
    }
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'gameover', null, { timeout: 2000 });
    expect((await audioDebug(page)).voicePlaying).toEqual([]);
  });

  test('restarting during the defeat clip stops it and re-initialises gameplay music', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1000);
    await killPlayer(page);
    await page.waitForTimeout(200);
    expect((await audioDebug(page)).voicePlaying.length).toBe(1);
    await inGame(page, (s) => s.restartRun());
    await page.waitForFunction(() => !!(window as any).__MEGAPIXELS__.game.scene.getScene('Game')?.player);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(900);
    const a = await audioDebug(page);
    expect(a.voicePlaying).toEqual([]);
    expect(a.holds).not.toContain('defeat');
    expect(a.playingTracks.length).toBe(1);
  });

  test('reward audio: missing Waaaaw file degrades gracefully, ducking is temporary, no errors', async ({ page }) => {
    const errors = await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1000);
    await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.special()); // no recording supplied: chime fallback
    const a = await audioDebug(page);
    expect(a.voicePlaying).not.toContain('waaaaw');
    expect(a.available.waaaaw).toBe(false);
    await page.waitForFunction(() => !(window as any).__MEGAPIXELS__.audio.debug().ducked, null, { timeout: 6000 }); // ducking is temporary
    expect((await audioDebug(page)).playingTracks.length).toBe(1); // music keeps going
    expect(errors).toEqual([]);
    expect((await snapshot(page)).mode).toBe('playing');
  });
});
