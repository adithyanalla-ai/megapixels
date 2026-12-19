import type { ControlScheme } from '../player/TouchState';
import type { MobileGestureController } from './MobileGestureController';

/**
 * Small bridge between the DOM-side input plumbing (created once in main.ts) and the Phaser scenes
 * (pause menu, game start).  Scenes call these; they never touch the DOM directly.
 */
export const inputHub = {
  gestures: null as MobileGestureController | null,
  /** the touch scheme settings are relevant (touch device, or the player has touched the screen) */
  touchRelevant: (): boolean => false,
  getScheme: (): ControlScheme => 'gesture',
  setScheme: (_s: ControlScheme): void => undefined,
  /** a run (re)started: clear fingers, show the first-visit gesture hint if it has not been seen */
  onGameStart: (): void => undefined,
  /** pause menu -> GESTURE HELP */
  showHelp: (): void => undefined,
  /** the DOM help card is open on top of the pause menu: Phaser menu input is ignored until it closes */
  helpOpen: (): boolean => false,
  closeHelp: (): void => undefined,
};
