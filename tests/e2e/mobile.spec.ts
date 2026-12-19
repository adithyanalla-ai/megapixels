import { expect, test, type Page } from '@playwright/test';
import { S, inGame, inUI, killPlayer, openGame, snapshot, teleport } from './helpers';
import { Fingers, installJumpRecorder, jumpRec, logicalToScreen, surface } from './touchHelpers';

const hub = (page: Page, fn: string) => page.evaluate((f) => new Function('h', `return h.${f}`)((window as any).__MEGAPIXELS__.hub), fn);

/** A comfortable, HUD-free place to put a thumb on the gameplay surface. */
async function thumb(page: Page, dx = 0, dy = 0): Promise<[number, number]> {
  const s = await surface(page);
  return [s.vw * 0.35 + dx, s.cy + s.ch * 0.15 + dy];
}

test.describe('gesture controls (default mobile scheme)', () => {
  let f: Fingers;
  test.beforeEach(async ({ page }) => {
    await openGame(page, 'scene=game&touch=1');
    f = await Fingers.attach(page);
    await installJumpRecorder(page);
  });

  test('default gameplay has no on-screen buttons, and the canvas uses the full screen', async ({ page }, info) => {
    await expect(page.locator('#touch-layer')).toHaveCount(0);
    await expect(page.locator('.tbtn')).toHaveCount(0);
    const s = await surface(page);
    expect(s.cw).toBeLessThanOrEqual(s.vw + 1);
    expect(s.ch).toBeLessThanOrEqual(s.vh + 1);
    expect(s.cw / s.ch).toBeCloseTo(16 / 9, 1);
    // nothing but the canvas (and the optional first-visit hint) sits over the game
    const stray = await page.evaluate(() => [...document.querySelectorAll('#stage > *')].map((e) => e.id || e.className).filter((n) => n !== 'game-parent' && !String(n).includes('gesture-tutorial')));
    expect(stray).toEqual([]);
    await page.screenshot({ path: `docs/screenshots/${info.project.name}/gesture-default-gameplay.png` });
  });

  test('swipe right starts running; holding keeps running; releasing decelerates to a stop', async ({ page }) => {
    const [x, y] = await thumb(page);
    await f.swipe(1, [x, y], [x + 70, y + 2], 110, false);
    await page.waitForTimeout(500);
    const a = await snapshot(page);
    expect(a.vx).toBeGreaterThan(100);
    await page.waitForTimeout(1000); // finger just rests: no repeated swipes needed
    const b = await snapshot(page);
    expect(b.vx).toBeGreaterThan(100);
    expect(b.x).toBeGreaterThan(a.x + 80);
    // record vx every frame after the release: it must ramp down through intermediate values (no instant stop)
    await page.evaluate(() => {
      const sc = (window as any).__MEGAPIXELS__.game.scene.getScene('Game');
      const tr: number[] = [];
      (window as any).__vx = tr;
      const iv = setInterval(() => { tr.push(sc.player.arcade.velocity.x); if (tr.length > 120) clearInterval(iv); }, 8);
    });
    await f.up(1);
    await page.waitForTimeout(900);
    const tr: number[] = await page.evaluate(() => (window as any).__vx);
    expect(tr.some((v) => v > 20 && v < 135), `deceleration trace ${tr.slice(0, 40).map((v) => Math.round(v))}`).toBe(true);
    expect(Math.abs((await snapshot(page)).vx)).toBeLessThan(5);
  });

  test('swipe left starts running left', async ({ page }) => {
    await teleport(page, 600);
    const [x, y] = await thumb(page);
    await f.swipe(1, [x + 100, y], [x + 30, y], 110, false);
    await page.waitForTimeout(700);
    const s = await snapshot(page);
    expect(s.vx).toBeLessThan(-100);
    expect(s.x).toBeLessThan(600);
    await f.up(1);
  });

  test('reversing the finger changes direction without lifting', async ({ page }) => {
    await teleport(page, 600);
    const [x, y] = await thumb(page);
    await f.swipe(1, [x, y], [x + 80, y], 110, false);
    await page.waitForTimeout(500);
    expect((await snapshot(page)).vx).toBeGreaterThan(100);
    await f.drag(1, [x + 20, y], 150);
    await page.waitForTimeout(700);
    expect((await snapshot(page)).vx).toBeLessThan(-100);
    await f.up(1);
  });

  test('a quick tap is exactly one jump, with no sideways movement', async ({ page }) => {
    const [x, y] = await thumb(page);
    await f.tap(1, x, y, 50);
    await page.waitForTimeout(130);
    expect((await snapshot(page)).grounded).toBe(false);
    await page.waitForTimeout(1300);
    const s = await snapshot(page);
    expect(s.grounded).toBe(true);
    expect(Math.abs(s.vx)).toBeLessThan(1);
    expect((await jumpRec(page)).jumps).toBe(1);
  });

  test('an upward swipe is exactly one jump; a held swipe jumps higher than a snappy tap', async ({ page }) => {
    const [x, y] = await thumb(page);
    await f.swipe(1, [x, y + 70], [x + 2, y], 100, true); // flick and lift
    await page.waitForTimeout(1500);
    expect((await jumpRec(page)).jumps).toBe(1);
    expect(Math.abs((await snapshot(page)).vx)).toBeLessThan(1);
    await f.tap(1, x, y, 30); // snappy tap
    await page.waitForTimeout(1500);
    const tap = await jumpRec(page);
    expect(tap.jumps).toBe(2);
    await f.swipe(1, [x, y + 70], [x + 2, y], 100, false); // swipe and keep the finger down
    await page.waitForTimeout(450);
    await f.up(1);
    await page.waitForTimeout(1500);
    const held = await jumpRec(page);
    expect(held.jumps).toBe(3);
    expect(held.apex).toBeGreaterThan(tap.apex + 3);
    expect((await snapshot(page)).grounded).toBe(true);
  });

  test('diagonal up-right swipe runs right and jumps; up-left runs left and jumps', async ({ page }) => {
    await teleport(page, 600);
    const [x, y] = await thumb(page);
    await f.swipe(1, [x, y + 70], [x + 60, y], 110, false);
    await page.waitForTimeout(250);
    const r = await snapshot(page);
    expect(r.grounded).toBe(false);
    expect(r.vx).toBeGreaterThan(30);
    await f.up(1);
    await page.waitForTimeout(1500);
    expect((await jumpRec(page)).jumps).toBe(1);
    await f.swipe(2, [x + 100, y + 70], [x + 40, y], 110, false);
    await page.waitForTimeout(250);
    const l = await snapshot(page);
    expect(l.grounded).toBe(false);
    expect(l.vx).toBeLessThan(r.vx);
    expect(l.vx).toBeLessThan(0);
    await f.up(2);
    await page.waitForTimeout(800);
    expect((await jumpRec(page)).jumps).toBe(2);
  });

  const jc = (page: Page) => inGame(page, (sc) => sc.player.model.jumpCount as number);

  test('double jump: two separate upward swipes in the air; a third swipe is ignored; landing resets', async ({ page }) => {
    const [x, y] = await thumb(page);
    // raw flicks (down + one big move + up): CDP touch events are slow, and the whole sequence must fit in the air time
    const flick = async () => { await f.down(1, x, y + 70); await f.move(1, x + 2, y); await f.up(1); };
    await flick();
    await expect.poll(() => jc(page), { timeout: 1500 }).toBe(1);
    await flick(); // separate swipe while airborne
    await expect.poll(() => jc(page), { timeout: 1500 }).toBe(2);
    await flick(); // blocked third
    await page.waitForTimeout(120);
    expect(await jc(page)).toBe(2);
    await page.waitForTimeout(1600);
    expect((await snapshot(page)).grounded).toBe(true);
    expect(await jc(page)).toBe(0);
    expect((await jumpRec(page)).jumps).toBe(1); // one take-off from the ground, the second was airborne
  });

  test('double jump: a second-finger tap in mid-air, and the same finger up-down-up', async ({ page }) => {
    const [x, y] = await thumb(page);
    const s = await surface(page);
    await f.tap(1, x, y, 40);
    await page.waitForTimeout(50);
    expect(await jc(page)).toBe(1);
    await f.tap(2, s.vw * 0.7, y, 40);
    await page.waitForTimeout(30);
    expect(await jc(page)).toBe(2);
    await page.waitForTimeout(1700);
    expect(await jc(page)).toBe(0);
    // same finger: up (jump), down re-arm, up (air jump)
    await f.down(1, x, y + 40);
    await f.drag(1, [x + 1, y], 70);
    await f.drag(1, [x + 1, y + 50], 70);
    await f.drag(1, [x + 1, y - 10], 70);
    expect(await jc(page)).toBe(2);
    await f.up(1);
    await page.waitForTimeout(1700);
    expect(await jc(page)).toBe(0);
  });

  // CDP touch events cost ~40 ms each here, so the in-air parts use raw down/move/up (no pacing waits) to stay inside
  // the ~750 ms a full jump lasts.
  const flickUp = async (id: number, x: number, y: number, lift: boolean) => {
    await f.down(id, x, y + 70);
    await f.move(id, x + 2, y);
    if (lift) await f.up(id);
  };
  const rawTap = async (id: number, x: number, y: number) => {
    await f.down(id, x, y);
    await f.up(id);
  };

  test('double jump with a direction change in mid-air: run right, jump, reverse the finger, second jump; nothing sticks afterwards', async ({ page }) => {
    const [x, y] = await thumb(page);
    const sf = await surface(page);
    const x2 = sf.vw * 0.7;
    await f.swipe(1, [x, y], [x + 70, y], 110, false); // finger 1: run right and stay down
    await page.waitForTimeout(350);
    expect((await snapshot(page)).vx).toBeGreaterThan(100);
    await flickUp(2, x2, y, false); // finger 2: first jump, held for full height
    await f.move(1, x - 20, y); // finger 1 reverses past its start: run left, still airborne
    await rawTap(3, x2 + 40, y); // second jump
    await expect.poll(() => jc(page), { timeout: 1500 }).toBe(2); // lands on the next game frame
    await rawTap(4, x2 + 80, y); // blocked third
    await page.waitForTimeout(120);
    expect(await jc(page)).toBe(2);
    await f.up(2);
    await page.waitForTimeout(150);
    expect((await snapshot(page)).vx).toBeLessThan(0); // heading left now
    await page.waitForTimeout(1500);
    expect(await jc(page)).toBe(0);
    await f.up(1);
    await page.waitForTimeout(900);
    const end = await snapshot(page);
    expect(Math.abs(end.vx)).toBeLessThan(5);
    await page.waitForTimeout(500);
    expect(Math.abs((await snapshot(page)).x - end.x)).toBeLessThan(2); // not drifting: no stuck direction
  });

  test('multitouch: finger 1 keeps running while other fingers swipe up twice; a third swipe is ignored; releasing everything stops cleanly', async ({ page }) => {
    const [x, y] = await thumb(page);
    const sf = await surface(page);
    const x2 = sf.vw * 0.72;
    await f.swipe(1, [x, y], [x + 70, y], 110, false);
    await page.waitForTimeout(350);
    await flickUp(2, x2, y, false); // held: full-height first jump
    await expect.poll(() => jc(page), { timeout: 1500 }).toBe(1);
    await flickUp(3, x2 + 40, y, true); // a different finger: the second jump
    await expect.poll(() => jc(page), { timeout: 1500 }).toBe(2);
    await flickUp(4, x2 + 80, y, true); // blocked third
    await page.waitForTimeout(120);
    expect(await jc(page)).toBe(2);
    expect((await snapshot(page)).vx).toBeGreaterThan(100); // finger 1 never lost its run
    await f.up(2);
    await page.waitForTimeout(1600);
    expect(await jc(page)).toBe(0);
    await f.up(1);
    await page.waitForTimeout(900);
    const end = await snapshot(page);
    expect(Math.abs(end.vx)).toBeLessThan(5);
    await page.waitForTimeout(400);
    expect(Math.abs((await snapshot(page)).x - end.x)).toBeLessThan(2);
  });

  test('defeat: a tap is ignored during the protection interval, a deliberate tap afterwards continues once and does not jump', async ({ page }) => {
    const [x, y] = await thumb(page);
    await f.tap(1, x, y, 40); // marks the last input as touch
    await page.waitForTimeout(1500);
    await inGame(page, (s) => { (window as any).__resp = 0; const o = s.respawn.bind(s); s.respawn = () => { (window as any).__resp++; o(); }; });
    await killPlayer(page);
    await page.waitForTimeout(150);
    await f.tap(1, x, y, 40); // accidental, too early
    await page.waitForTimeout(150);
    expect((await snapshot(page)).mode).toBe('defeat');
    await page.waitForTimeout(600);
    expect(await inGame(page, (s) => s.prompt.visible && /TAP TO CONTINUE/.test(s.prompt.text))).toBe(true);
    await f.tap(1, x, y, 40);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 2000 });
    await page.waitForTimeout(300);
    const after = await snapshot(page);
    expect(after.grounded).toBe(true);
    expect(await jc(page)).toBe(0);
    await page.waitForTimeout(3500);
    expect(await page.evaluate(() => (window as any).__resp)).toBe(1);
    expect((await snapshot(page)).lives).toBe(2);
  });

  test('a second-finger tap jumps during a run; lifting it does not cancel the first finger', async ({ page }) => {
    const [x, y] = await thumb(page);
    await f.swipe(1, [x, y], [x + 70, y], 110, false);
    await page.waitForTimeout(450);
    expect((await snapshot(page)).vx).toBeGreaterThan(100);
    const s = await surface(page);
    await f.tap(2, s.vw * 0.7, y, 50);
    await page.waitForTimeout(120);
    const air = await snapshot(page);
    expect(air.grounded).toBe(false);
    expect(air.vx).toBeGreaterThan(100);
    await page.waitForTimeout(1300); // land, second finger already up
    const after = await snapshot(page);
    expect(after.vx).toBeGreaterThan(100); // still running
    expect((await jumpRec(page)).jumps).toBe(1);
    await f.up(1);
    await page.waitForTimeout(900);
    expect(Math.abs((await snapshot(page)).vx)).toBeLessThan(5);
  });

  // One deliberate swipe = down, two fast moves, up.  (The first version of this test dragged 80 px over seven slow
  // CDP events, which took ~560 ms and sat right on the engine's 280 ms swipe window: a slow drag, not a swipe.)
  const swipeDown = async (x: number, y: number) => {
    await f.down(1, x, y);
    await f.move(1, x + 2, y + 45);
    await f.move(1, x + 3, y + 80);
    await f.up(1);
  };

  test('downward swipe enters the tunnel, shows "Swipe down", and a single swipe exits the bonus room again', async ({ page }, info) => {
    const tx = await inGame(page, (s) => s.level.tunnel.x);
    await teleport(page, tx);
    await page.waitForTimeout(500);
    expect(await inGame(page, (s) => ({ shown: s.prompt.visible, text: s.prompt.text }))).toEqual({ shown: true, text: '| SWIPE DOWN' });
    await page.locator('.gesture-tutorial .gt-close').click(); // keep the screenshot clear of the first-visit hint
    await page.screenshot({ path: `docs/screenshots/${info.project.name}/gesture-tunnel-swipe-down.png` });
    const [x, y] = await thumb(page);
    await swipeDown(x, y);
    await expect.poll(() => inGame(page, (s) => s.inBonus), { timeout: 3000 }).toBe(true);
    await page.waitForTimeout(600);
    const ex = await inGame(page, (s) => s.level.bonus.exitX);
    await teleport(page, ex);
    await expect.poll(() => inGame(page, (s) => s.prompt.visible), { timeout: 5000 }).toBe(true);
    await swipeDown(x, y); // exactly one swipe, no retries
    await expect.poll(() => inGame(page, (s) => s.inBonus), { timeout: 3000 }).toBe(false);
    await page.waitForTimeout(600);
    const back = await snapshot(page);
    expect(back.mode).toBe('playing');
    expect(Math.abs(back.x - tx)).toBeLessThan(120);
  });

  test('tunnel reliability: five enter/exit cycles, one swipe each, never a retry', async ({ page }) => {
    const tx = await inGame(page, (s) => s.level.tunnel.x);
    const ex = await inGame(page, (s) => s.level.bonus.exitX);
    await page.locator('.gesture-tutorial .gt-close').click().catch(() => undefined);
    const [x, y] = await thumb(page);
    for (let i = 0; i < 5; i++) {
      await teleport(page, tx);
      await expect.poll(() => inGame(page, (s) => s.prompt.visible), { timeout: 5000 }).toBe(true);
      await swipeDown(x, y);
      await expect.poll(() => inGame(page, (s) => s.inBonus), { timeout: 3000, message: `enter ${i}` }).toBe(true);
      await page.waitForTimeout(600);
      await teleport(page, ex);
      await expect.poll(() => inGame(page, (s) => s.prompt.visible), { timeout: 5000 }).toBe(true);
      await swipeDown(x, y);
      await expect.poll(() => inGame(page, (s) => s.inBonus), { timeout: 3000, message: `exit ${i}` }).toBe(false);
      await page.waitForTimeout(600);
    }
    expect((await snapshot(page)).mode).toBe('playing');
  });

  test('downward swipe away from the tunnel does nothing (no remote activation, no prompt)', async ({ page }) => {
    const tx = await inGame(page, (s) => s.level.tunnel.x);
    for (const px of [300, tx - 90, tx + 90]) {
      await teleport(page, px);
      await page.waitForTimeout(400);
      expect(await inGame(page, (s) => s.prompt.visible)).toBe(false);
      const [x, y] = await thumb(page);
      await f.swipe(1, [x, y], [x + 3, y + 80], 110, true);
      await page.waitForTimeout(700);
      const s = await snapshot(page);
      expect(s.inBonus, `x=${px}`).toBe(false);
      expect(s.mode).toBe('playing');
    }
    expect((await jumpRec(page)).jumps).toBe(0);
  });

  test('a single down swipe does not queue up and fire later when walking into range', async ({ page }) => {
    const tx = await inGame(page, (s) => s.level.tunnel.x);
    await teleport(page, tx - 70);
    await page.waitForTimeout(400);
    const [x, y] = await thumb(page);
    await f.swipe(1, [x, y], [x + 3, y + 80], 110, true);
    await teleport(page, tx);
    await page.waitForTimeout(900);
    expect((await snapshot(page)).inBonus).toBe(false);
  });

  test('HUD pause and sound icons are not gameplay: no jump, no run, and they still work', async ({ page }) => {
    const pause = await logicalToScreen(page, 441, 13);
    const sound = await logicalToScreen(page, 467, 13);
    const muted0 = await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.muted);
    await f.tap(1, sound.x, sound.y, 50);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as any).__MEGAPIXELS__.audio.muted)).toBe(!muted0);
    await f.tap(1, pause.x, pause.y, 50);
    await page.waitForTimeout(500);
    expect(await inUI(page, (ui) => ui.overlay?.kind)).toBe('pause');
    expect((await jumpRec(page)).jumps).toBe(0);
    expect((await snapshot(page)).x).toBeLessThan(200);
  });

  test('pause menu lists the touch settings; taps on menu items are never gameplay', async ({ page }) => {
    const pause = await logicalToScreen(page, 441, 13);
    await f.tap(1, pause.x, pause.y, 50);
    await page.waitForTimeout(400);
    const items = await inUI(page, (ui) => ui.overlay.texts.map((t: () => string) => t()));
    expect(items).toContain('GESTURE HELP');
    expect(items.some((t: string) => t.startsWith('TOUCH: GESTURES'))).toBe(true);
    // tap a few places while paused: nothing moves, nothing jumps
    // (the far-left strip is outside every menu item, so these touches only reach the gameplay surface)
    const s = await surface(page);
    await f.tap(1, 12, s.cy, 50);
    await f.swipe(1, [12, s.cy + 40], [12, s.cy - 40], 110, true);
    await f.swipe(1, [12, s.cy], [90, s.cy], 110, true);
    await page.waitForTimeout(300);
    expect((await jumpRec(page)).jumps).toBe(0);
    expect((await snapshot(page)).x).toBeLessThan(200);
    expect(await inUI(page, (ui) => ui.overlay?.kind)).toBe('pause');
  });

  test('restart clears every active finger and held input', async ({ page }) => {
    const [x, y] = await thumb(page);
    await f.swipe(1, [x, y], [x + 80, y], 110, false);
    await page.waitForTimeout(400);
    await f.down(2, x + 200, y);
    expect(await page.evaluate(() => (window as any).__MEGAPIXELS__.gestures.engine.activePointers)).toBe(2);
    await page.keyboard.press('r');
    await page.waitForTimeout(900);
    expect(await page.evaluate(() => (window as any).__MEGAPIXELS__.gestures.engine.activePointers)).toBe(0);
    const s = await snapshot(page);
    expect(Math.abs(s.vx)).toBeLessThan(5);
    expect(s.x).toBeLessThan(200);
    await f.up(1);
    await f.up(2);
  });

  test('blur, touch-cancel and orientation change never leave movement stuck', async ({ page }) => {
    await teleport(page, 600);
    const [x, y] = await thumb(page);
    // window blur
    await f.swipe(1, [x, y], [x + 80, y], 110, false);
    await page.waitForTimeout(350);
    expect((await snapshot(page)).vx).toBeGreaterThan(100);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.waitForTimeout(800);
    expect(Math.abs((await snapshot(page)).vx)).toBeLessThan(5);
    await f.up(1);
    // touchcancel
    await teleport(page, 600);
    await f.swipe(1, [x, y], [x + 80, y], 110, false);
    await page.waitForTimeout(350);
    await f.cancel();
    await page.waitForTimeout(800);
    expect(Math.abs((await snapshot(page)).vx)).toBeLessThan(5);
    // orientation change while a finger is down
    await teleport(page, 600);
    const vp = page.viewportSize()!;
    await f.swipe(1, [x, y], [x + 80, y], 110, false);
    await page.waitForTimeout(350);
    expect((await snapshot(page)).vx).toBeGreaterThan(100);
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await page.waitForTimeout(900);
    expect(await page.evaluate(() => (window as any).__MEGAPIXELS__.gestures.engine.activePointers)).toBe(0);
    expect(Math.abs((await snapshot(page)).vx)).toBeLessThan(5);
    await page.setViewportSize(vp);
    await page.waitForTimeout(400);
    // and a fresh touch works again after the rotation
    const s2 = await surface(page);
    await f.swipe(2, [s2.vw * 0.35, s2.cy + s2.ch * 0.15], [s2.vw * 0.35 + 80, s2.cy + s2.ch * 0.15], 110, false);
    await page.waitForTimeout(500);
    expect((await snapshot(page)).vx).toBeGreaterThan(100);
    await f.up(2);
  });

  test('no browser scrolling, zooming or text selection happens during active play', async ({ page }) => {
    const [x, y] = await thumb(page);
    for (const [dx, dy] of [[0, -160], [0, 160], [90, -60], [-90, 60]]) {
      await f.swipe(1, [x, y], [x + dx, y + dy], 120, true);
    }
    const st = await page.evaluate(() => ({
      sy: window.scrollY, sx: window.scrollX, de: document.scrollingElement?.scrollTop ?? 0,
      vv: window.visualViewport?.scale ?? 1, sel: String(window.getSelection()),
      ta: getComputedStyle(document.getElementById('app')!).touchAction,
    }));
    expect(st).toMatchObject({ sy: 0, sx: 0, de: 0, vv: 1, sel: '', ta: 'none' });
  });

  test('ordinary mouse input does not drive gestures', async ({ page }) => {
    const [x, y] = await thumb(page);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 150, y, { steps: 10 });
    await page.waitForTimeout(500);
    await page.mouse.up();
    const s = await snapshot(page);
    expect(s.vx).toBeLessThan(5);
    expect((await jumpRec(page)).jumps).toBe(0);
  });

  test('every World 1-1 hop is crossable with a held run finger + second-finger taps', async ({ page }) => {
    const hops: Array<[string, number, number, number, [number, number], number]> = [
      ['gap A→B 64px', 1100, S, 1153, [1216, 1500], S],
      ['gap B 64px', 1800, S, 1857, [1920, 2200], S],
      ['gap C→D (64px)', 3500, S, 3553, [3569, 3900], S],
      ['pD1→ground', 3580, S - 12, 3597, [3616, 3900], S],
      ['gap D 64px', 3950, S, 4001, [4064, 4300], S],
      ['gap D2 (64px)', 5060, S, 5089, [5105, 5400], S],
      ['pD5→ground', 5120, S - 16, 5133, [5152, 5400], S],
      ['ground→pE1', 5400, S, 5441, [5443, 5531], S - 28],
      ['pE1→pE2', 5500, S - 28, 5529, [5547, 5634], S - 56],
      ['pE2→pE3', 5604, S - 56, 5633, [5649, 5736], S - 84],
      ['pE3→finish ground', 5700, S - 84, 5735, [5760, 6000], S],
    ];
    const [x, y] = await thumb(page);
    for (const [name, sx, sy, jx, [x0, x1], top] of hops) {
      await teleport(page, sx, sy);
      await page.waitForTimeout(150);
      await f.down(1, x, y);
      // the running finger is a real touch; the jump tap is fired by the page when the player reaches the edge
      const armed = inGame(page, (s, a) => new Promise<{ x: number; y: number; died: boolean; timeout: boolean }>((resolve) => {
        const t0 = performance.now();
        const lives0 = s.state.lives;
        let tapped = false;
        let tapAt = 0;
        const stage = document.getElementById('stage')!;
        const ev = (type: string) => stage.dispatchEvent(new PointerEvent(type, { pointerId: 99, pointerType: 'touch', isPrimary: false, bubbles: true, cancelable: true, clientX: a.sx, clientY: a.sy }));
        const iv = setInterval(() => {
          if (!tapped && s.player.x >= a.jx) { tapped = true; tapAt = performance.now(); ev('pointerdown'); setTimeout(() => ev('pointerup'), 60); }
          const done = (tapped && s.player.grounded && performance.now() - tapAt > 300) || s.state.lives < lives0 || performance.now() - t0 > 4000;
          if (done) { clearInterval(iv); resolve({ x: s.player.x, y: s.player.y, died: s.state.lives < lives0, timeout: performance.now() - t0 > 4000 }); }
        }, 8);
      }), { jx, sx: x + 300, sy: y });
      await f.drag(1, [x + 90, y], 100);
      const r = await armed;
      await f.up(1);
      const ok = !r.died && r.x >= x0 - 2 && r.x <= x1 + 2 && (Math.abs(r.y - top) < 3 || Math.abs(r.y - S) < 3);
      expect(ok, `${name}: x=${r.x.toFixed(1)} y=${r.y.toFixed(1)} died=${r.died} timeout=${r.timeout}`).toBe(true);
    }
  });
});

test.describe('first-visit gesture tutorial', () => {
  test('shows three hints once, fades after the first gesture, is remembered, and is reviewable from pause', async ({ page }) => {
    await openGame(page, 'scene=game&touch=1');
    const f = await Fingers.attach(page);
    const tut = page.locator('.gesture-tutorial');
    await expect(tut).toBeVisible();
    await expect(tut).toContainText('Swipe left or right to move.');
    await expect(tut).toContainText('Tap or swipe up to jump.');
    await expect(tut).toContainText('Swipe down near entrances.');
    // it must not block play: it is pointer-events: none (only its close button is clickable)
    expect(await tut.evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
    const [x, y] = await thumb(page);
    await f.swipe(1, [x, y], [x + 70, y], 110, true);
    await expect(tut).toHaveCount(0, { timeout: 4000 });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('megapixels.controls.v1')!).gestureTutorialSeen)).toBe(true);
    // second visit: not shown again
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__MEGAPIXELS__?.game?.scene?.getScene('Game')?.player);
    await page.waitForTimeout(800);
    await expect(page.locator('.gesture-tutorial')).toHaveCount(0);
    // review from the pause menu
    expect(await inUI(page, (ui) => { ui.togglePause(); return ui.overlay.texts.map((t: () => string) => t()).includes('GESTURE HELP'); })).toBe(true);
    await hub(page, 'showHelp()');
    await expect(page.locator('.gesture-tutorial.review')).toBeVisible();
    // the card sits on top of the pause menu: closing it must not "click through" to a menu item behind it
    await page.locator('.gesture-tutorial.review .gt-close').click();
    await expect(page.locator('.gesture-tutorial')).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await inUI(page, (ui) => ui.overlay?.kind)).toBe('pause');
    expect(await inUI(page, (ui) => ui.overlay.sel)).toBe(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('megapixels.controls.v1')!).scheme)).toBe('gesture');
    // tapping the card body (not just the button) also closes it without activating the menu
    await hub(page, 'showHelp()');
    await page.locator('.gesture-tutorial.review .gt-row').first().click();
    await expect(page.locator('.gesture-tutorial')).toHaveCount(0);
    expect(await inUI(page, (ui) => ui.overlay?.kind)).toBe('pause');
  });

  test('can be dismissed explicitly with the close button and is then never shown again', async ({ page }) => {
    await openGame(page, 'scene=game&touch=1');
    await page.locator('.gesture-tutorial .gt-close').click();
    await expect(page.locator('.gesture-tutorial')).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('megapixels.controls.v1')!).gestureTutorialSeen)).toBe(true);
  });

  test('is not shown on a keyboard / mouse desktop', async ({ page }) => {
    await openGame(page, 'scene=game&touch=0');
    await page.waitForTimeout(500);
    await expect(page.locator('.gesture-tutorial')).toHaveCount(0);
  });
});

test.describe('Classic Touch Controls (optional accessibility preference)', () => {
  test('opt-in brings the buttons back, gestures stop, and switching back removes the buttons from the DOM', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('megapixels.controls.v1', JSON.stringify({ scheme: 'classic', gestureTutorialSeen: true })));
    await openGame(page, 'scene=game&touch=1');
    await expect(page.locator('.tbtn')).toHaveCount(4);
    const f = await Fingers.attach(page);
    const [x, y] = await thumb(page);
    // gestures are off in classic mode
    await f.swipe(1, [x, y], [x + 90, y], 110, false);
    await page.waitForTimeout(500);
    expect((await snapshot(page)).vx).toBeLessThan(5);
    await f.up(1);
    // the on-screen right button works
    const b = (await page.locator('.tbtn[data-b="right"]').boundingBox())!;
    await f.down(2, b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(500);
    expect((await snapshot(page)).vx).toBeGreaterThan(100);
    await f.up(2);
    // back to gestures from the settings hook
    await hub(page, "setScheme('gesture')");
    await expect(page.locator('.tbtn')).toHaveCount(0);
    await expect(page.locator('#touch-layer')).toHaveCount(0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('megapixels.controls.v1')!).scheme)).toBe('gesture');
    await page.waitForTimeout(300);
    await f.swipe(1, [x, y], [x + 90, y], 110, false);
    await page.waitForTimeout(500);
    expect((await snapshot(page)).vx).toBeGreaterThan(100);
    await f.up(1);
  });
});

test.describe('representative phone viewports', () => {
  const sizes: Array<[string, number, number]> = [
    ['iPhone SE', 375, 667], ['iPhone 15', 393, 852], ['iPhone 15 Pro Max', 430, 932], ['Pixel 7', 412, 915], ['Galaxy S20', 360, 800],
    ['iPhone SE landscape', 667, 375], ['iPhone 15 landscape', 852, 393], ['Pixel 7 landscape', 915, 412], ['Galaxy S20 landscape', 800, 360],
  ];
  test('no buttons, undistorted full-width/height canvas, and gestures work at every size', async ({ page }, info) => {
    await openGame(page, 'scene=game&touch=1');
    const f = await Fingers.attach(page);
    for (const [name, w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(450);
      await expect(page.locator('.tbtn')).toHaveCount(0);
      const s = await surface(page);
      expect(s.cw, name).toBeLessThanOrEqual(w + 1);
      expect(s.ch, name).toBeLessThanOrEqual(h + 1);
      expect(s.cw / s.ch, name).toBeCloseTo(16 / 9, 1);
      // maximum area for the aspect ratio: the limiting dimension is (almost) fully used
      const limit = Math.min(w, (h * 16) / 9);
      expect(s.cw, `${name} uses the screen`).toBeGreaterThan(limit * 0.8);
      await teleport(page, 600);
      await page.waitForTimeout(200);
      await f.swipe(1, [w * 0.3, h * 0.6], [w * 0.3 + 70, h * 0.6], 110, false);
      await page.waitForTimeout(450);
      expect((await snapshot(page)).vx, `${name} run`).toBeGreaterThan(100);
      await f.up(1);
      await page.waitForTimeout(700);
      if (name === 'iPhone 15' || name === 'iPhone 15 landscape') await page.screenshot({ path: `docs/screenshots/${info.project.name}/gesture-${name.replace(/ /g, '-').toLowerCase()}.png` });
    }
  });
});

test.describe('mobile layout', () => {
  test('rotating the device (resize) keeps the run and swaps the layout class', async ({ page }) => {
    await openGame(page, 'scene=game&touch=1');
    await teleport(page, 300);
    await page.waitForTimeout(500);
    const before = await snapshot(page);
    const vp = page.viewportSize()!;
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await page.waitForTimeout(500);
    const cls = await page.locator('#app').getAttribute('class');
    expect(cls).toMatch(vp.width > vp.height ? /portrait/ : /landscape/);
    const mid = await snapshot(page);
    expect(mid.tickets).toBe(before.tickets);
    expect(Math.abs(mid.x - before.x)).toBeLessThan(5);
    await page.setViewportSize(vp);
    await page.waitForTimeout(500);
    const after = await snapshot(page);
    expect(after.lives).toBe(before.lives);
    expect(after.score).toBe(before.score);
  });
});

test.describe('mobile menu', () => {
  test('menu is operable by tapping: Start Game begins the level', async ({ page }) => {
    await openGame(page, 'debug=1&touch=1', 700);
    const f = await Fingers.attach(page);
    const p = await logicalToScreen(page, 300, 136);
    await f.tap(1, p.x, p.y, 50);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.isActive('Game'), null, { timeout: 5000 });
    // the tap that started the game must not have queued a jump
    await page.waitForTimeout(800);
    expect((await snapshot(page)).grounded).toBe(true);
  });
});
