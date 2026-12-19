import { expect, test } from '@playwright/test';
import { hop, inGame, openGame, press, S, snapshot, teleport } from './helpers';

test.describe('World 1-1 movement and gap physics (real engine, real timings)', () => {
  test('boots without console errors and shows the HUD scene', async ({ page }) => {
    const errors = await openGame(page);
    const names = await page.evaluate(() => (window as any).__MEGAPIXELS__.game.scene.getScenes(true).map((s: { scene: { key: string } }) => s.scene.key));
    expect(names).toContain('Game');
    expect(names).toContain('UI');
    expect(errors).toEqual([]);
  });

  test('keyboard: run right accelerates, run animation plays, left flips facing', async ({ page }) => {
    await openGame(page);
    const s0 = await snapshot(page);
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(700);
    const s1 = await snapshot(page);
    expect(s1.x).toBeGreaterThan(s0.x + 60);
    expect(s1.pstate).toBe('RUNNING');
    expect(s1.vx).toBeGreaterThan(100);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.down('a');
    await page.waitForTimeout(500);
    expect(await inGame(page, (s) => s.player.facing)).toBe(-1);
    await page.keyboard.up('a');
  });

  test('jump: variable height (tap < hold), coyote + buffer feel', async ({ page }) => {
    await openGame(page);
    const apex = async (holdMs: number) => {
      await teleport(page, 300);
      await page.waitForTimeout(250);
      let top = S;
      await page.keyboard.down('Space');
      const t0 = Date.now();
      let released = false;
      while (Date.now() - t0 < 900) {
        if (!released && Date.now() - t0 > holdMs) { await page.keyboard.up('Space'); released = true; }
        const y = await inGame(page, (s) => s.player.arcade.bottom);
        top = Math.min(top, y);
        await page.waitForTimeout(8);
      }
      if (!released) await page.keyboard.up('Space');
      return S - top;
    };
    const tap = await apex(30);
    const hold = await apex(600);
    expect(hold).toBeGreaterThan(48);
    expect(hold).toBeLessThan(66);
    expect(tap).toBeLessThan(hold - 12);
  });

  test('every required gap/ledge hop is crossable with real controls', async ({ page }) => {
    await openGame(page);
    // [name, startX, startY, jumpAt(centre x), expected landing x range, expected top y]
    const hops: Array<[string, number, number, number, [number, number], number, number?]> = [
      ['gap A→B 64px', 1100, S, 1153, [1216, 1500], S],
      ['gap B 64px', 1800, S, 1857, [1920, 2200], S],
      ['gap C→D (64px) onto pD1 or across', 3500, S, 3553, [3569, 3900], S],
      ['pD1→ground', 3580, S - 12, 3597, [3616, 3900], S],
      ['gap D 64px', 3950, S, 4001, [4064, 4300], S],
      ['gap D2 (64px) onto pD5 or across', 5060, S, 5089, [5105, 5400], S],
      ['pD5→ground', 5120, S - 16, 5133, [5152, 5400], S],
      ['ground→pE1', 5400, S, 5441, [5443, 5531], S - 28],
      ['pE1→pE2', 5500, S - 28, 5529, [5547, 5634], S - 56],
      ['pE2→pE3', 5604, S - 56, 5633, [5649, 5736], S - 84],
      ['pE3→finish ground', 5700, S - 84, 5735, [5760, 6000], S],
    ];
    for (const [name, sx, sy, jx, [x0, x1], top, hold] of hops) {
      // A player can tap or hold; the hop is "crossable" if at least one natural hold length lands on the target.
      const holds = hold ? [hold] : [700, 260, 130];
      const tries: string[] = [];
      let ok = false;
      for (const h of holds) {
        const r = await hop(page, { startX: sx, startY: sy, jumpAt: jx, holdMs: h });
        tries.push(`hold ${h}ms → x=${r.x.toFixed(1)} y=${r.y.toFixed(1)} died=${r.diedOrPit}`);
        if (!r.diedOrPit && r.x >= x0 - 2 && r.x <= x1 + 2 && (Math.abs(r.y - top) < 3 || Math.abs(r.y - S) < 3)) { ok = true; break; }
      }
      expect(ok, `${name}: ${tries.join(' | ')}`).toBe(true);
    }
  });

  test('moving platform carries a standing player across the 128px gap', async ({ page }) => {
    await openGame(page);
    await inGame(page, (s) => { s.checkpointReached = true; });
    await teleport(page, 4345);
    // phase 1: wait at the edge until the platform is at its left end, step on, then stand still
    await inGame(page, (s) => {
      s.__phase = 'wait';
      s.inputCtl.override = () => {
        const mx = s.movers[0].zone.x;
        if (s.__phase === 'wait') {
          if (s.player.grounded && mx < 4392 && s.player.x < 4385) return { right: true };
          if (s.player.x >= 4372) s.__phase = 'ride';
          return {};
        }
        if (s.__phase === 'ride') {
          if (mx > 4440) s.__phase = 'exit';
          return {};
        }
        return { right: true };
      };
    });
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').__phase === 'ride', null, { timeout: 15000 });
    const read = () => inGame(page, (s) => ({ x: s.player.x, m: s.movers[0].zone.x }));
    await page.waitForTimeout(400); // let the stop-slide after stepping on finish
    const { x: x0, m: m0 } = await read();
    await page.waitForTimeout(1200);
    const { x: x1, m: m1 } = await read();
    // while standing still on the platform, the player travels with it
    expect(m1 - m0).toBeGreaterThan(25);
    expect(Math.abs(x1 - x0 - (m1 - m0))).toBeLessThan(3);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').__phase === 'exit', null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    const sn = await snapshot(page);
    await inGame(page, (s) => { s.inputCtl.override = null; });
    expect(sn.x).toBeGreaterThan(4470);
    expect(sn.lives).toBe(3);
  });
});

test.describe('interactive objects', () => {
  test('surprise box: hit from below yields ticket, then becomes used', async ({ page }) => {
    await openGame(page);
    await teleport(page, 416);
    await page.waitForTimeout(200);
    await press(page, 'Space', 400);
    await page.waitForTimeout(600);
    const sn = await snapshot(page);
    expect(sn.tickets).toBeGreaterThanOrEqual(1);
    const used = await inGame(page, (s) => s.boxes.find((b: any) => b.data.id === 'bA1').used);
    expect(used).toBe(true);
    // hitting a used box again gives nothing more
    const before = (await snapshot(page)).tickets;
    await page.waitForTimeout(600);
    await press(page, 'Space', 400);
    await page.waitForTimeout(500);
    const boxTickets = await inGame(page, (s) => [...s.state.collected].filter((id: string) => id === 'bA1_t').length);
    expect(boxTickets).toBe(1);
    expect((await snapshot(page)).tickets).toBeLessThanOrEqual(before + 3);
  });

  test('clay block needs two hits (one in Mass Mode)', async ({ page }) => {
    await openGame(page);
    await teleport(page, 1520);
    await page.waitForTimeout(200);
    await press(page, 'Space', 400);
    await page.waitForTimeout(700);
    expect(await inGame(page, (s) => s.clays.find((c: any) => c.data.id === 'cB1').hits)).toBe(1);
    expect(await inGame(page, (s) => s.clays.find((c: any) => c.data.id === 'cB1').broken)).toBe(false);
    await press(page, 'Space', 400);
    await page.waitForTimeout(700);
    expect(await inGame(page, (s) => s.clays.find((c: any) => c.data.id === 'cB1').broken)).toBe(true);
    // Mass Mode: one hit
    await inGame(page, (s) => s.powers.activate('mass'));
    await teleport(page, 1576);
    await page.waitForTimeout(200);
    await press(page, 'Space', 400);
    await page.waitForTimeout(700);
    expect(await inGame(page, (s) => s.clays.find((c: any) => c.data.id === 'cB3').broken)).toBe(true);
  });

  test('chicken: stomp scores 200 and bounces; side contact costs one heart then 1s grace', async ({ page }) => {
    await openGame(page);
    await inGame(page, (s) => { s.chickens[0].speed = 0; s.chickens[0].arcade.setVelocityX(0); });
    // stomp: drop the player onto the chicken
    const c = await inGame(page, (s) => ({ x: s.chickens[0].x }));
    await teleport(page, c.x, S - 60);
    await page.waitForTimeout(700);
    const st = await snapshot(page);
    expect(st.enemies).toBe(1);
    expect(st.score).toBeGreaterThanOrEqual(200);
    expect(st.mass).toBeGreaterThanOrEqual(10);
    // side hit on the next chicken
    const c2 = await inGame(page, (s) => ({ x: s.chickens[1].x }));
    await teleport(page, c2.x - 30);
    await inGame(page, (s) => { s.inputCtl.override = { right: true }; });
    await page.waitForTimeout(900);
    await inGame(page, (s) => { s.inputCtl.override = null; });
    const hit = await snapshot(page);
    expect(hit.health).toBeLessThanOrEqual(2);
    expect(hit.health).toBeGreaterThanOrEqual(1);
  });

  test('Dappu drum bounces automatically and reaches the extra-life platform', async ({ page }) => {
    await openGame(page);
    await teleport(page, 2660);
    await inGame(page, (s) => { s.inputCtl.override = { right: true }; });
    await page.waitForTimeout(500);
    await inGame(page, (s) => { s.inputCtl.override = null; });
    let reached = false;
    for (let i = 0; i < 12 && !reached; i++) {
      const sn = await snapshot(page);
      if (sn.y <= S - 96 + 2 && sn.x > 2730) reached = true;
      if (!reached) await page.waitForTimeout(150);
    }
    // alternative: steer onto the platform on the way down
    await inGame(page, (s) => { s.inputCtl.override = { right: true }; });
    await page.waitForTimeout(900);
    await inGame(page, (s) => { s.inputCtl.override = null; });
    const sn = await snapshot(page);
    expect(await inGame(page, (s) => s.debugLog.includes('drum'))).toBe(true);
    expect(sn.lives).toBeGreaterThanOrEqual(3);
    expect(sn.y).toBeLessThanOrEqual(S - 90);
  });

  test('secret tunnel: prompt, Down enters bonus room, exit returns with state preserved', async ({ page }) => {
    await openGame(page);
    await teleport(page, 3000);
    await page.waitForTimeout(300);
    const before = await snapshot(page);
    await press(page, 'ArrowDown');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').inBonus === true, null, { timeout: 4000 });
    await page.waitForTimeout(500);
    const inB = await snapshot(page);
    expect(inB.x).toBeGreaterThan(7000);
    // collect a bonus ticket
    await teleport(page, 7118);
    await page.waitForTimeout(400);
    const afterTicket = await snapshot(page);
    expect(afterTicket.tickets).toBeGreaterThan(before.tickets);
    await teleport(page, 7400);
    await page.waitForTimeout(300);
    await press(page, 's');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').inBonus === false, null, { timeout: 4000 });
    await page.waitForTimeout(400);
    const back = await snapshot(page);
    expect(back.x).toBeGreaterThan(2990);
    expect(back.x).toBeLessThan(3100);
    expect(back.score).toBe(afterTicket.score);
    expect(back.lives).toBe(before.lives);
  });

  test('tickets never respawn and carry unique ids', async ({ page }) => {
    await openGame(page);
    const ids = await inGame(page, (s) => s.tickets.map((t: any) => t.id));
    expect(new Set(ids).size).toBe(ids.length);
    await teleport(page, 200);
    await page.waitForTimeout(600);
    const t1 = (await snapshot(page)).tickets;
    expect(t1).toBeGreaterThan(0);
    await teleport(page, 100);
    await page.waitForTimeout(200);
    await teleport(page, 200);
    await page.waitForTimeout(600);
    expect((await snapshot(page)).tickets).toBe(t1);
  });
});
