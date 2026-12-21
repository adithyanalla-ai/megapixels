import Phaser from 'phaser';
import { DEPTH, SPRITE_SCALE } from '../config/constants';
import type { BoxData, ClayData, RewardType } from '../levels/types';
import { dust } from './fx';

export { BLOCK_SIZE } from '../config/constants';
import { BLOCK_SIZE } from '../config/constants';

/** Zone-backed static solid. The visual sprite is separate so it can bounce without moving the collider. */
function solidZone(scene: Phaser.Scene, x: number, y: number): Phaser.GameObjects.Zone {
  const z = scene.add.zone(x, y, BLOCK_SIZE, BLOCK_SIZE);
  scene.physics.add.existing(z, true);
  return z;
}

export class SurpriseBox {
  readonly zone: Phaser.GameObjects.Zone;
  readonly sprite: Phaser.GameObjects.Sprite;
  used = false;
  revealed: boolean;
  private busy = false;

  constructor(private scene: Phaser.Scene, readonly data: BoxData) {
    this.zone = solidZone(scene, data.x, data.y);
    this.zone.setData('ref', this);
    this.revealed = !data.hidden;
    this.sprite = scene.add.sprite(data.x, data.y, 'objects', 'box_0').setScale(SPRITE_SCALE).setDepth(DEPTH.blocks);
    this.sprite.setVisible(this.revealed);
    if (this.revealed) this.sprite.play('box_shine');
  }

  get reward(): RewardType {
    return this.data.reward;
  }

  /** Returns true if this hit should release the reward. */
  hit(): boolean {
    if (this.used) {
      this.bump();
      return false;
    }
    this.used = true;
    this.revealed = true;
    this.sprite.setVisible(true);
    this.sprite.anims.stop();
    this.sprite.setFrame('box_used');
    this.bump();
    dust(this.scene, this.data.x, this.data.y - BLOCK_SIZE / 2, 2);
    return true;
  }

  private bump(): void {
    if (this.busy) return;
    this.busy = true;
    this.scene.tweens.add({
      targets: this.sprite, y: this.data.y - 6, duration: 70, yoyo: true, ease: 'Quad.easeOut',
      onComplete: () => { this.sprite.y = this.data.y; this.busy = false; },
    });
  }

  destroy(): void {
    this.zone.destroy();
    this.sprite.destroy();
  }
}

export class ClayBlock {
  readonly zone: Phaser.GameObjects.Zone;
  readonly sprite: Phaser.GameObjects.Sprite;
  hits = 0;
  broken = false;
  private busy = false;

  constructor(private scene: Phaser.Scene, readonly data: ClayData) {
    this.zone = solidZone(scene, data.x, data.y);
    this.zone.setData('ref', this);
    this.sprite = scene.add.sprite(data.x, data.y, 'objects', 'clay_0').setScale(SPRITE_SCALE).setDepth(DEPTH.blocks);
  }

  /** @returns true when the block broke. Mass Mode breaks in one hit. */
  hit(massMode: boolean): boolean {
    if (this.broken) return false;
    this.hits += 1;
    if (massMode || this.hits >= 2) {
      this.broken = true;
      this.shatter();
      return true;
    }
    this.sprite.setFrame('clay_1');
    if (!this.busy) {
      this.busy = true;
      this.scene.tweens.add({ targets: this.sprite, y: this.data.y - 4, duration: 60, yoyo: true, onComplete: () => { this.sprite.y = this.data.y; this.busy = false; } });
    }
    dust(this.scene, this.data.x, this.data.y - BLOCK_SIZE / 2, 2);
    return false;
  }

  private shatter(): void {
    const { x, y } = this.data;
    this.zone.destroy();
    this.sprite.destroy();
    for (let i = 0; i < 4; i++) {
      const f = this.scene.add.sprite(x + (i % 2 ? 6 : -6), y + (i < 2 ? -5 : 5), 'objects', `clay_frag_${i}`)
        .setScale(SPRITE_SCALE).setDepth(DEPTH.fx);
      this.scene.physics.add.existing(f);
      const b = f.body as Phaser.Physics.Arcade.Body;
      b.setVelocity((i % 2 ? 1 : -1) * Phaser.Math.Between(40, 90), Phaser.Math.Between(-210, -140));
      b.setAngularVelocity?.call(b, 0);
      this.scene.tweens.add({ targets: f, angle: (i % 2 ? 1 : -1) * 360, alpha: { value: 0, delay: 500 }, duration: 900, onComplete: () => f.destroy() });
    }
  }
}
