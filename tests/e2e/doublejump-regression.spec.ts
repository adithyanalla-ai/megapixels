import { expect, test, type Page } from '@playwright/test';
import { inGame, killPlayer, openGame, S, snapshot, teleport } from './helpers';

const st = (page: Page) =>
  inGame(page, (s) => ({ jumps: s.player.model.jumpCount as number, vy: s.player.arcade.velocity.y as number, y: s.player.arcade.bottom as number, x: s.player.x as number, grounded: s.player.grounded as boolean, lives: s.state.lives as number }));

const tap = async (page: Page, hold = 60) => {
  await page.keyboard.down('Space');
  await page.waitForTimeout(hold);
  await page.keyboard.up('Space');
};

const tap2 = async (page: Page, key: string, hold = 90) => {
  await page.keyboard.down(key);
  await page.waitForTimeout(hold);
  await page.keyboard.up(key);
};

/** Unlock audio / input with a harmless key, then stand still. */
async function ready(page: Page, query = 'scene=game') {
  const errors = await openGame(page, query);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.up('ArrowLeft');
  return errors;
}

/** First jump, second jump, a blocked third press, then wait for the landing: counter must be back to 0. */
async function pairThenBlocked(page: Page) {
  await tap(page, 200);
  await page.waitForTimeout(80);
  expect((await st(page)).jumps).toBe(1);
  await tap(page, 60);
  await page.waitForTimeout(30);
  expect((await st(page)).jumps).toBe(2);
  await page.waitForTimeout(100);
  const before = await st(page);
  await tap(page, 60);
  await page.waitForTimeout(20);
  const after = await st(page);
  expect(after.jumps).toBe(2);
  expect(after.vy).toBeGreaterThanOrEqual(before.vy - 1);
}

test.describe('double jump regressions (desktop)', () => {
  test('moving platform: two jumps from it, a blocked third, and landing back on it resets the counter', async ({ page }) => {
    const errors = await ready(page);
    const mover = await inGame(page, (s) => ({ x: s.movers[0].zone.x as number }));
    await teleport(page, mover.x, S - 30);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').player.grounded, null, { timeout: 4000 });
    expect((await st(page)).jumps).toBe(0);
    expect((await st(page)).lives).toBe(3);
    await tap(page, 200);
    await page.waitForTimeout(80);
    await tap(page, 60);
    await page.waitForTimeout(30);
    expect((await st(page)).jumps).toBe(2);
    // bring the player back over the (moving) platform and let it land on it
    const m2 = await inGame(page, (s) => s.movers[0].zone.x as number);
    await teleport(page, m2, S - 40);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').player.grounded, null, { timeout: 4000 });
    const landed = await st(page);
    expect(landed.jumps).toBe(0);
    expect(landed.lives).toBe(3);
    await pairThenBlocked(page);
    expect(errors).toEqual([]);
  });

  test('wooden platform: the second jump reaches a platform one jump cannot, and landing on it resets', async ({ page }) => {
    await ready(page);
    const p = { x: 1412, top: S - 72 };
    // control: a single full jump from directly below stays on the ground
    await teleport(page, p.x, S);
    await page.waitForTimeout(300);
    await tap(page, 300);
    await page.waitForTimeout(1300);
    let s1 = await st(page);
    expect(s1.grounded).toBe(true);
    expect(Math.abs(s1.y - S)).toBeLessThan(3);
    // two jumps, second at the apex of the first
    await tap(page, 250);
    await page.waitForTimeout(40);
    await tap(page, 400);
    await page.waitForTimeout(1400);
    s1 = await st(page);
    expect(s1.grounded).toBe(true);
    expect(Math.abs(s1.y - p.top)).toBeLessThan(3);
    expect(s1.jumps).toBe(0);
  });

  test('surprise box: hitting it with the second jump pays out once and the player falls back (no extra jump)', async ({ page }) => {
    await ready(page);
    await teleport(page, 2260);
    await page.waitForTimeout(300);
    const t0 = (await snapshot(page)).tickets;
    await tap(page, 200);
    await page.waitForTimeout(60);
    await tap(page, 300); // second jump: the head meets the box
    await page.waitForTimeout(120);
    await tap(page, 60); // a third press right away: ignored
    await page.waitForTimeout(100);
    const used = await inGame(page, (s) => s.boxes.find((b: any) => b.data.id === 'bC1').used as boolean);
    expect(used).toBe(true);
    expect((await snapshot(page)).tickets).toBe(t0 + 1);
    expect((await st(page)).jumps).toBeLessThanOrEqual(2);
    await page.waitForTimeout(1300);
    expect((await st(page)).jumps).toBe(0);
    expect((await snapshot(page)).tickets).toBe(t0 + 1); // paid exactly once
  });

  test('clay block: a double jump from below breaks the revealing block once; the counter resets on landing', async ({ page }) => {
    await ready(page);
    await teleport(page, 1548);
    await page.waitForTimeout(300);
    const t0 = (await snapshot(page)).tickets;
    await tap(page, 200);
    await page.waitForTimeout(60);
    await tap(page, 300);
    await page.waitForTimeout(300);
    const hit = await inGame(page, (s) => { const c = s.clays.find((k: any) => k.data.id === 'cB2'); return { hits: c.hits as number, broken: c.broken as boolean }; });
    expect(hit.hits + (hit.broken ? 1 : 0)).toBeGreaterThan(0);
    await page.waitForTimeout(1400);
    expect((await st(page)).jumps).toBe(0);
    expect((await snapshot(page)).tickets).toBeGreaterThanOrEqual(t0);
  });

  test('chicken stomp: the bounce counts as the first jump, exactly one air jump follows, the third is blocked', async ({ page }) => {
    await ready(page);
    await teleport(page, 700); // away from kA1 so it is not hit by accident
    const cx = await inGame(page, (s) => s.chickens[0].x as number);
    await teleport(page, cx, S - 70);
    let bounced = false;
    for (let i = 0; i < 40 && !bounced; i++) {
      await page.waitForTimeout(25);
      bounced = (await st(page)).vy < -150;
    }
    expect(bounced).toBe(true);
    expect((await snapshot(page)).enemies).toBe(1);
    expect((await st(page)).jumps).toBe(1);
    await page.waitForTimeout(100);
    await tap(page, 60);
    await page.waitForTimeout(30);
    expect((await st(page)).jumps).toBe(2);
    const before = (await st(page)).vy;
    await tap(page, 60);
    expect((await st(page)).vy).toBeGreaterThanOrEqual(before - 1);
    await page.waitForTimeout(1500);
    expect((await st(page)).jumps).toBe(0);
  });

  test('secret tunnel: counters are clean after entering and leaving; jumps work in the bonus room and it cannot be left sideways', async ({ page }) => {
    const errors = await ready(page);
    await teleport(page, 3000);
    await page.waitForTimeout(300);
    await tap(page, 200);
    await page.waitForTimeout(60);
    await tap(page, 60);
    await page.waitForTimeout(1500); // land
    expect((await st(page)).jumps).toBe(0);
    await tap2(page, 'ArrowDown');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').inBonus, null, { timeout: 4000 });
    await page.waitForTimeout(500);
    expect((await st(page)).jumps).toBe(0);
    await pairThenBlocked(page);
    await page.waitForTimeout(1400);
    // run left and right through the room with double jumps: it never leaves its walls
    const room = await inGame(page, (s) => ({ lo: s.level.bonus.originX as number, hi: (s.level.bonus.originX + s.level.bonus.width) as number }));
    for (const key of ['ArrowRight', 'ArrowLeft']) {
      await page.keyboard.down(key);
      for (let i = 0; i < 14; i++) {
        await tap(page, 120);
        await page.waitForTimeout(40);
        await tap(page, 60);
        await page.waitForTimeout(250);
        const p = await st(page);
        expect(p.x).toBeGreaterThanOrEqual(room.lo);
        expect(p.x).toBeLessThanOrEqual(room.hi);
      }
      await page.keyboard.up(key);
    }
    await teleport(page, await inGame(page, (s) => s.level.bonus.exitX as number));
    await page.waitForTimeout(400);
    await tap2(page, 'ArrowDown');
    await page.waitForFunction(() => !(window as any).__MEGAPIXELS__.game.scene.getScene('Game').inBonus, null, { timeout: 4000 });
    await page.waitForTimeout(500);
    expect((await st(page)).jumps).toBe(0);
    expect(errors).toEqual([]);
  });

  test('checkpoint respawn: a held jump key does not leak into the respawn; the new life gets its own pair of jumps', async ({ page }) => {
    await ready(page);
    await teleport(page, 3400); // past the checkpoint at 3340
    await page.waitForTimeout(600);
    expect(await inGame(page, (s) => s.checkpointReached)).toBe(true);
    await tap(page, 200);
    await page.waitForTimeout(60);
    await tap(page, 60);
    await page.keyboard.down('Space'); // keep holding through the death
    await killPlayer(page);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 8000 });
    await page.waitForTimeout(300);
    const r = await st(page);
    expect(Math.abs(r.x - 3340)).toBeLessThan(6);
    expect(r.jumps).toBe(0); // the key is still held but it is not a fresh press
    await page.keyboard.up('Space');
    await page.waitForTimeout(300);
    await pairThenBlocked(page);
  });

  test('Mega Mass Mode: two jumps, a blocked third, normal reset on landing', async ({ page }) => {
    await ready(page);
    await teleport(page, 300);
    await page.waitForTimeout(300);
    await inGame(page, (s) => s.powers.activate('mass'));
    expect(await inGame(page, (s) => s.powers.isActive('mass'))).toBe(true);
    await pairThenBlocked(page);
    await page.waitForTimeout(1500);
    const s = await st(page);
    expect(s.jumps).toBe(0);
    expect(s.lives).toBe(3);
  });

  test('mashing the key never produces a third kick before landing, and never blows past the first-jump physics', async ({ page }) => {
    await ready(page);
    await teleport(page, 300);
    await page.waitForTimeout(300);
    await inGame(page, (s) => {
      // Wrap the movement model: every call that produces a jump impulse (exactly -340 or -265) is a kick; the
      // episode counter restarts only when the model itself is told the player is on the ground.
      const rec: any = { kicks: 0, violations: 0, ep: 0, maxJumps: 0 };
      (window as any).__kick = rec;
      const m = s.player.model;
      const orig = m.update.bind(m);
      m.update = (dt: number, input: unknown, grounded: boolean, vx: number, vy: number, ...rest: unknown[]) => {
        if (grounded && vy >= -1) rec.ep = 0;
        const out = (orig as any)(dt, input, grounded, vx, vy, ...rest);
        if (out.vy === -340 || out.vy === -265) { rec.kicks++; rec.ep++; if (rec.ep > 2) rec.violations++; }
        rec.maxJumps = Math.max(rec.maxJumps, m.jumpCount);
        return out;
      };
    });
    const t0 = Date.now();
    let down = false;
    while (Date.now() - t0 < 5000) {
      if (down) await page.keyboard.up('Space'); else await page.keyboard.down('Space');
      down = !down;
      await page.waitForTimeout(40 + Math.floor(Math.random() * 90));
    }
    if (down) await page.keyboard.up('Space');
    await page.waitForTimeout(1500);
    const rec = await page.evaluate(() => (window as any).__kick);
    expect(rec.kicks).toBeGreaterThan(6);
    expect(rec.violations).toBe(0);
    expect(rec.maxJumps).toBe(2);
  });
});

test.describe('level integrity with the second jump (desktop)', () => {
  test('the Dappu-only reward platform cannot be reached by any double jump timing; the drum still gets there', async ({ page }) => {
    await ready(page);
    const platTop = S - 96;
    let best = 0;
    for (const d of [200, 260, 300, 340, 380]) {
      await teleport(page, 2790, S);
      await page.waitForTimeout(300);
      const r = await inGame(page, (s, a) => new Promise<number>((resolve) => {
        const t0 = performance.now();
        let top = 0;
        s.inputCtl.override = () => { const t = performance.now() - t0; return { jump: t < a.d || (t >= a.d + 40 && t < a.d + 500) }; };
        const iv = setInterval(() => {
          top = Math.max(top, a.S - s.player.arcade.bottom);
          if (performance.now() - t0 > 1800) { clearInterval(iv); s.inputCtl.override = null; resolve(top); }
        }, 6);
      }), { d, S });
      best = Math.max(best, r);
    }
    expect(best).toBeGreaterThan(70); // the sweep really jumped twice
    expect(best).toBeLessThan(S - platTop - 3);
    // with the drum (x 2690) the same platform is reachable
    await teleport(page, 2690, S - 20);
    let top = 0;
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(30);
      top = Math.max(top, S - (await st(page)).y);
    }
    expect(top).toBeGreaterThan(S - platTop);
  });

  test('the level walls hold: running and double-jumping into either end never leaves the level', async ({ page }) => {
    await ready(page);
    const width = await inGame(page, (s) => s.level.width as number);
    for (const [start, key, check] of [[width - 200, 'ArrowRight', (x: number) => x <= width], [200, 'ArrowLeft', (x: number) => x >= 0]] as const) {
      await teleport(page, start);
      await page.waitForTimeout(300);
      await page.keyboard.down(key);
      for (let i = 0; i < 12; i++) {
        await tap(page, 200);
        await page.waitForTimeout(60);
        await tap(page, 60);
        await page.waitForTimeout(300);
        const p = await st(page);
        expect(check(p.x), `${key} x=${p.x}`).toBe(true);
      }
      await page.keyboard.up(key);
    }
  });

  test('the 320 px final gap still cannot be cleared by one run-and-double-jump (the steps are still needed)', async ({ page }) => {
    await ready(page);
    let farthest = 0;
    for (const d of [220, 300, 380]) {
      await teleport(page, 5400);
      await page.waitForTimeout(300);
      const r = await inGame(page, (s, a) => new Promise<number>((resolve) => {
        const t0 = performance.now();
        let reach = 0;
        let armed = false;
        s.inputCtl.override = () => {
          const t = performance.now() - t0;
          if (!armed && s.player.x > 5410) { armed = true; (a as any).t1 = t; }
          const t1 = (a as any).t1 ?? 1e9;
          return { right: true, jump: armed && (t - t1 < a.d || (t - t1 >= a.d + 40 && t - t1 < a.d + 500)) };
        };
        const iv = setInterval(() => {
          if (s.player.arcade.bottom > a.S - 20 && s.player.x > 5440 && s.player.y < a.S + 40) reach = Math.max(reach, s.player.x);
          if (performance.now() - t0 > 2500 || s.player.y > 290) { clearInterval(iv); s.inputCtl.override = null; resolve(reach); }
        }, 6);
      }), { d, S });
      farthest = Math.max(farthest, r);
      await page.waitForTimeout(500);
    }
    // never reaches the far ground (x >= 5760); the steps (x 5484..5692) are the way across
    expect(farthest).toBeLessThan(5760);
  });

  test('the 128 px moving-platform gap: a single jump still needs the mover (the double-jump shortcut is optional, see README)', async ({ page }) => {
    await ready(page);
    for (const k of [0, 6, 0]) {
      await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === 'playing', null, { timeout: 9000 });
      await teleport(page, 4280);
      await inGame(page, (sc) => { sc.player.invulnerableMs = 60000; });
      await page.waitForTimeout(350);
      const r = await inGame(page, (s, a) => new Promise<{ endX: number; fell: boolean; moverX: number }>((resolve) => {
        const t0 = performance.now();
        let t1 = -1;
        let took = false;
        s.inputCtl.override = () => {
          const t = performance.now() - t0;
          if (t1 < 0 && s.player.x >= a.edge - a.k) t1 = t;
          return { right: true, jump: t1 >= 0 && t - t1 < 520 }; // one full jump, run held
        };
        const iv = setInterval(() => {
          const g = s.player.grounded;
          if (!took && !g && t1 >= 0) took = true;
          const landed = took && g;
          if (landed || s.player.y > 290 || performance.now() - t0 > 3500) { clearInterval(iv); s.inputCtl.override = null; resolve({ endX: s.player.x, fell: s.player.y > 290, moverX: s.movers[0].zone.x }); }
        }, 4);
      }), { edge: 4352, k });
      // it either lands on the mover or (if the mover is at the other end of its track) falls: never on the far ground.
      // The mover's right end (track end 4454 + half its 85 px width) reaches x≈4497, i.e. it overlaps the far ledge's x-range,
      // so "on the mover" is decided by the mover's own position, not by a fixed x bound.
      if (!r.fell) {
        expect(r.endX).toBeGreaterThan(4352);
        const onMover = Math.abs(r.endX - r.moverX) <= 85.5 / 2 + 8;
        expect(r.endX < 4480 || onMover, `landed at ${r.endX.toFixed(1)} with the mover at ${r.moverX.toFixed(1)}`).toBe(true);
      }
      await page.waitForTimeout(500);
    }
  });
});
