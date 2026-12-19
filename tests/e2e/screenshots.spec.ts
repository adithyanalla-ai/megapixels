import { test, type Page } from '@playwright/test';
import { inGame, openGame, teleport, killPlayer, press } from './helpers';

 
// Screenshot capture (not an assertion suite): `npm run screenshots` writes PNGs to docs/screenshots/<project>/.
const shot = async (page: Page, project: string, name: string) =>
  page.screenshot({ path: `docs/screenshots/${project}/${name}.png` });

test('capture screenshots', async ({ page }, info) => {
  test.setTimeout(180_000);
  const p = info.project.name;
  const touch = p.startsWith('mobile') ? '&touch=1' : '';

  await openGame(page, `debug=1${touch}`, 900);
  await shot(page, p, '01-menu');

  await page.keyboard.press('Enter');
  await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.isActive('Game'));
  await page.waitForTimeout(700);
  await shot(page, p, '02-intro-banner');
  await page.waitForTimeout(2600);

  const stops: Array<[string, number, number?]> = [
    ['03-section-a-start', 120], ['04-section-a-boxes', 640], ['05-section-b-clay-drum', 1500],
    ['06-section-c-coconuts', 2650], ['07-checkpoint-interval', 3330], ['08-section-d-mover', 3900],
    ['09-section-e-climb', 5560], ['10-cinema-goal', 6480],
  ];
  for (const [name, x] of stops) {
    await teleport(page, x);
    await page.waitForTimeout(900);
    await shot(page, p, name);
  }

  // tunnel + bonus room
  const tx = await inGame(page, (s) => s.level.tunnel.x);
  await teleport(page, tx);
  await page.waitForTimeout(600);
  await shot(page, p, '11-tunnel-prompt');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(1300);
  await shot(page, p, '12-bonus-room');
  await teleport(page, await inGame(page, (s) => s.level.bonus.exitX));
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(1200);

  // mass mode + chai
  await inGame(page, (s) => { s.powers.activate('chai'); s.state.addMass(100); });
  await teleport(page, 1100);
  await page.waitForTimeout(700);
  await shot(page, p, '13-mass-mode-chai');
  await inGame(page, (s) => { s.powers.clear(); });

  // pause
  await page.keyboard.press('p');
  await page.waitForTimeout(400);
  await shot(page, p, '14-pause');
  await page.keyboard.press('p');
  await page.waitForTimeout(300);

  // defeat + game over (fresh run: the level-complete state above would ignore a kill)
  await inGame(page, (s) => s.restartRun());
  await page.waitForFunction(() => !!(window as any).__MEGAPIXELS__.game.scene.getScene('Game')?.player);
  await page.waitForTimeout(3000); // let the WORLD 1-1 intro banner clear
  const mode = (m: string) => page.waitForFunction((w) => (window as any).__MEGAPIXELS__.game.scene.getScene('Game').mode === w, m, { timeout: 8000 });
  await teleport(page, 1000);
  await killPlayer(page);
  await page.waitForTimeout(350);
  await shot(page, p, '15-defeat-animation');
  for (let i = 0; i < 3; i++) {
    if (i > 0) { await killPlayer(page); await page.waitForTimeout(350); }
    await page.waitForTimeout(500);
    await page.keyboard.down('Space'); // continue (skips the rest of the defeat clip)
    await page.waitForTimeout(90);
    await page.keyboard.up('Space');
    await mode(i < 2 ? 'playing' : 'gameover');
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(500);
  await shot(page, p, '16-game-over');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);

  // completion
  await teleport(page, 6630);
  await page.waitForFunction(() => (window as any).__MEGAPIXELS__.game.scene.getScene('UI').overlay?.kind === 'complete', null, { timeout: 15000 });
  await page.waitForTimeout(500);
  await shot(page, p, '17-completion');
  void press;
});
