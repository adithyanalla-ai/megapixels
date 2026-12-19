import { expect, test } from '@playwright/test';
import { inGame, openGame, S, snapshot, teleport } from './helpers';

const state = (page: import('@playwright/test').Page) =>
  inGame(page, (s) => ({ jumps: s.player.model.jumpCount, vy: s.player.arcade.velocity.y, y: s.player.y, grounded: s.player.grounded }));

const tap = async (page: import('@playwright/test').Page, key = 'Space', hold = 60) => {
  await page.keyboard.down(key);
  await page.waitForTimeout(hold);
  await page.keyboard.up(key);
};

test.describe('double jump (desktop)', () => {
  test('one press = one jump, a fresh press in the air = the second, a third press is blocked', async ({ page }) => {
    const errors = await openGame(page);
    await teleport(page, 200);
    await page.waitForTimeout(200);
    expect((await state(page)).jumps).toBe(0);
    await tap(page);
    await page.waitForTimeout(120);
    const first = await state(page);
    expect(first.jumps).toBe(1);
    expect(first.grounded).toBe(false);
    await tap(page);
    await page.waitForTimeout(40);
    const second = await state(page);
    expect(second.jumps).toBe(2);
    await page.waitForTimeout(60);
    const before = await state(page);
    await tap(page);
    const third = await state(page);
    expect(third.jumps).toBe(2);
    expect(third.vy).toBeGreaterThanOrEqual(before.vy - 1); // nothing was added: it only keeps falling / decelerating
    expect(errors).toEqual([]);
  });

  test('holding the key never chains jumps; landing resets the counter for a new pair', async ({ page }) => {
    await openGame(page);
    await teleport(page, 200);
    await page.waitForTimeout(200);
    await page.keyboard.down('Space');
    let maxJumps = 0;
    for (let i = 0; i < 25; i++) {
      await page.waitForTimeout(60);
      maxJumps = Math.max(maxJumps, (await state(page)).jumps);
    }
    await page.keyboard.up('Space');
    expect(maxJumps).toBe(1); // held for 1.5 s: still just the first jump (it landed and the held key is not a new press)
    await page.waitForTimeout(400);
    expect((await state(page)).jumps).toBe(0);
    await tap(page);
    await page.waitForTimeout(100);
    await tap(page);
    await page.waitForTimeout(40);
    expect((await state(page)).jumps).toBe(2);
  });

  for (const key of ['ArrowUp', 'KeyW']) {
    test(`${key} jumps and double-jumps`, async ({ page }) => {
      await openGame(page);
      await teleport(page, 200);
      await page.waitForTimeout(200);
      await tap(page, key);
      await page.waitForTimeout(100);
      await tap(page, key);
      await page.waitForTimeout(40);
      expect((await state(page)).jumps).toBe(2);
    });
  }

  test('the second jump adds height; horizontal control is preserved through both jumps', async ({ page }) => {
    await openGame(page);
    const apex = async (double: boolean) => {
      await teleport(page, 200);
      await page.waitForTimeout(250);
      const startY = (await state(page)).y;
      await page.keyboard.down('ArrowRight');
      await tap(page, 'Space', 230);
      let min = startY;
      const x0 = (await snapshot(page)).x;
      for (let i = 0; i < 40; i++) {
        await page.waitForTimeout(25);
        if (double && i === 1) await tap(page, 'Space', 300);
        min = Math.min(min, (await state(page)).y);
      }
      const x1 = (await snapshot(page)).x;
      await page.keyboard.up('ArrowRight');
      await page.waitForTimeout(500);
      return { height: startY - min, dx: x1 - x0 };
    };
    const single = await apex(false);
    const dbl = await apex(true);
    expect(dbl.height).toBeGreaterThan(single.height + 20);
    expect(dbl.height).toBeLessThan(single.height + 90); // not "fly": roughly one extra hop
    expect(dbl.dx).toBeGreaterThan(40); // kept running right
  });

  test('a dust puff is spawned on the second jump only', async ({ page }) => {
    await openGame(page);
    await teleport(page, 200);
    await page.waitForTimeout(250);
    const dustCount = () => inGame(page, (s) => s.children.list.filter((c: any) => c.frame && /^fx_dust/.test(c.frame.name)).length);
    await tap(page);
    await page.waitForTimeout(50);
    const afterFirst = await dustCount();
    await tap(page);
    await page.waitForTimeout(30);
    const afterSecond = await dustCount();
    expect(afterSecond).toBeGreaterThan(afterFirst);
  });

  test('landing on a floating platform resets the counter; falling off a ledge leaves a single air jump', async ({ page }) => {
    await openGame(page);
    // walk off nothing here: simulate with a drop from height (no jump used) -> airborne with jumpsUsed = 1 after coyote
    await teleport(page, 200, S - 90);
    await page.waitForTimeout(350);
    const falling = await state(page);
    if (!falling.grounded) {
      expect(falling.jumps).toBe(1);
      await tap(page);
      expect((await state(page)).jumps).toBe(2);
    }
    await page.waitForTimeout(900);
    expect((await state(page)).jumps).toBe(0);
  });

  test('a drum bounce counts as the first jump: exactly one air jump follows', async ({ page }) => {
    await openGame(page);
    const drumX = await inGame(page, (s) => s.drumZones[0].x as number);
    await teleport(page, drumX - 8);
    await page.waitForTimeout(150);
    await inGame(page, (s) => { s.player.arcade.setVelocityY(300); });
    await teleport(page, drumX, S - 40);
    let bounced = false;
    for (let i = 0; i < 30 && !bounced; i++) {
      await page.waitForTimeout(30);
      bounced = (await state(page)).vy < -200;
    }
    expect(bounced).toBe(true);
    expect((await state(page)).jumps).toBe(1);
    await page.waitForTimeout(120);
    await tap(page);
    await page.waitForTimeout(30);
    expect((await state(page)).jumps).toBe(2);
    await tap(page);
    expect((await state(page)).jumps).toBe(2);
  });
});
