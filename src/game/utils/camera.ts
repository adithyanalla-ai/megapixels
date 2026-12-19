import Phaser from 'phaser';
import { CAM_ORIGIN_X, CAM_ORIGIN_Y, TEXEL } from '../config/constants';

/** Makes a scene's main camera show logical coordinates 0..480 x 0..270 (zoom 2, 1 texel = 1 canvas px). */
export function logicalCamera(scene: Phaser.Scene): Phaser.Cameras.Scene2D.Camera {
  const c = scene.cameras.main;
  c.setZoom(TEXEL);
  c.setScroll(-CAM_ORIGIN_X, -CAM_ORIGIN_Y);
  c.setRoundPixels(true);
  return c;
}

/** Invisible interactive rectangle (logical coords, top-left) used for all menu/HUD buttons. */
export function hitZone(scene: Phaser.Scene, x: number, y: number, w: number, h: number, onClick: () => void): Phaser.GameObjects.Zone {
  const z = scene.add.zone(x, y, w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
  z.on('pointerdown', onClick);
  return z;
}
