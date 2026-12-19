import { AudioManager } from './audio/AudioManager';
import { Persistence } from './storage/storage';
import { Emitter } from './utils/emitter';
import type { SfxName } from './audio/audioConfig';

/** Events the game raises; the audio layer (and anything else) subscribes without the game knowing. */
export interface BusEvents extends Record<string, unknown> {
  sfx: SfxName;
  special: undefined;
  lifeLost: { variant: 1 | 2 };
  gameOver: undefined;
  complete: undefined;
  musicStart: undefined;
  musicStop: undefined;
  respawn: undefined;
  paused: boolean;
  running: { dtMs: number; running: boolean; allowed: boolean };
}

export const persistence = new Persistence();
export const audio = new AudioManager(persistence);
export const bus = new Emitter<BusEvents>();

bus.on('sfx', (n) => audio.sfx(n));
bus.on('special', () => audio.special());
bus.on('lifeLost', ({ variant }) => audio.lifeLost(variant));
bus.on('gameOver', () => audio.gameOver());
bus.on('complete', () => audio.levelComplete());
bus.on('musicStart', () => audio.startMusic());
bus.on('musicStop', () => audio.stopMusic());
bus.on('respawn', () => audio.resumeMusicAfterDefeat());
bus.on('paused', (p) => audio.setGamePaused(p));
bus.on('running', ({ dtMs, running, allowed }) => audio.tickRunning(dtMs, running, allowed));
