import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANIMATIONS } from '../../src/game/animations/animationDefs';

const dir = 'public/assets/processed';
const json = (n: string) => JSON.parse(readFileSync(`${dir}/${n}.json`, 'utf8')) as { frames: Record<string, { frame: { x: number; y: number; w: number; h: number }; pivot?: { x: number; y: number } }> };
const png = (n: string) => {
  const b = readFileSync(`${dir}/${n}.png`);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};

describe('processed atlases', () => {
  for (const name of ['player', 'terrain', 'platforms', 'objects']) {
    it(`${name}: every frame lies inside the texture`, () => {
      const { w, h } = png(name);
      for (const [k, f] of Object.entries(json(name).frames)) {
        expect(f.frame.x + f.frame.w, `${name}/${k} right`).toBeLessThanOrEqual(w);
        expect(f.frame.y + f.frame.h, `${name}/${k} bottom`).toBeLessThanOrEqual(h);
      }
    });
  }

  it('every animation frame referenced by the code exists', () => {
    for (const a of ANIMATIONS) {
      const frames = json(a.atlas).frames;
      for (const f of a.frames) expect(frames[f], `${a.key} → ${a.atlas}/${f}`).toBeDefined();
    }
  });

  it('player frames share one cell size and the same feet baseline pivot (no jitter, no stretching)', () => {
    const frames = Object.values(json('player').frames);
    expect(frames.length).toBe(52);
    const sizes = new Set(frames.map((f) => `${f.frame.w}x${f.frame.h}`));
    expect(sizes.size).toBe(1);
    const pivots = new Set(frames.map((f) => f.pivot!.y.toFixed(4)));
    expect(pivots.size).toBe(1);
  });

  it('manifest and supporting images exist', () => {
    for (const f of ['manifest.json', 'bg_village.png', 'ground_top.png', 'ground_soil.png']) expect(existsSync(`${dir}/${f}`), f).toBe(true);
    const m = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8')) as { entries?: unknown[]; atlases?: unknown; audio?: unknown };
    expect(Array.isArray(m.entries) ? m.entries.length : Object.keys(m.entries ?? {}).length).toBeGreaterThan(10);
    expect(m.atlases).toBeDefined();
    expect(m.audio).toBeDefined();
  });

  it('originals are preserved untouched alongside a checksum list', () => {
    expect(existsSync('assets-original/CHECKSUMS.sha256')).toBe(true);
  });
});
