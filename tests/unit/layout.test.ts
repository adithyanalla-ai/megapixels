import { describe, expect, it } from 'vitest';
import { computeFit } from '../../src/game/layout/layout';

describe('computeFit', () => {
  it('uses exact integer multiples of 480x270 when that wastes little space', () => {
    expect(computeFit(1920, 1080)).toMatchObject({ width: 1920, height: 1080, scale: 4, integer: true });
    expect(computeFit(1440, 810)).toMatchObject({ scale: 3, integer: true });
    expect(computeFit(1000, 600)).toMatchObject({ scale: 2, integer: true });
  });

  it('falls back to a fractional scale when integer scaling would waste >20%', () => {
    const f = computeFit(1366, 768);
    expect(f.integer).toBe(false);
    expect(f.width / f.height).toBeCloseTo(16 / 9, 1);
    expect(f.width).toBeLessThanOrEqual(1366);
    expect(f.height).toBeLessThanOrEqual(768);
  });

  it('shrinks below 1x for small phones and keeps the aspect ratio', () => {
    const f = computeFit(390, 844, 300);
    expect(f.scale).toBeLessThan(1);
    expect(f.portrait).toBe(true);
    expect(f.width).toBeLessThanOrEqual(390);
  });
});
