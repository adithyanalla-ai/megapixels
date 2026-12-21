import { describe, expect, it } from 'vitest';
import { AltRunScheduler, DefeatPicker, TrackShuffler, VoiceArbiter } from '../../src/game/audio/VoiceArbiter';
import { AUDIO_CONFIG } from '../../src/game/audio/audioConfig';

describe('VoiceArbiter (one voice at a time, priority based)', () => {
  it('allows a clip on an idle channel', () => {
    const a = new VoiceArbiter();
    expect(a.request('altRun', 'reaction', 0).allowed).toBe(true);
  });

  it('a lower or equal priority clip cannot interrupt a playing one', () => {
    const a = new VoiceArbiter();
    a.request('altRun', 'reaction', 0);
    expect(a.request('waaaaw', 'reaction', 10).allowed).toBe(false);
    a.release(a.active!.id);
    a.request('chickenDefeat', 'enemy', 20);
    expect(a.request('altRun', 'reaction', 30).allowed).toBe(false);
    expect(a.request('waaaaw', 'reward', 31).allowed).toBe(false);
    expect(a.request('chickenDefeat', 'enemy', 32).allowed).toBe(false); // never two chicken reactions at once
  });

  it('high priority (life loss) interrupts the alternate running clip', () => {
    const a = new VoiceArbiter();
    const first = a.request('altRun', 'reaction', 0);
    const d = a.request('out1', 'defeat', 10);
    expect(d.allowed).toBe(true);
    if (d.allowed && first.allowed) expect(d.interrupt?.id).toBe(first.claim.id);
  });

  it('a new defeat clip replaces a previous defeat clip', () => {
    const a = new VoiceArbiter();
    a.request('out1', 'defeat', 0);
    expect(a.request('out2', 'defeat', 5).allowed).toBe(true);
  });

  it('stale release calls (old claim ids) are ignored', () => {
    const a = new VoiceArbiter();
    const first = a.request('altRun', 'reaction', 0);
    a.request('out1', 'defeat', 1);
    if (first.allowed) expect(a.release(first.claim.id)).toBe(false);
    expect(a.active?.slot).toBe('out1');
  });

  it('cooldown blocks repeats of the same slot', () => {
    const a = new VoiceArbiter();
    const d = a.request('waaaaw', 'reaction', 0, 6000);
    if (d.allowed) a.release(d.claim.id);
    expect(a.request('waaaaw', 'reaction', 3000, 6000)).toEqual({ allowed: false, reason: 'cooldown' });
    expect(a.request('waaaaw', 'reaction', 7000, 6000).allowed).toBe(true);
  });
});

describe('priority order: defeat > complete > mass > enemy > reward > running reaction', () => {
  const order = ['reaction', 'reward', 'enemy', 'mass', 'complete', 'defeat'] as const;
  it('every strictly higher priority interrupts, every lower or equal one (except defeat) waits', () => {
    for (let lo = 0; lo < order.length; lo++) {
      for (let hi = 0; hi < order.length; hi++) {
        const a = new VoiceArbiter();
        a.request('altRun', order[lo], 0);
        const d = a.request('out1', order[hi], 1);
        expect(d.allowed, `${order[hi]} over ${order[lo]}`).toBe(hi > lo || (hi === lo && order[hi] === 'defeat'));
      }
    }
  });
  it('the enemy-defeat reaction is cancelled by a player defeat', () => {
    const a = new VoiceArbiter();
    const chicken = a.request('chickenDefeat', 'enemy', 0);
    const d = a.request('out3', 'defeat', 5);
    expect(d.allowed).toBe(true);
    if (d.allowed && chicken.allowed) expect(d.interrupt?.id).toBe(chicken.claim.id);
  });
});

describe('DefeatPicker (out-1 / out-2 / out-3)', () => {
  it('never repeats a clip back-to-back and uses all three over time', () => {
    for (let seed = 1; seed < 6; seed++) {
      let x = seed;
      const p = new DefeatPicker(() => ((x = (x * 9301 + 49297) % 233280) / 233280));
      const seq = Array.from({ length: 60 }, () => p.pick().slot);
      for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
      expect(new Set(seq)).toEqual(new Set(['out1', 'out2', 'out3']));
    }
  });
  it('the defeat pose alternates between the two existing animations', () => {
    const p = new DefeatPicker(() => 0.99);
    const poses = Array.from({ length: 12 }, () => p.pick().variant);
    for (let i = 1; i < poses.length; i++) expect(poses[i]).not.toBe(poses[i - 1]);
  });
  it('pose alternation does not depend on which recording is drawn', () => {
    const p = new DefeatPicker(() => 0);
    expect(p.pick({ out1: true, out2: false, out3: false })).toEqual({ slot: 'out1', variant: 1 });
    expect(p.pick({ out1: false, out2: true, out3: false })).toEqual({ slot: 'out2', variant: 2 });
    expect(p.pick({ out1: false, out2: false, out3: true })).toEqual({ slot: 'out3', variant: 1 });
  });
  it('falls back to whichever recordings exist', () => {
    const p = new DefeatPicker();
    expect(p.pick({ out1: false, out2: false, out3: true }).slot).toBe('out3');
    expect(p.pick({ out1: false, out2: false, out3: true }).slot).toBe('out3');
  });
});

describe('TrackShuffler (background playlist)', () => {
  it('alternates random tracks without immediate repeats and tolerates a single track', () => {
    const t = new TrackShuffler<'a' | 'b'>(() => 0.2);
    const seq = Array.from({ length: 8 }, () => t.next(['a', 'b']));
    for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
    expect(new TrackShuffler<'a'>().next(['a'])).toBe('a');
    expect(new TrackShuffler<'a'>().next([])).toBeNull();
  });
  it('different random draws can start a session with either track', () => {
    expect(new Set([0.1, 0.9].map((r) => new TrackShuffler<'a' | 'b'>(() => r).next(['a', 'b'])))).toEqual(new Set(['a', 'b']));
  });
});

describe('AltRunScheduler (25-45 s of ACTIVE play)', () => {
  it('does not fire while the player is not actively running', () => {
    const s = new AltRunScheduler([25, 45], () => 0.5);
    let fired = false;
    for (let i = 0; i < 6000; i++) fired = fired || s.tick(16, false);
    expect(fired).toBe(false);
  });

  it('fires between 25 and 45 seconds of active running', () => {
    for (const r of [0, 0.5, 0.999]) {
      const s = new AltRunScheduler([25, 45], () => r);
      let t = 0;
      while (!s.tick(100, true)) t += 100;
      expect(t / 1000).toBeGreaterThanOrEqual(24.9);
      expect(t / 1000).toBeLessThanOrEqual(45.1);
    }
  });

  it('config keeps the documented range and the six voice slots', () => {
    expect(AUDIO_CONFIG.altRunIntervalSec).toEqual([25, 45]);
    expect(Object.keys(AUDIO_CONFIG.voices).sort()).toEqual(['altRun', 'chickenDefeat', 'out1', 'out2', 'out3', 'waaaaw']);
    expect(AUDIO_CONFIG.voices.waaaaw.priority).toBe('reward');
  });
});

describe('mix levels and track list', () => {
  it('soundtrack 40 %, dialogue 90 %, defeat 100 %, SFX 55 %, ducked soundtrack 15 %', async () => {
    const { LEVELS } = await import('../../src/game/audio/audioConfig');
    expect(LEVELS).toEqual({ music: 0.4, dialogue: 0.9, defeat: 1, sfx: 0.55, duck: 0.15 });
    expect(AUDIO_CONFIG.voices.altRun.volume).toBe(0.9);
    expect(AUDIO_CONFIG.voices.chickenDefeat.volume).toBe(0.9);
    for (const k of ['out1', 'out2', 'out3'] as const) expect(AUDIO_CONFIG.voices[k].volume).toBe(1);
  });
  it('the default soundtrack is the two new running recordings; the old 38 s song is preserved but not selected', () => {
    expect(AUDIO_CONFIG.musicTracks.map((t) => t.src)).toEqual(['assets/audio/running-unq-1.mp3', 'assets/audio/running-unq-2.mp3']);
    expect(AUDIO_CONFIG.legacyMusic.src).toBe('assets/audio/running.mp3');
    expect(AUDIO_CONFIG.musicTracks.some((t) => t.src.endsWith('/running.mp3'))).toBe(false);
  });
  it('chicken reaction and defeat-3 are mapped to their production files', () => {
    expect(AUDIO_CONFIG.voices.chickenDefeat.src).toBe('assets/audio/chicken-defeat.mp3');
    expect(AUDIO_CONFIG.voices.out3.src).toBe('assets/audio/out-3.mp3');
    expect(AUDIO_CONFIG.voices.chickenDefeat.priority).toBe('enemy');
  });
});
