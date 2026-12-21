import { describe, expect, it } from 'vitest';
import { needsRotateHint } from '../../src/game/layout/presentation';

describe('rotate hint rule', () => {
  const base = { touch: true, portrait: true, locked: false, dismissed: false };
  it('shows only for touch devices in portrait that are not locked or dismissed', () => {
    expect(needsRotateHint(base)).toBe(true);
    expect(needsRotateHint({ ...base, touch: false })).toBe(false);
    expect(needsRotateHint({ ...base, portrait: false })).toBe(false);
    expect(needsRotateHint({ ...base, locked: true })).toBe(false);
    expect(needsRotateHint({ ...base, dismissed: true })).toBe(false);
  });
});
