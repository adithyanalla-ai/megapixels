import { expect, test } from '@playwright/test';
import { HAVE_MP3S, S, audioDebug, inGame, killPlayer, openGame, snapshot, teleport } from './helpers';

// Chicken reaction, defeat-clip pool, ducking level, pause / restart behaviour.  Element + gain state only:
// headless Chrome cannot prove that anything is audible.

const A = (page: import('@playwright/test').Page, fn: string) =>
  page.evaluate((src) => new Function('a', `return (${src})`)((window as any).__MEGAPIXELS__.audio), fn);

async function stompFirstChicken(page: import('@playwright/test').Page) {
  await inGame(page, (s) => { s.chickens[0].speed = 0; s.chickens[0].arcade.setVelocityX(0); });
  const c = await inGame(page, (s) => ({ x: s.chickens[0].x }));
  await teleport(page, c.x, S - 60);
}

test.describe('chicken defeat reaction + defeat pool (original recordings)', () => {
  test.skip(!HAVE_MP3S, 'recordings are not present in this checkout');

  test('stomping a chicken plays chicken-defeat once, ducks the soundtrack to 15 %, then restores it without restarting', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().diag.position > 0.6, null, { timeout: 8000 });
    const before = await audioDebug(page);
    await stompFirstChicken(page);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().voicePlaying.includes('chickenDefeat'), null, { timeout: 3000 });
    const a = await audioDebug(page);
    expect(a.voicePlaying).toEqual(['chickenDefeat']);
    expect(a.playingTracks).toEqual(before.playingTracks); // the soundtrack keeps playing underneath
    expect(a.ducked).toBe(true);
    // the duck target is the 15 % soundtrack level: 0.15 / 0.4 of the normal gain
    await page.waitForTimeout(250);
    const g = await A(page, 'a.duck.gain.value');
    expect(g as number).toBeCloseTo(0.15 / 0.4, 1);
    // dialogue level is 90 %
    expect(await A(page, "a.voiceGains.get('chickenDefeat').gain.value")).toBeCloseTo(0.9, 2);
    // the score / stomp bounce are untouched
    expect((await snapshot(page)).enemies).toBe(1);
    // a second stomp while the clip speaks does not overlap or restart it
    const t1 = await A(page, "a.voiceEls.get('chickenDefeat').currentTime") as number;
    await A(page, 'a.enemyDefeated()');
    expect(await A(page, "a.debug().voicePlaying")).toEqual(['chickenDefeat']);
    expect(await A(page, "a.voiceEls.get('chickenDefeat').currentTime") as number).toBeGreaterThanOrEqual(t1);
    // it ends by itself (~6.7 s): duck released, soundtrack still the same single playlist, never paused or restarted
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().voicePlaying.length === 0, null, { timeout: 12000 });
    await page.waitForTimeout(600);
    const after = await audioDebug(page);
    expect(after.ducked).toBe(false);
    expect(after.playingTracks.length).toBe(1);
    expect(await A(page, 'a.duck.gain.value') as number).toBeGreaterThan(0.9);
  });

  test('a chicken that hurts the player never triggers the reaction', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(800);
    await inGame(page, (s) => { s.chickens[1].speed = 0; s.chickens[1].arcade.setVelocityX(0); });
    const c2 = await inGame(page, (s) => ({ x: s.chickens[1].x }));
    await teleport(page, c2.x - 30);
    await inGame(page, (s) => { s.inputCtl.override = { right: true }; });
    await page.waitForTimeout(900);
    await inGame(page, (s) => { s.inputCtl.override = null; });
    expect((await snapshot(page)).health).toBeLessThanOrEqual(2);
    expect((await audioDebug(page)).voicePlaying).not.toContain('chickenDefeat');
    expect((await audioDebug(page)).log.some((l) => l.includes('voice chickenDefeat'))).toBe(false);
  });

  test('player defeat cancels a speaking chicken reaction at once: one recording, music stopped, nothing left after the respawn', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(900);
    await A(page, 'a.enemyDefeated()');
    expect(await A(page, 'a.debug().voicePlaying')).toEqual(['chickenDefeat']);
    await killPlayer(page);
    await page.waitForTimeout(250);
    const a = await audioDebug(page);
    expect(a.voicePlaying.length).toBe(1);
    expect(['out1', 'out2', 'out3']).toContain(a.voicePlaying[0]); // the defeat replaced the reaction
    expect(a.playingTracks).toEqual([]);
    expect(await A(page, "a.voiceEls.get('chickenDefeat').paused")).toBe(true);
    // no new reaction while the defeat is on
    expect(await A(page, 'a.enemyDefeated()')).toBe(false);
    // skip: the defeat clip is cancelled and the respawn is clean
    await page.waitForTimeout(600);
    await page.keyboard.down('Space');
    await page.waitForTimeout(80);
    await page.keyboard.up('Space');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 2000 });
    await page.waitForTimeout(400);
    const b = await audioDebug(page);
    expect(b.voicePlaying).toEqual([]);
    expect(b.playingTracks.length).toBe(1);
  });

  test('defeats draw randomly from out-1 / out-2 / out-3 and never repeat the same recording back-to-back', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(600);
    const picks = await page.evaluate(() => {
      const a = (window as any).__MEGAPIXELS__.audio;
      const out: Array<{ slot: string; pose: number }> = [];
      for (let i = 0; i < 40; i++) out.push({ pose: a.pickDefeatVariant(), slot: a.defeatClip });
      return out;
    });
    for (let i = 1; i < picks.length; i++) {
      expect(picks[i].slot).not.toBe(picks[i - 1].slot);
      expect(picks[i].pose).not.toBe(picks[i - 1].pose); // the two existing poses alternate
    }
    expect(new Set(picks.map((p) => p.slot))).toEqual(new Set(['out1', 'out2', 'out3']));
  });

  test('every defeat clip is the right file: out-3 holds the pose for its real length (5.5 s) and a skip cancels it', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(700);
    await A(page, "(a.pendingDefeat = 'out3', a.pickDefeatVariant = () => 1, 0)"); // force out-3 for the next defeat
    await A(page, "(a.pendingDefeat = 'out3', 0)");
    await killPlayer(page);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().voicePlaying.length === 1, null, { timeout: 3000 });
    const slot = (await audioDebug(page)).voicePlaying[0];
    expect(slot).toBe('out3');
    const real = await A(page, "a.voiceEls.get('out3').duration") as number;
    expect(real).toBeGreaterThan(5.4);
    expect(real).toBeLessThan(5.7);
    expect(await A(page, 'a.defeatHoldMs()') as number).toBeGreaterThan(5700); // not cut off at the old 3.6 s limit
    expect((await snapshot(page)).mode).toBe('defeat');
    await page.waitForTimeout(4000);
    expect((await snapshot(page)).mode).toBe('defeat'); // still holding at 4 s: the clip is still playing
    await page.keyboard.down('Space');
    await page.waitForTimeout(80);
    await page.keyboard.up('Space');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 2000 });
    expect((await audioDebug(page)).voicePlaying).toEqual([]);
  });

  test('pause holds soundtrack AND a speaking reaction; resume continues both; restart clears the reaction', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(900);
    await A(page, 'a.enemyDefeated()');
    await page.waitForTimeout(400);
    await page.keyboard.press('KeyP');
    await page.waitForTimeout(400);
    const paused = await audioDebug(page);
    expect(paused.playingTracks).toEqual([]);
    expect(await A(page, "a.voiceEls.get('chickenDefeat').paused")).toBe(true);
    const t = await A(page, "a.voiceEls.get('chickenDefeat').currentTime") as number;
    await page.waitForTimeout(500);
    expect(await A(page, "a.voiceEls.get('chickenDefeat').currentTime") as number).toBeCloseTo(t, 1);
    await page.keyboard.press('KeyP');
    await page.waitForTimeout(700);
    expect(await A(page, "a.voiceEls.get('chickenDefeat').currentTime") as number).toBeGreaterThan(t);
    expect((await audioDebug(page)).playingTracks.length).toBe(1);
    await inGame(page, (s) => s.restartRun());
    await page.waitForFunction(() => !!(window as any).__MEGAPIXELS__.game.scene.getScene('Game')?.player);
    await page.waitForTimeout(500);
    const a = await audioDebug(page);
    expect(a.voicePlaying).toEqual([]);
    expect(a.ducked).toBe(false);
  });

  test('soundtrack playlist: the two tracks alternate (never two at once, never the same twice) with smooth fades', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().diag.position > 0.4, null, { timeout: 8000 });
    const first = (await audioDebug(page)).track;
    // jump to just before the end of the current track: it must hand over to the other one
    await A(page, "(() => { const e = a.musicEls.get(a.debug().track); e.currentTime = Math.max(0, e.duration - 0.6); })()");
    await page.waitForFunction((f) => { const d = (window as any).__MEGAPIXELS__.audio.debug(); return d.track && d.track !== f && d.playingTracks.length === 1; }, first, { timeout: 5000 });
    const second = await audioDebug(page);
    expect(second.track).not.toBe(first);
    expect(second.playingTracks).toEqual([second.track]);
    // the finished track was fully stopped
    expect(await A(page, `a.musicEls.get('${first}').paused`)).toBe(true);
    // fade envelope: start and end are faded, the middle is full volume
    const env = await page.evaluate(() => { const A = (window as any).__MEGAPIXELS__.audio.constructor; return [A.envelope(0, 6), A.envelope(0.175, 6), A.envelope(3, 6), A.envelope(5.825, 6), A.envelope(6, 6)]; });
    expect(env[0]).toBe(0); expect(env[1]).toBeCloseTo(0.5, 2); expect(env[2]).toBe(1); expect(env[3]).toBeCloseTo(0.5, 2); expect(env[4]).toBe(0);
  });
});
