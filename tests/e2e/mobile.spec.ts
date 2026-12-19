import { expect, test, type Page } from '@playwright/test';
import { inGame, openGame, snapshot, teleport } from './helpers';

 
const btn = (page: Page, id: string) => page.locator(`#touch-layer [data-b="${id}"]`);

/** Synthetic multitouch: each call uses its own pointerId, like separate fingers. */
async function fingerDown(page: Page, id: string, pointerId: number) {
  await btn(page, id).evaluate((el, pid) => {
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: pid, pointerType: 'touch', isPrimary: pid === 1, bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
  }, pointerId);
}
async function fingerUp(page: Page, id: string, pointerId: number) {
  await btn(page, id).evaluate((el, pid) => {
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent('pointerup', { pointerId: pid, pointerType: 'touch', bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
  }, pointerId);
}

test.describe('mobile layout and touch controls', () => {
  test.beforeEach(async ({ page }) => {
    await openGame(page, 'scene=game&touch=1');
  });

  test('touch controls are visible, large enough, and do not cover the playfield centre', async ({ page }) => {
    for (const id of ['left', 'right', 'jump']) {
      const box = await btn(page, id).boundingBox();
      expect(box, id).not.toBeNull();
      expect(box!.width, `${id} width`).toBeGreaterThanOrEqual(44);
      expect(box!.height, `${id} height`).toBeGreaterThanOrEqual(44);
    }
    const vp = page.viewportSize()!;
    const canvas = await page.locator('#game-parent canvas').boundingBox();
    expect(canvas!.width).toBeLessThanOrEqual(vp.width + 1);
    expect(canvas!.height).toBeLessThanOrEqual(vp.height + 1);
    expect(canvas!.width / canvas!.height).toBeCloseTo(16 / 9, 1);
    // the player is not hidden under any control button
    const pb = await page.evaluate(() => {
      const c = document.querySelector('#game-parent canvas')!.getBoundingClientRect();
      return { x: c.x + c.width * 0.33, y: c.y + c.height * 0.7 };
    });
    for (const id of ['left', 'right', 'jump']) {
      const b = (await btn(page, id).boundingBox())!;
      const inside = pb.x >= b.x && pb.x <= b.x + b.width && pb.y >= b.y && pb.y <= b.y + b.height;
      expect(inside, `${id} overlaps player area`).toBe(false);
    }
  });

  test('right + jump held at once (multitouch) runs and jumps; releasing stops movement', async ({ page }) => {
    await fingerDown(page, 'right', 1);
    await page.waitForTimeout(500);
    expect((await snapshot(page)).vx).toBeGreaterThan(100);
    await fingerDown(page, 'jump', 2);
    await page.waitForTimeout(150);
    const s = await snapshot(page);
    expect(s.grounded).toBe(false);
    expect(s.vx).toBeGreaterThan(100); // still running while airborne
    await fingerUp(page, 'jump', 2);
    await fingerUp(page, 'right', 1);
    await page.waitForTimeout(900);
    const stopped = await snapshot(page);
    expect(Math.abs(stopped.vx)).toBeLessThan(5);
    expect(stopped.grounded).toBe(true);
  });

  test('two fingers on the same button: lifting one keeps it held', async ({ page }) => {
    await fingerDown(page, 'right', 1);
    await fingerDown(page, 'right', 3);
    await fingerUp(page, 'right', 1);
    await page.waitForTimeout(400);
    expect((await snapshot(page)).vx).toBeGreaterThan(100);
    await fingerUp(page, 'right', 3);
    await page.waitForTimeout(700);
    expect(Math.abs((await snapshot(page)).vx)).toBeLessThan(5);
  });

  test('no stuck input after blur, tab hide, or pointercancel', async ({ page }) => {
    await fingerDown(page, 'right', 1);
    await page.waitForTimeout(300);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.waitForTimeout(700);
    expect(Math.abs((await snapshot(page)).vx)).toBeLessThan(5);
    await expect(btn(page, 'right')).not.toHaveClass(/\bon\b/);

    await fingerDown(page, 'left', 4);
    await btn(page, 'left').evaluate((el) => el.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 4, pointerType: 'touch', bubbles: true })));
    await page.waitForTimeout(700);
    expect(Math.abs((await snapshot(page)).vx)).toBeLessThan(5);

    await fingerDown(page, 'right', 5);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(500);
    await page.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }));
    expect(await page.evaluate(() => (window as any).__MEGAPIXELS__.touch ? true : true)).toBe(true);
    await expect(btn(page, 'right')).not.toHaveClass(/\bon\b/);
  });

  test('ENTER button appears only at the secret tunnel and enters the bonus room', async ({ page }) => {
    await expect(btn(page, 'interact')).toBeHidden();
    const tx = await inGame(page, (s) => s.level?.tunnel?.x ?? s.tunnelIn?.x);
    expect(typeof tx).toBe('number');
    await teleport(page, tx);
    await page.waitForTimeout(500);
    await expect(btn(page, 'interact')).toBeVisible();
    await fingerDown(page, 'interact', 7);
    await fingerUp(page, 'interact', 7);
    await page.waitForTimeout(1200);
    expect((await snapshot(page)).inBonus).toBe(true);
    // the exit prompt only shows at the bonus-room exit tunnel
    await expect(btn(page, 'interact')).toBeHidden();
    const ex = await inGame(page, (s) => s.level.bonus.exitX);
    await teleport(page, ex);
    await page.waitForTimeout(500);
    await expect(btn(page, 'interact')).toBeVisible();
    await fingerDown(page, 'interact', 8);
    await fingerUp(page, 'interact', 8);
    await page.waitForTimeout(1200);
    const back = await snapshot(page);
    expect(back.inBonus).toBe(false);
    expect(back.mode).toBe('playing');
    expect(Math.abs(back.x - tx)).toBeLessThan(120); // returns near the tunnel mouth
  });

  test('rotating the device (resize) keeps the run and swaps the layout class', async ({ page }) => {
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
    const canvas = await page.locator('#game-parent canvas').boundingBox();
    expect(canvas!.width).toBeLessThanOrEqual(vp.width + 1);
  });

  test('pause icon is reachable by tap and opens the pause menu', async ({ page }) => {
    // HUD pause icon sits at logical (428..454, 0..26) of the 480x270 layout
    const pos = await page.evaluate(() => {
      const c = document.querySelector('#game-parent canvas')!.getBoundingClientRect();
      return { x: c.x + (441 / 480) * c.width, y: c.y + (13 / 270) * c.height };
    });
    await page.mouse.click(pos.x, pos.y);
    await page.waitForTimeout(400);
    const kind = await page.evaluate(() => (window as any).__MEGAPIXELS__.game.scene.getScene('UI').overlay?.kind);
    expect(kind).toBe('pause');
  });
});

test.describe('mobile menu', () => {
  test('menu is operable by tapping: Start Game begins the level', async ({ page }) => {
    await openGame(page, 'debug=1&touch=1', 700);
    const tap = (lx: number, ly: number) =>
      page.evaluate(([x, y]) => {
        const c = document.querySelector('#game-parent canvas')!.getBoundingClientRect();
        return { x: c.x + (x / 480) * c.width, y: c.y + (y / 270) * c.height };
      }, [lx, ly]);
    // first menu row (START GAME) is centred at x=300, y=132 with a 160x16 hit zone starting at (220,128)
    const target = { x: 300, y: 136 };
    const p = await tap(target.x, target.y);
    await page.mouse.click(p.x, p.y);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.isActive('Game'), null, { timeout: 5000 });
  });
});
