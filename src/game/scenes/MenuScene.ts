import Phaser from 'phaser';
import { BACK_URL, DEPTH, GROUND_Y, LOGICAL_H, LOGICAL_W, SPRITE_SCALE } from '../config/constants';
import { audio, bus, persistence } from '../services';
import { COLORS, pxText } from '../ui/PixelFont';
import { hitZone, logicalCamera } from '../utils/camera';

type Item = { id: 'start' | 'controls' | 'sound' | 'back'; text: () => string };

export class MenuScene extends Phaser.Scene {
  private sel = 0;
  private items: Item[] = [];
  private labels: Phaser.GameObjects.BitmapText[] = [];
  private bg!: Phaser.GameObjects.TileSprite;
  private panel: Phaser.GameObjects.GameObject[] = [];
  private starting = false;

  constructor() {
    super('Menu');
  }

  create(): void {
    this.starting = false;
    this.sel = 0;
    this.panel = [];
    logicalCamera(this);
    this.cameras.main.fadeIn(250, 0, 0, 0);

    this.bg = this.add.tileSprite(0, 0, LOGICAL_W, 214, 'bg_village').setOrigin(0, 0).setTileScale(SPRITE_SCALE, SPRITE_SCALE);
    this.add.rectangle(0, 214, LOGICAL_W, 60, 0x1a0f0a).setOrigin(0, 0);
    // ground strip
    this.add.tileSprite(0, GROUND_Y, LOGICAL_W, 32, 'ground_top').setOrigin(0, 0).setTileScale(SPRITE_SCALE, SPRITE_SCALE);
    this.add.tileSprite(0, GROUND_Y + 32, LOGICAL_W, 32, 'ground_soil').setOrigin(0, 0).setTileScale(SPRITE_SCALE, SPRITE_SCALE);

    this.add.image(LOGICAL_W / 2, 64, 'objects', 'logo').setScale(SPRITE_SCALE);
    pxText(this, 240, 114, 'WORLD 1-1  PALLETOORI RACHA', { align: 'center', color: COLORS.cream });

    const hero = this.add.sprite(78, GROUND_Y + 3, 'player', 'idle_0').setOrigin(0.5, 106 / 112).setScale(SPRITE_SCALE);
    hero.play('p_idle');

    this.items = [
      { id: 'start', text: () => 'START GAME' },
      { id: 'controls', text: () => 'CONTROLS' },
      { id: 'sound', text: () => `SOUND: ${audio.muted ? 'OFF' : 'ON'}` },
    ];
    if (BACK_URL) this.items.push({ id: 'back', text: () => 'BACK TO GAMES' });
    this.labels = this.items.map((it, i) => {
      const y = 132 + i * 17;
      const t = pxText(this, 300, y, it.text(), { align: 'center', depth: DEPTH.prompt });
      hitZone(this, 220, y - 4, 160, 16, () => {
        audio.unlock();
        this.sel = i;
        this.activate();
      });
      return t;
    });

    const save = persistence.loadSave();
    pxText(this, 240, 252, `BEST SCORE ${String(save.bestScore).padStart(6, '0')}${save.completed['1-1'] ? '  ★' : ''}`.replace('★', '*'), { align: 'center', color: COLORS.gold });
    if (save.completed['1-1']) pxText(this, 240, 240, 'WORLD 1-1 CLEARED', { align: 'center', color: COLORS.green });

    const kb = this.input.keyboard!;
    kb.on('keydown-UP', () => this.move(-1));
    kb.on('keydown-W', () => this.move(-1));
    kb.on('keydown-DOWN', () => this.move(1));
    kb.on('keydown-S', () => this.move(1));
    kb.on('keydown-ENTER', () => this.activate());
    kb.on('keydown-SPACE', () => this.activate());
    kb.on('keydown-ESC', () => this.closePanel());
    this.refresh();
  }

  private move(d: number): void {
    if (this.panel.length) return;
    this.sel = (this.sel + d + this.items.length) % this.items.length;
    bus.emit('sfx', 'menu');
    this.refresh();
  }

  private refresh(): void {
    this.labels.forEach((l, i) => {
      l.setText(`${i === this.sel ? '> ' : '  '}${this.items[i].text()}`.toUpperCase());
      l.setTint(i === this.sel ? COLORS.gold : COLORS.white);
    });
  }

  private activate(): void {
    if (this.starting) return;
    if (this.panel.length) return this.closePanel();
    audio.unlock();
    const it = this.items[this.sel];
    if (it.id === 'start') {
      this.starting = true;
      bus.emit('sfx', 'select');
      this.cameras.main.fadeOut(250, 0, 0, 0);
      this.cameras.main.once('camerafadeoutcomplete', () => {
        this.scene.start('Game');
        this.scene.launch('UI');
      });
    } else if (it.id === 'controls') {
      this.openControls();
    } else if (it.id === 'sound') {
      audio.toggleMute();
      bus.emit('sfx', 'select');
      this.refresh();
    } else if (it.id === 'back' && BACK_URL) {
      window.location.href = BACK_URL;
    }
  }

  private openControls(): void {
    const g = this.add.rectangle(0, 0, LOGICAL_W, LOGICAL_H, 0x000000, 0.86).setOrigin(0, 0).setDepth(100).setInteractive();
    g.on('pointerdown', () => this.closePanel());
    const lines: Array<[string, number]> = [
      ['CONTROLS', COLORS.gold],
      ['MOVE ........ { } OR A D', COLORS.white],
      ['JUMP ........ SPACE ^ W', COLORS.white],
      ['ENTER TUNNEL  | OR S', COLORS.white],
      ['PAUSE ....... P OR ESC', COLORS.white],
      ['MUTE ........ M', COLORS.white],
      ['RESTART ..... R', COLORS.white],
      ['FULLSCREEN .. F', COLORS.white],
      ['TOUCH: SWIPE { } MOVE  TAP OR SWIPE ^ JUMP', COLORS.cyan],
      ['SWIPE | AT A TUNNEL TO ENTER', COLORS.cyan],
      ['HIT BOXES FROM BELOW. STOMP KODI!', COLORS.cream],
      ['TAP OR PRESS ANY KEY TO CLOSE', COLORS.grey],
    ];
    this.panel = [g];
    lines.forEach(([t, c], i) => this.panel.push(pxText(this, 240, 34 + i * 18, t, { align: 'center', color: c, depth: 101 })));
  }

  private closePanel(): void {
    this.panel.forEach((o) => o.destroy());
    this.panel = [];
  }

  update(_t: number, dt: number): void {
    this.bg.tilePositionX += dt * 0.04;
  }
}
