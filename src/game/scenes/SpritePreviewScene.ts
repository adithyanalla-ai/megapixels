import Phaser from 'phaser';
import { ANIMATIONS } from '../animations/animationDefs';
import { GROUND_Y, LOGICAL_H, LOGICAL_W, SPRITE_SCALE } from '../config/constants';
import { COLORS, pxText } from '../ui/PixelFont';
import { logicalCamera } from '../utils/camera';

/** Visual QA: every animation, at in-game scale, on a baseline guide. Open with ?scene=preview. */
export class SpritePreviewScene extends Phaser.Scene {
  constructor() {
    super('SpritePreview');
  }

  create(): void {
    logicalCamera(this);
    this.add.rectangle(0, 0, LOGICAL_W, LOGICAL_H, 0x26324a).setOrigin(0, 0);
    const player = ANIMATIONS.filter((a) => a.atlas === 'player');
    const base = [90, 200];
    this.add.rectangle(0, base[0] + 1, LOGICAL_W, 1, 0xff4d4d).setOrigin(0, 0);
    this.add.rectangle(0, base[1] + 1, LOGICAL_W, 1, 0xff4d4d).setOrigin(0, 0);
    player.forEach((a, i) => {
      const row = i < 4 ? 0 : 1;
      const x = 40 + (i % 4) * 110;
      const s = this.add.sprite(x, base[row], 'player', a.frames[0]).setOrigin(0.5, 106 / 112).setScale(SPRITE_SCALE);
      s.play(a.key);
      pxText(this, x, base[row] + 6, a.key.toUpperCase(), { align: 'center', color: COLORS.cream });
    });
    const objs = ['chicken_walk', 'ticket_spin', 'box_shine', 'drum_bounce'];
    objs.forEach((k, i) => {
      const s = this.add.sprite(60 + i * 110, 250, 'objects', 'ticket_0').setScale(SPRITE_SCALE);
      s.play(k);
      s.on('animationcomplete', () => s.play(k));
    });
    pxText(this, 240, 4, 'SPRITE PREVIEW - FEET ON RED LINES', { align: 'center', color: COLORS.gold });
    void GROUND_Y;
  }
}
