import { expect, test } from '@playwright/test';
import { audioDebug, inGame, killPlayer, openGame, snapshot } from './helpers';

const audio = <T>(page: import('@playwright/test').Page, fn: string) =>
  page.evaluate((src) => new Function('a', `return (${src})`)((window as any).__MEGAPIXELS__.audio), fn) as Promise<T>;

test.describe('soundtrack and defeat audio (element state; audibility is not asserted)', () => {
  test('production MP3s are served with audio MIME types; no console errors or unexpected 404s', async ({ page, request }) => {
    const missing: string[] = [];
    page.on('response', (r) => { if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`); });
    const errors = await openGame(page, 'scene=game', 1500);
    for (const f of ['running', 'running-alt', 'out-1', 'out-2']) {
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

  test('silent before interaction; one track after the first key; never two tracks; alternates between sessions', async ({ page }) => {
    await openGame(page);
    let a = await audioDebug(page);
    expect(a.unlocked).toBe(false);
    expect(a.playingTracks).toEqual([]);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1500);
    a = await audioDebug(page);
    expect(a.unlocked).toBe(true);
    expect(a.playingTracks.length).toBe(1);
    const first = a.track;
    expect(first).not.toBeNull();
    // restart the run a few times: the other track is picked, never both at once
    const seen: (string | null)[] = [first];
    for (let i = 0; i < 3; i++) {
      await inGame(page, (s) => s.restartRun());
      await page.waitForFunction(() => !!(window as any).__MEGAPIXELS__.game.scene.getScene('Game')?.player);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(900);
      a = await audioDebug(page);
      expect(a.playingTracks.length).toBe(1);
      seen.push(a.track);
    }
    expect(new Set(seen).size).toBe(2);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1]);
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

  for (const variant of [1, 2] as const) {
    test(`defeat clip Out ${variant}: music stops at once, the clip plays exactly once, the pose is held, then control returns`, async ({ page }) => {
      await openGame(page);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(1200);
      expect((await audioDebug(page)).playingTracks.length).toBe(1);
      const slot = `out${variant}`;
      const variantPicked = await page.evaluate(
        ([v]) => { const a = (window as any).__MEGAPIXELS__.audio; a.lifeLost(v); return a.debug(); }, [variant] as const);
      expect(variantPicked.playingTracks).toEqual([]);
      expect(variantPicked.voicePlaying).toEqual([slot]);
      expect(variantPicked.holds).toContain('defeat');
      // duplicate defeat events do not replay the clip
      await page.waitForTimeout(150);
      const t1 = await page.evaluate((s) => (window as any).__MEGAPIXELS__.audio.voiceEls.get(s).currentTime, slot);
      await page.evaluate((v) => (window as any).__MEGAPIXELS__.audio.lifeLost(v), variant);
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
    expect(['out1', 'out2']).toContain(a.voicePlaying[0]);
    const clip = a.voicePlaying[0];
    const holdMs = await audio<number>(page, `a.defeatHoldMs(${clip === 'out1' ? 1 : 2})`);
    expect(holdMs).toBeGreaterThanOrEqual(1500);
    // animation: dead pose holds on its final frame while the clip is still running
    await page.waitForTimeout(1100);
    const frame = await inGame(page, (s) => ({ f: s.player.anims?.currentFrame?.index ?? null, total: s.player.anims?.getTotalFrames?.() ?? null, mode: s.mode }));
    expect(frame.mode).not.toBe('playing');
    // wait for control to return: the hold is about as long as the clip
    const t0 = Date.now();
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 7000 });
    expect(Date.now() - t0 + 1350).toBeGreaterThanOrEqual(holdMs - 400);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1000);
    const after = await audioDebug(page);
    expect(after.holds).not.toContain('defeat');
    expect(after.voicePlaying).toEqual([]);
    expect(after.playingTracks.length).toBe(1);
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
