import { expect, test } from '@playwright/test';
import { openGame } from './helpers';

// Mobile projects only (see playwright.config): touch + portrait/landscape emulation.
test.describe('mobile presentation: native fullscreen + landscape lock, CSS hint fallback', () => {
  test('the first real touch requests fullscreen and a landscape lock (stubbed APIs)', async ({ page }, info) => {
    await page.addInitScript(() => {
      const w = window as any;
      w.__calls = [] as string[];
      HTMLElement.prototype.requestFullscreen = function () { w.__calls.push('fullscreen'); return Promise.resolve(); };
      Object.defineProperty(screen, 'orientation', { configurable: true, value: { type: 'landscape-primary', angle: 0, addEventListener() {}, removeEventListener() {}, lock: (o: string) => { w.__calls.push(`lock:${o}`); return Promise.resolve(); }, unlock() {} } });
    });
    await openGame(page);
    await page.touchscreen.tap(200, 120);
    await expect.poll(() => page.evaluate(() => (window as any).__calls)).toEqual(['fullscreen', 'lock:landscape']);
    await page.touchscreen.tap(210, 120); // only once per session
    expect(await page.evaluate(() => (window as any).__calls.length)).toBe(2);
    expect(info.project.name).toContain('mobile');
  });

  test('when the lock is refused the game still runs and portrait shows a dismissible hint', async ({ page }, info) => {
    await page.addInitScript(() => {
      HTMLElement.prototype.requestFullscreen = () => Promise.reject(new Error('refused'));
      Object.defineProperty(screen, 'orientation', { configurable: true, value: { type: 'portrait-primary', angle: 0, addEventListener() {}, removeEventListener() {}, lock: () => Promise.reject(new Error('locked')), unlock() {} } });
    });
    const errors = await openGame(page);
    await page.touchscreen.tap(200, 120);
    const hint = page.locator('.rotate-hint');
    if (info.project.name === 'mobile-portrait') {
      await expect(hint).toBeVisible();
      await hint.tap();
      await expect(hint).toBeHidden();
    } else {
      await expect(hint).toBeHidden();
    }
    await expect(page.locator('canvas')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
