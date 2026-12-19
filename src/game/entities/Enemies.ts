import Phaser from 'phaser';
import { DEPTH, SPRITE_SCALE } from '../config/constants';
import type { ChickenData, CoconutData } from '../levels/types';

export class Chicken extends Phaser.Physics.Arcade.Sprite {
  dir: 1 | -1 = -1;
  defeated = false;
  readonly speed: number;

  constructor(scene: Phaser.Scene, readonly cfg: ChickenData, groundY: number) {
    super(scene, cfg.x, groundY, 'objects', 'chicken_0');
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setOrigin(0.5, 56 / 60).setScale(SPRITE_SCALE).setDepth(DEPTH.enemies);
    this.speed = cfg.speed ?? 26;
    const b = this.body as Phaser.Physics.Arcade.Body;
    b.setSize(36, 40, false).setOffset(10, 16);
    b.setAllowGravity(false);
    b.setImmovable(true);
    this.play('chicken_walk');
  }

  get arcade(): Phaser.Physics.Arcade.Body {
    return this.body as Phaser.Physics.Arcade.Body;
  }

  patrol(): void {
    if (this.defeated) return;
    if (this.x <= this.cfg.minX) this.dir = 1;
    else if (this.x >= this.cfg.maxX) this.dir = -1;
    this.arcade.setVelocityX(this.dir * this.speed);
    this.setFlipX(this.dir === 1);
  }

  defeat(): void {
    this.defeated = true;
    this.arcade.enable = false;
    this.anims.stop();
    this.setFrame('chicken_4');
    this.scene.tweens.add({ targets: this, scaleY: SPRITE_SCALE * 0.5, duration: 90 });
    this.scene.tweens.add({ targets: this, alpha: 0, delay: 450, duration: 300, onComplete: () => this.destroy() });
  }
}

export class Coconut extends Phaser.Physics.Arcade.Sprite {
  smashed = false;
  private rolling = true;

  constructor(scene: Phaser.Scene, readonly cfg: CoconutData, y: number) {
    super(scene, cfg.spawnX, y - 12, 'objects', 'coconut');
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setScale(SPRITE_SCALE).setDepth(DEPTH.enemies);
    const b = this.body as Phaser.Physics.Arcade.Body;
    b.setCircle(19, 2, 3);
    b.setBounce(0.1, 0);
    b.setVelocityX(-cfg.speed);
  }

  get arcade(): Phaser.Physics.Arcade.Body {
    return this.body as Phaser.Physics.Arcade.Body;
  }

  /** Visual rotation is programmatic: angular speed follows the rolling speed (v / r). */
  roll(dt: number): void {
    if (!this.rolling) return;
    const b = this.arcade;
    if (b.blocked.down || b.touching.down) b.setVelocityX(-this.cfg.speed);
    const r = 10.5;
    this.angle += Phaser.Math.RadToDeg((b.velocity.x * dt) / r);
  }

  smash(): void {
    this.smashed = true;
    this.rolling = false;
    this.arcade.enable = false;
    this.scene.tweens.add({ targets: this, alpha: 0, scale: SPRITE_SCALE * 1.5, duration: 220, onComplete: () => this.destroy() });
  }
}
