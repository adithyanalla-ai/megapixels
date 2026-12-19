import Phaser from 'phaser';
import { DEPTH, SPRITE_SCALE } from '../config/constants';
import { COLORS, pxText } from '../ui/PixelFont';

/** Lightweight tween-based effects (no particle emitters: cheap and pixel-exact). */
export function popup(scene: Phaser.Scene, x: number, y: number, text: string, color: number = COLORS.gold): void {
  const t = pxText(scene, Math.round(x), Math.round(y), text, { align: 'center', color, depth: DEPTH.fx + 5 });
  scene.tweens.add({ targets: t, y: y - 22, alpha: { from: 1, to: 0 }, duration: 800, ease: 'Cubic.easeOut', onComplete: () => t.destroy() });
}

export function dust(scene: Phaser.Scene, x: number, y: number, n = 2): void {
  for (let i = 0; i < n; i++) {
    const s = scene.add.image(x + (i - (n - 1) / 2) * 8, y - 2, 'objects', `fx_dust_${i % 3}`).setScale(SPRITE_SCALE).setDepth(DEPTH.fx);
    scene.tweens.add({
      targets: s, x: s.x + (i % 2 ? 6 : -6), y: s.y - 3, alpha: 0, scale: SPRITE_SCALE * 1.4, duration: 340,
      onComplete: () => s.destroy(),
    });
  }
}

export function spark(scene: Phaser.Scene, x: number, y: number, big = false): void {
  const s = scene.add.image(x, y, 'objects', big ? 'fx_spark_l' : 'fx_spark_s').setScale(SPRITE_SCALE).setDepth(DEPTH.fx);
  scene.tweens.add({ targets: s, scale: SPRITE_SCALE * (big ? 1.6 : 1.8), alpha: 0, angle: 45, duration: big ? 420 : 260, onComplete: () => s.destroy() });
}

export function burst(scene: Phaser.Scene, x: number, y: number): void {
  const s = scene.add.image(x, y, 'objects', 'fx_burst').setScale(SPRITE_SCALE * 0.8).setDepth(DEPTH.fx);
  scene.tweens.add({ targets: s, scale: SPRITE_SCALE * 1.8, alpha: 0, duration: 380, onComplete: () => s.destroy() });
}

export function ring(scene: Phaser.Scene, x: number, y: number): void {
  const s = scene.add.image(x, y, 'objects', 'fx_ring').setScale(SPRITE_SCALE * 0.5).setDepth(DEPTH.fx);
  scene.tweens.add({ targets: s, scale: SPRITE_SCALE * 2.2, alpha: 0, duration: 520, ease: 'Cubic.easeOut', onComplete: () => s.destroy() });
}

export function confetti(scene: Phaser.Scene, x: number, y: number, n = 18): void {
  for (let i = 0; i < n; i++) {
    const s = scene.add.image(x, y, 'objects', 'fx_confetti').setScale(SPRITE_SCALE * 0.6).setDepth(DEPTH.fx)
      .setTint([0xffd23f, 0xff5a4d, 0x7fe9ff, 0x9bff6a, 0xff9ee0][i % 5]);
    const vx = Phaser.Math.Between(-90, 90);
    const vy = Phaser.Math.Between(-150, -60);
    scene.tweens.add({
      targets: s, x: x + vx, y: { value: y + 140, ease: 'Quad.easeIn' }, angle: Phaser.Math.Between(-360, 360), alpha: { value: 0, delay: 900 },
      duration: 1500 + (i % 5) * 80, onUpdate: undefined, onComplete: () => s.destroy(),
    });
    scene.tweens.add({ targets: s, y: y + vy, duration: 420, ease: 'Quad.easeOut', yoyo: true });
  }
}
