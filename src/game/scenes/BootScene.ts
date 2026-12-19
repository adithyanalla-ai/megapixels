import Phaser from 'phaser';
import { registerPixelFont } from '../ui/PixelFont';
import { createAnimations } from '../animations/animationDefs';
import { logicalCamera } from '../utils/camera';

const BASE = import.meta.env.BASE_URL ?? '/';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    logicalCamera(this);
    const bar = this.add.graphics();
    const frame = this.add.graphics();
    frame.lineStyle(1, 0xffe9b8).strokeRect(140, 130, 200, 10);
    this.load.on('progress', (p: number) => {
      bar.clear().fillStyle(0xffd23f).fillRect(142, 132, 196 * p, 6);
    });
    this.load.setPath(`${BASE}assets/processed/`.replace(/\/{2,}/g, '/'));
    this.load.atlas('player', 'player.png', 'player.json');
    this.load.atlas('terrain', 'terrain.png', 'terrain.json');
    this.load.atlas('platforms', 'platforms.png', 'platforms.json');
    this.load.atlas('objects', 'objects.png', 'objects.json');
    this.load.image('bg_village', 'bg_village.png');
    this.load.image('ground_top', 'ground_top.png');
    this.load.image('ground_soil', 'ground_soil.png');
  }

  create(): void {
    registerPixelFont(this);
    createAnimations(this);
    const q = new URLSearchParams(location.search);
    const target = q.get('scene');
    if (target === 'preview') this.scene.start('SpritePreview');
    else if (target === 'game') {
      this.scene.start('Game');
      this.scene.launch('UI');
    } else this.scene.start('Menu');
  }
}
