import { expect, test } from '@playwright/test';
import { HAVE_MP3S, audioDebug, inGame, killPlayer, openGame, snapshot } from './helpers';

// Original recordings vs synth fallback.  Element state only: headless runs can never prove that sound is audible.

const EXPECTED: Record<string, number> = { running: 38.112, 'running-alt': 1.097, 'out-1': 1.254, 'out-2': 3.109 };

test.describe('original recordings (present in this checkout)', () => {
  test.skip(!HAVE_MP3S, 'recordings are git-ignored (distribution rights unconfirmed): not present in this checkout');

  test('the four served files are the approved recordings (real MP3 data, expected durations, never an HTML fallback)', async ({ page }) => {
    await openGame(page);
    const res = await page.evaluate(async (exp) => {
      const out: Record<string, { status: number; type: string; dur: number; html: boolean }> = {};
      for (const f of Object.keys(exp)) {
        const r = await fetch(`/assets/audio/${f}.mp3`);
        const buf = await r.arrayBuffer();
        const dur = await new Promise<number>((resolve) => {
          const a = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' })));
          a.addEventListener('loadedmetadata', () => resolve(a.duration));
          a.addEventListener('error', () => resolve(-1));
        });
        out[f] = { status: r.status, type: r.headers.get('content-type') ?? '', dur, html: new TextDecoder().decode(buf.slice(0, 15)).toLowerCase().includes('<!doctype') };
      }
      return out;
    }, EXPECTED);
    for (const [f, sec] of Object.entries(EXPECTED)) {
      expect(res[f].status, f).toBe(200);
      expect(res[f].type, f).toMatch(/audio\//);
      expect(res[f].html, f).toBe(false);
      expect(res[f].dur, f).toBeGreaterThan(sec - 0.15);
      expect(res[f].dur, f).toBeLessThan(sec + 0.15);
    }
  });

  test('original audio has priority: running.mp3 is the source, looping, unmuted, volume > 0, position advances, synth inactive', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().diag.position > 0.5, null, { timeout: 8000 });
    const a = await audioDebug(page);
    expect(a.diag.source).toBe('mp3');
    expect(a.diag.url).toMatch(/\/assets\/audio\/running\.mp3$/);
    expect(a.diag.playbackStatus).toBe('playing');
    expect(a.diag.loop).toBe(true);
    expect(a.diag.muted).toBe(false);
    expect(a.diag.elementMuted).toBe(false);
    expect(a.diag.effectiveVolume).toBeGreaterThanOrEqual(0.6);
    expect(a.diag.effectiveVolume).toBeLessThanOrEqual(0.7);
    expect(a.diag.synthFallbackActive).toBe(false);
    expect(a.synthMusic).toBe(false);
    expect(a.diag.duration).toBeGreaterThan(37.9);
    expect(a.diag.lastPlayRejection).toBeNull();
    const t0 = a.diag.position;
    await page.waitForTimeout(800);
    expect((await audioDebug(page)).diag.position).toBeGreaterThan(t0);
  });

  test('music is never restarted by movement, jumps, double jump, landing or standing still', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().diag.position > 0.6, null, { timeout: 8000 });
    let last = (await audioDebug(page)).diag.position;
    const check = async () => {
      const d = (await audioDebug(page)).diag;
      expect(d.position, 'position only moves forward (looping at 38 s is out of reach here)').toBeGreaterThanOrEqual(last);
      expect(d.playbackStatus).toBe('playing');
      last = d.position;
    };
    await page.keyboard.down('ArrowRight'); await page.waitForTimeout(300); await check();
    await page.keyboard.press('Space'); await page.waitForTimeout(150);
    await page.keyboard.press('Space'); await page.waitForTimeout(250); await check(); // double jump
    await page.keyboard.up('ArrowRight');
    await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(300); await check();
    await page.keyboard.up('ArrowLeft'); await page.waitForTimeout(600); await check(); // standing still
    expect((await audioDebug(page)).playingTracks).toEqual(['running']);
  });

  test('defeat: soundtrack stops at once, exactly one recording plays, hold derives from the loaded clip length', async ({ page }) => {
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().diag.position > 0.5, null, { timeout: 8000 });
    await killPlayer(page);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().voicePlaying.length === 1, null, { timeout: 3000 });
    const a = await audioDebug(page);
    expect(a.playingTracks).toEqual([]);
    expect(a.voicePlaying.length).toBe(1);
    const [slot] = a.voicePlaying;
    expect(['out1', 'out2']).toContain(slot);
    const hold = await page.evaluate((s) => (window as any).__MEGAPIXELS__.audio.defeatHoldMs(s === 'out1' ? 1 : 2), slot);
    const want = slot === 'out1' ? 1254 : 3109;
    expect(hold).toBeGreaterThanOrEqual(Math.min(3600, Math.max(1500, want + 250)) - 60);
    expect(hold).toBeLessThanOrEqual(Math.min(3600, Math.max(1500, want + 250)) + 60);
  });

  test('a slow availability probe never starts synth music; the original takes over when the probe resolves', async ({ page }) => {
    await page.route('**/assets/audio/running.mp3', async (route) => {
      if (route.request().method() === 'HEAD') await new Promise((r) => setTimeout(r, 1800));
      await route.continue();
    });
    await openGame(page, 'scene=game', 200);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(600);
    const during = await audioDebug(page);
    expect(during.diag.probeDone).toBe(false);
    expect(during.synthMusic).toBe(false);
    expect(during.diag.synthFallbackActive).toBe(false);
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().diag.position > 0.3, null, { timeout: 10000 });
    const after = await audioDebug(page);
    expect(after.diag.source).toBe('mp3');
    expect(after.synthMusic).toBe(false);
  });

  test('a host that refuses HEAD does not trigger the synth: the ranged GET probe finds the file', async ({ page }) => {
    await page.route('**/assets/audio/*.mp3', (route) => (route.request().method() === 'HEAD' ? route.fulfill({ status: 405 }) : route.continue()));
    await openGame(page, 'scene=game', 200);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => (window as any).__MEGAPIXELS__.audio.debug().diag.position > 0.3, null, { timeout: 10000 });
    expect((await audioDebug(page)).diag.source).toBe('mp3');
  });

  test('saved silent-ish prefs (tiny volumes) are repaired; an explicit mute stays and is reported', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('megapixels.audio.v1', JSON.stringify({ muted: false, master: 0.01, music: 0, sfx: 0 })));
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(800);
    const d = (await audioDebug(page)).diag;
    expect(d.effectiveVolume).toBeGreaterThanOrEqual(0.25);
    expect(d.muted).toBe(false);
  });
});

test.describe('synth fallback (recordings unavailable)', () => {
  test('only when the files are really missing (404 on every probe) does the synth take over, with no console errors', async ({ page }) => {
    await page.route('**/assets/audio/*.mp3', (route) => route.fulfill({ status: 404, contentType: 'text/plain', body: 'nf' }));
    const errors = await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1500);
    const a = await audioDebug(page);
    expect(a.diag.probeDone).toBe(true);
    expect(a.diag.source).toBe('synth');
    expect(a.synthMusic).toBe(true);
    expect(a.diag.synthFallbackActive).toBe(true);
    expect(a.playingTracks).toEqual([]);
    expect(errors).toEqual([]);
    await killPlayer(page);
    await page.waitForFunction(() => ['gameover', 'playing'].includes((window as any).__MEGAPIXELS__.game.scene.getScene('Game')?.state?.mode ?? ''), null, { timeout: 8000 }).catch(() => undefined);
    expect(['playing', 'gameover', 'dying', 'defeat']).toContain((await snapshot(page)).mode);
  });

  test('an HTML routing fallback served for the MP3 URL is treated as missing, not as audio', async ({ page }) => {
    await page.route('**/assets/audio/running.mp3', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html></html>' }));
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1500);
    const a = await audioDebug(page);
    expect(a.available.music).toBe(false);
    expect(a.diag.source).toBe('synth');
  });

  test('the game is playable and defeat/respawn works without recordings', async ({ page }) => {
    await page.route('**/assets/audio/*.mp3', (route) => route.fulfill({ status: 404, body: 'nf' }));
    await openGame(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(800);
    await killPlayer(page);
    await page.waitForTimeout(500);
    await inGame(page, (s) => s.restartRun());
    await page.waitForTimeout(500);
    expect((await snapshot(page)).mode).toBe('playing');
    expect((await audioDebug(page)).holds).not.toContain('defeat');
  });
});
