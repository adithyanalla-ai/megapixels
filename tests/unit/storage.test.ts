import { describe, expect, it } from 'vitest';
import { Persistence, type KeyValueStore } from '../../src/game/storage/storage';

function memory(initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
}

describe('Persistence', () => {
  it('returns defaults on first run', () => {
    const p = new Persistence(memory());
    expect(p.loadSave()).toMatchObject({ bestScore: 0, plays: 0, completed: {} });
    expect(p.loadAudio().muted).toBe(false);
  });

  it('records completion, personal bests and previous values', () => {
    const p = new Persistence(memory());
    const first = p.recordCompletion('1-1', 5000, 90_000, 70);
    expect(first.newBestScore).toBe(true);
    const second = p.recordCompletion('1-1', 4000, 100_000, 60);
    expect(second.newBestScore).toBe(false);
    expect(second.previous.bestScore).toBe(5000);
    expect(p.loadSave().completed['1-1']).toBe(true);
    expect(p.loadSave().bestTimeMs).toBe(90_000);
  });

  it('persists audio preferences', () => {
    const store = memory();
    new Persistence(store).saveAudio({ muted: true, master: 0.5, music: 0.4, sfx: 0.3 });
    expect(new Persistence(store).loadAudio()).toEqual({ muted: true, master: 0.5, music: 0.4, sfx: 0.3 });
  });

  it('survives corrupted storage', () => {
    const p = new Persistence(memory({ 'megapixels.save.v1': '{not json', 'megapixels.audio.v1': '??' }));
    expect(p.loadSave().bestScore).toBe(0);
    expect(p.loadAudio().master).toBeGreaterThan(0);
  });

  it('never throws when storage refuses writes', () => {
    const store: KeyValueStore = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
    const p = new Persistence(store);
    expect(() => p.recordPlay()).not.toThrow();
    expect(() => p.saveAudio({ muted: false, master: 1, music: 1, sfx: 1 })).not.toThrow();
  });
});

describe('control preferences', () => {
  it('defaults to gesture controls with the tutorial unseen', () => {
    expect(new Persistence(memory()).loadControls()).toEqual({ scheme: 'gesture', gestureTutorialSeen: false });
  });

  it('persists the classic-controls opt-in and the tutorial flag independently', () => {
    const store = memory();
    new Persistence(store).saveControls({ scheme: 'classic' });
    new Persistence(store).saveControls({ gestureTutorialSeen: true });
    expect(new Persistence(store).loadControls()).toEqual({ scheme: 'classic', gestureTutorialSeen: true });
  });

  it('falls back to gestures for corrupt values', () => {
    const store = memory({ 'megapixels.controls.v1': '{"scheme":"bogus","gestureTutorialSeen":"yes"}' });
    expect(new Persistence(store).loadControls()).toEqual({ scheme: 'gesture', gestureTutorialSeen: false });
  });
});
