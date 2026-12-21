import { expect, test } from '@playwright/test';
import { S, inGame, openGame, snapshot, teleport } from './helpers';

// Collision rules measured on the REAL colliders and sprites of the running game.

interface Plat { id: string; x0: number; x1: number; top: number; imgX0: number; imgX1: number; imgTop: number }

async function colliders(page: import('@playwright/test').Page): Promise<Plat[]> {
  return inGame(page, (s) => {
    const imgs = s.children.list.filter((o: any) => o.texture?.key === 'platforms' && o.frame?.name?.startsWith('plat_') && o.depth === 20);
    return s.oneWay.map((z: any, i: number) => {
      const b = z.body;
      const img = imgs.find((im: any) => Math.abs(im.x - z.x) < 0.6 && Math.abs(im.y - b.top) < 0.6);
      return { id: String(i), x0: b.left, x1: b.right, top: b.top, imgX0: img ? img.x - img.displayWidth / 2 : NaN, imgX1: img ? img.x + img.displayWidth / 2 : NaN, imgTop: img ? img.y : NaN };
    });
  });
}

test.describe('platform collision matches the visible art', () => {
  test('every one-way platform: collider top = visible top, collider lies inside the sprite and is at most 2 px narrower (no invisible barriers or overhang)', async ({ page }) => {
    await openGame(page);
    const plats = await colliders(page);
    expect(plats.length).toBeGreaterThanOrEqual(11 + 1); // 11 main platforms + the secret-room one
    for (const p of plats) {
      expect(Number.isNaN(p.imgTop), `platform ${p.id} has a sprite`).toBe(false);
      expect(p.top, `top ${p.id}`).toBeCloseTo(p.imgTop, 0);
      expect(p.x0, `left ${p.id}`).toBeGreaterThanOrEqual(p.imgX0 - 0.6);
      expect(p.x1, `right ${p.id}`).toBeLessThanOrEqual(p.imgX1 + 0.6);
      expect(p.imgX1 - p.imgX0 - (p.x1 - p.x0), `inset ${p.id}`).toBeLessThanOrEqual(2.6);
    }
  });

  test('the platform and block art has no transparent padding (first row opaque), so the visible edge IS the collision edge', async ({ page }) => {
    await openGame(page);
    const r = await page.evaluate(() => {
      const g = (window as any).__MEGAPIXELS__.game;
      const out: Record<string, { topRowOpaque: number; leftColOpaque: number }> = {};
      const probe = (atlas: string, name: string) => {
        const tex = g.textures.get(atlas);
        const f = tex.get(name);
        const c = document.createElement('canvas');
        c.width = f.cutWidth; c.height = f.cutHeight;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(tex.getSourceImage(), f.cutX, f.cutY, f.cutWidth, f.cutHeight, 0, 0, f.cutWidth, f.cutHeight);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let row = 0;
        for (; row < c.height; row++) {
          let n = 0;
          for (let x = 0; x < c.width; x++) if (d[(row * c.width + x) * 4 + 3] > 40) n++;
          if (n / c.width > 0.5) break;
        }
        out[`${atlas}/${name}`] = { topRowOpaque: row, leftColOpaque: 0 };
      };
      for (const n of ['wood_small', 'wood_med', 'wood_long', 'grass_small']) probe('platforms', `plat_${n}`);
      for (const n of ['box_0', 'clay_0']) probe('objects', n);
      return out;
    });
    for (const [k, v] of Object.entries(r)) {
      expect(v.topRowOpaque, `${k}: first mostly-opaque row (rows 0-2 may hold sparse decoration such as tufts; more would make the collider float)`).toBeLessThanOrEqual(3);
    }
  });

  test('the player lands exactly on the visible surface of every platform and the ground (feet = top, no floating or sinking)', async ({ page }) => {
    await openGame(page);
    await inGame(page, (s) => { s.chickens.forEach((c: any) => { c.defeated = true; c.setActive(false).setVisible(false); if (c.body) c.body.enable = false; }); });
    const plats = (await colliders(page)).filter((p) => p.x0 < 7000);
    for (const p of plats) {
      await teleport(page, (p.x0 + p.x1) / 2, p.top - 36);
      await page.waitForTimeout(550); // `grounded` is stale for the first frame after a teleport: let the fall finish
      expect(await inGame(page, (s) => s.player.grounded), `grounded on ${p.id}`).toBe(true);
      const feet = await inGame(page, (s) => s.player.arcade.bottom);
      expect(feet, `feet on platform ${p.id}`).toBeGreaterThanOrEqual(p.top - 1.01);
      expect(feet, `feet on platform ${p.id}`).toBeLessThanOrEqual(p.top + 0.51);
    }
    await teleport(page, 300, S - 40);
    await page.waitForTimeout(550);
    expect(await inGame(page, (s) => s.player.arcade.bottom)).toBeCloseTo(S, 0);
  });

  test('platform edges: a body overlapping the edge by 2 px lands on it; with no overlap it falls past (no invisible wall or ledge)', async ({ page }) => {
    await openGame(page);
    await inGame(page, (s) => { s.chickens.forEach((c: any) => { c.defeated = true; c.setActive(false).setVisible(false); if (c.body) c.body.enable = false; }); });
    const plats = (await colliders(page)).filter((p) => p.x1 - p.x0 > 60 && p.x0 < 7000);
    const p = plats[0];
    const HALF = 8;
    for (const [cx, expectLand] of [[p.x0 - HALF + 2, true], [p.x1 + HALF - 2, true], [p.x0 - HALF - 2, false], [p.x1 + HALF + 2, false]] as const) {
      await teleport(page, cx, p.top - 30);
      await page.waitForTimeout(500);
      const st = await snapshot(page);
      const onIt = Math.abs(st.y - p.top) < 1.5;
      expect(onIt, `centre ${cx.toFixed(0)} (${expectLand ? 'overlaps' : 'misses'} ${p.id})`).toBe(expectLand);
    }
  });

  test('jumping into a platform from below passes through it (one-way), then lands on top', async ({ page }) => {
    await openGame(page);
    await inGame(page, (s) => { s.chickens.forEach((c: any) => { c.defeated = true; c.setActive(false).setVisible(false); if (c.body) c.body.enable = false; }); });
    const p = (await colliders(page)).find((q) => q.top === S - 40 && q.x0 > 1000)!; // pB1, 40 px up
    await teleport(page, (p.x0 + p.x1) / 2, S);
    await page.waitForTimeout(200);
    await inGame(page, (s) => { s.inputCtl.override = { jump: true }; });
    await page.waitForTimeout(700);
    await inGame(page, (s) => { s.inputCtl.override = null; });
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').player.grounded, null, { timeout: 3000 });
    const st = await snapshot(page);
    expect(Math.abs(st.y - p.top)).toBeLessThan(1.5); // came up through it and now stands on it
  });

  test('no tunnelling: falling at maximum speed from high above lands on thin platforms, the mover and the ground', async ({ page }) => {
    await openGame(page);
    await inGame(page, (s) => { s.chickens.forEach((c: any) => { c.defeated = true; c.setActive(false).setVisible(false); if (c.body) c.body.enable = false; }); });
    const plats = (await colliders(page)).filter((p) => p.x0 < 7000);
    for (const p of plats.slice(0, 6)) {
      await inGame(page, (s, a: { x: number; y: number }) => { s.player.arcade.reset(a.x, a.y); s.player.setPosition(a.x, a.y); s.camCx = a.x + 40; s.player.arcade.setVelocityY(450); }, { x: (p.x0 + p.x1) / 2, y: p.top - 130 });
      await page.waitForTimeout(900);
      const st = await snapshot(page);
      expect(st.grounded, `grounded on ${p.id}`).toBe(true);
      expect(Math.abs(st.y - p.top), `platform ${p.id}`).toBeLessThan(1.5);
    }
    // ground: from 150 px up at full speed
    await inGame(page, (s, y: number) => { s.player.arcade.reset(300, y); s.player.setPosition(300, y); s.camCx = 340; s.player.arcade.setVelocityY(450); }, S - 150);
    await page.waitForTimeout(1000);
    expect((await snapshot(page)).y).toBeCloseTo(S, 0);
  });

  test('the moving platform carries the player; jumping off keeps the carried speed', async ({ page }) => {
    await openGame(page);
    await inGame(page, (s) => { s.chickens.forEach((c: any) => { c.defeated = true; c.setActive(false).setVisible(false); if (c.body) c.body.enable = false; }); });
    const mx = await inGame(page, (s) => s.movers[0].zone.x);
    await teleport(page, mx, S - 30);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').player.grounded, null, { timeout: 2000 });
    const a = await inGame(page, (s) => ({ px: s.player.x, mx: s.movers[0].zone.x }));
    await page.waitForTimeout(1200);
    const b = await inGame(page, (s) => ({ px: s.player.x, mx: s.movers[0].zone.x, g: s.player.grounded }));
    expect(b.g).toBe(true);
    expect(Math.abs((b.px - a.px) - (b.mx - a.mx))).toBeLessThan(6); // moved together with the platform
    expect(Math.abs(b.mx - a.mx)).toBeGreaterThan(15); // and the platform really did move
  });
});
