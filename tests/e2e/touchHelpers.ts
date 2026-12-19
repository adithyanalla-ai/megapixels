import type { CDPSession, Page } from '@playwright/test';

/**
 * Real multitouch through the browser's input pipeline (CDP Input.dispatchTouchEvent): the page receives genuine
 * touchstart/touchmove/touchend *and* pointer events with pointerType "touch", touch-action rules and pointer
 * capture included — not synthetic dispatchEvent calls.
 */
export class Fingers {
  private pts = new Map<number, { x: number; y: number }>();
  private constructor(private cdp: CDPSession, private page: Page) {}

  static async attach(page: Page): Promise<Fingers> {
    return new Fingers(await page.context().newCDPSession(page), page);
  }

  // CDP semantics (same as Puppeteer's touch handles): each event lists only the touch point(s) it concerns.
  private point(id: number) {
    const p = this.pts.get(id)!;
    return { x: p.x, y: p.y, id, radiusX: 4, radiusY: 4, force: 1 };
  }

  async down(id: number, x: number, y: number): Promise<void> {
    this.pts.set(id, { x, y });
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [this.point(id)] });
  }

  async move(id: number, x: number, y: number): Promise<void> {
    this.pts.set(id, { x, y });
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [this.point(id)] });
  }

  async up(id: number): Promise<void> {
    const pt = this.point(id);
    this.pts.delete(id);
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [pt] });
  }

  async cancel(): Promise<void> {
    this.pts.clear();
    await this.cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  }

  /** Straight-line drag in ~16 ms steps. */
  async drag(id: number, to: [number, number], ms = 110): Promise<void> {
    const from = this.pts.get(id)!;
    const steps = Math.max(2, Math.round(ms / 16));
    for (let i = 1; i <= steps; i++) {
      await this.move(id, from.x + ((to[0] - from.x) * i) / steps, from.y + ((to[1] - from.y) * i) / steps);
      await this.page.waitForTimeout(ms / steps);
    }
  }

  async tap(id: number, x: number, y: number, holdMs = 50): Promise<void> {
    await this.down(id, x, y);
    await this.page.waitForTimeout(holdMs);
    await this.up(id);
  }

  async swipe(id: number, from: [number, number], to: [number, number], ms = 110, lift = true): Promise<void> {
    await this.down(id, from[0], from[1]);
    await this.drag(id, to, ms);
    if (lift) await this.up(id);
  }
}

/** Page-side jump/airtime recorder so tests can count discrete jumps and measure apex height. */
export async function installJumpRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const scene = (window as any).__MEGAPIXELS__.game.scene.getScene('Game');
    const rec = { jumps: 0, apex: 0, startY: 0 };
    let wasGrounded = scene.player.grounded;
    setInterval(() => {
      const g = scene.player.grounded;
      if (wasGrounded && !g && scene.player.arcade.velocity.y < 0) { rec.jumps++; rec.startY = scene.player.y; rec.apex = 0; }
      if (!g) rec.apex = Math.max(rec.apex, rec.startY - scene.player.y);
      wasGrounded = g;
    }, 8);
    (window as any).__rec = rec;
  });
}

export const jumpRec = (page: Page) => page.evaluate(() => ({ ...(window as any).__rec }) as { jumps: number; apex: number; startY: number });

/** Centre of the visible game canvas plus the whole-screen size, in CSS pixels. */
export async function surface(page: Page) {
  return page.evaluate(() => {
    const c = document.querySelector('#game-parent canvas')!.getBoundingClientRect();
    return { cx: c.x + c.width / 2, cy: c.y + c.height / 2, cw: c.width, ch: c.height, left: c.x, top: c.y, vw: window.innerWidth, vh: window.innerHeight };
  });
}

/** Screen position of a logical (480x270) point of the canvas. */
export async function logicalToScreen(page: Page, lx: number, ly: number) {
  return page.evaluate(([x, y]) => {
    const c = document.querySelector('#game-parent canvas')!.getBoundingClientRect();
    return { x: c.x + (x / 480) * c.width, y: c.y + (y / 270) * c.height };
  }, [lx, ly]);
}
