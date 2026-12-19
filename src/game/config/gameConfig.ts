import Phaser from 'phaser';
import { PHYSICS, RENDER_H, RENDER_W } from './constants';
import { BootScene } from '../scenes/BootScene';
import { MenuScene } from '../scenes/MenuScene';
import { GameScene } from '../scenes/GameScene';
import { UIScene } from '../scenes/UIScene';
import { SpritePreviewScene } from '../scenes/SpritePreviewScene';

export function createGame(parent: string): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: RENDER_W,
    height: RENDER_H,
    backgroundColor: '#120a07',
    pixelArt: true,
    roundPixels: true,
    antialias: false,
    autoFocus: true,
    disableContextMenu: true,
    input: { activePointers: 4, keyboard: { capture: [] } },
    audio: { noAudio: true }, // audio is handled by our own AudioManager
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    physics: { default: 'arcade', arcade: { gravity: { x: 0, y: PHYSICS.gravity }, debug: false, fps: 120, timeScale: 1 } },
    scene: [BootScene, MenuScene, GameScene, UIScene, SpritePreviewScene],
  });
}
