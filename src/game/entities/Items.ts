import Phaser from 'phaser';
import { DEPTH, SPRITE_SCALE } from '../config/constants';

export type PickupKind = 'reel' | 'heart' | 'chai' | 'life' | 'mass' | 'gift';

export class Pickup extends Phaser.GameObjects.Sprite {
  collectible = true;
  taken = false;
  private baseY: number;
  private phase: number;

  constructor(scene: Phaser.Scene, readonly id: string, readonly kind: PickupKind, x: number, y: number) {
    super(scene, x, y, 'objects', `pu_${kind}`);
    scene.add.existing(this);
    this.setScale(SPRITE_SCALE).setDepth(DEPTH.collectibles + 2);
    this.baseY = y;
    this.phase = (x * 0.013) % 6.28;
  }

  bob(timeMs: number): void {
    if (!this.collectible || this.taken) return;
    this.y = this.baseY + Math.round(Math.sin(timeMs / 260 + this.phase) * 2);
  }

  setBase(y: number): void {
    this.baseY = y;
  }

  /** Item popped out of a block: rise a little, then become collectible. */
  popOut(scene: Phaser.Scene, fromY: number): void {
    this.collectible = false;
    this.y = fromY;
    this.setAlpha(0.2);
    scene.tweens.add({
      targets: this, y: fromY - 28, alpha: 1, duration: 280, ease: 'Back.easeOut',
      onComplete: () => { this.baseY = this.y; this.collectible = true; },
    });
  }
}

export { TICKET_HIT } from '../config/constants';
