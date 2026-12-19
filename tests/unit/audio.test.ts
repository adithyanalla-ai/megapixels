import { describe, expect, it } from 'vitest';
import { AltRunScheduler, DefeatPicker, VoiceArbiter } from '../../src/game/audio/VoiceArbiter';
import { AUDIO_CONFIG } from '../../src/game/audio/audioConfig';

describe('VoiceArbiter (one voice at a time, priority based)', () => {
  it('allows a clip on an idle channel', () => {
    const a = new VoiceArbiter();
    expect(a.request('altRun', 'mid', 0).allowed).toBe(true);
  });

  it('a lower or equal priority clip cannot interrupt a playing one', () => {
    const a = new VoiceArbiter();
    a.request('altRun', 'mid', 0);
    expect(a.request('waaaaw', 'mid', 10).allowed).toBe(false);
  });

  it('high priority (life loss) interrupts the alternate running clip', () => {
    const a = new VoiceArbiter();
    const first = a.request('altRun', 'mid', 0);
    const d = a.request('out1', 'high', 10);
    expect(d.allowed).toBe(true);
    if (d.allowed && first.allowed) expect(d.interrupt?.id).toBe(first.claim.id);
  });

  it('a new defeat clip replaces a previous defeat clip', () => {
    const a = new VoiceArbiter();
    a.request('out1', 'high', 0);
    expect(a.request('out2', 'high', 5).allowed).toBe(true);
  });

  it('stale release calls (old claim ids) are ignored', () => {
    const a = new VoiceArbiter();
    const first = a.request('altRun', 'mid', 0);
    a.request('out1', 'high', 1);
    if (first.allowed) expect(a.release(first.claim.id)).toBe(false);
    expect(a.active?.slot).toBe('out1');
  });

  it('cooldown blocks repeats of the same slot', () => {
    const a = new VoiceArbiter();
    const d = a.request('waaaaw', 'mid', 0, 6000);
    if (d.allowed) a.release(d.claim.id);
    expect(a.request('waaaaw', 'mid', 3000, 6000)).toEqual({ allowed: false, reason: 'cooldown' });
    expect(a.request('waaaaw', 'mid', 7000, 6000).allowed).toBe(true);
  });
});

describe('DefeatPicker', () => {
  it('alternates Out 1 / Out 2', () => {
    const p = new DefeatPicker(() => 0.1);
    const seq = [p.pick(), p.pick(), p.pick(), p.pick()];
    expect(seq).toEqual([1, 2, 1, 2]);
  });

  it('falls back to whichever recording exists', () => {
    const p = new DefeatPicker();
    expect(p.pick({ 1: false, 2: true })).toBe(2);
    expect(p.pick({ 1: false, 2: true })).toBe(2);
  });
});

describe('AltRunScheduler (25-40 s of ACTIVE play)', () => {
  it('does not fire while the player is not actively running', () => {
    const s = new AltRunScheduler([25, 40], () => 0.5);
    let fired = false;
    for (let i = 0; i < 6000; i++) fired = fired || s.tick(16, false);
    expect(fired).toBe(false);
  });

  it('fires between 25 and 40 seconds of active running', () => {
    for (const r of [0, 0.5, 0.999]) {
      const s = new AltRunScheduler([25, 40], () => r);
      let t = 0;
      while (!s.tick(100, true)) t += 100;
      expect(t / 1000).toBeGreaterThanOrEqual(24.9);
      expect(t / 1000).toBeLessThanOrEqual(40.1);
    }
  });

  it('config keeps the documented range and the five slots', () => {
    expect(AUDIO_CONFIG.altRunIntervalSec).toEqual([25, 40]);
    expect(Object.keys(AUDIO_CONFIG.voices).sort()).toEqual(['altRun', 'out1', 'out2', 'waaaaw']);
    expect(AUDIO_CONFIG.voices.waaaaw.priority).toBe('mid');
  });
});
