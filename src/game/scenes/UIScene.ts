import Phaser from 'phaser';
import { CAM_ORIGIN_X, CAM_ORIGIN_Y, DEPTH, LOGICAL_H, LOGICAL_W, MASS, SPRITE_SCALE, WORLD_ID } from '../config/constants';
import { audio, bus } from '../services';
import { COLORS, pxText } from '../ui/PixelFont';
import { hitZone } from '../utils/camera';
import { resetTouchState } from '../player/TouchState';
import { inputHub } from '../input/hub';
import type { GameScene } from './GameScene';

interface Overlay {
  kind: 'pause' | 'gameover' | 'complete' | 'controls';
  objs: Phaser.GameObjects.GameObject[];
  labels: Phaser.GameObjects.BitmapText[];
  actions: Array<() => void>;
  texts: Array<() => string>;
  sel: number;
}

const UI_DEPTH = 100;

/**
 * HUD + overlays. Runs in parallel to the Game scene and keeps working while Game is paused.
 * Gameplay state is only ever *read* from the Game scene; actions go back through its public methods.
 */
export class UIScene extends Phaser.Scene {
  private hearts: Phaser.GameObjects.Image[] = [];
  private livesText!: Phaser.GameObjects.BitmapText;
  private ticketText!: Phaser.GameObjects.BitmapText;
  private scoreText!: Phaser.GameObjects.BitmapText;
  
  private meter!: Phaser.GameObjects.Graphics;
  private meterLabel!: Phaser.GameObjects.BitmapText;
  private timers!: Phaser.GameObjects.Graphics;
  private soundIcon!: Phaser.GameObjects.Graphics;
  private pauseIcon!: Phaser.GameObjects.Graphics;
  private banner: Phaser.GameObjects.GameObject[] = [];
  private overlay: Overlay | null = null;
  private last = { score: -1, tickets: -1, lives: -1, health: -1, mass: -1, massLeft: -1, chai: -1, muted: false, flash: false };
  private ending = false;

  constructor() {
    super('UI');
  }

  /** True while a pause / end-screen / controls overlay is open (the gesture controller ignores new touches then). */
  hasOverlay(): boolean {
    return this.overlay !== null;
  }

  private get gameScene(): GameScene | null {
    const g = this.scene.get('Game') as GameScene | undefined;
    return g && g.state ? g : null;
  }

  create(): void {
    const cam = this.cameras.main;
    cam.setZoom(2).setScroll(-CAM_ORIGIN_X, -CAM_ORIGIN_Y).setRoundPixels(true);
    this.last = { score: -1, tickets: -1, lives: -1, health: -1, mass: -1, massLeft: -1, chai: -1, muted: false, flash: false };
    this.overlay = null;
    this.banner = [];
    this.ending = false;
    this.buildHud();

    const ge = this.game.events;
    ge.off('mp:start');
    ge.off('mp:gameover');
    ge.off('mp:complete');
    ge.on('mp:start', () => this.onStart());
    ge.on('mp:gameover', () => this.showGameOver());
    ge.on('mp:complete', (s: CompleteStats) => this.showComplete(s));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      ge.off('mp:start');
      ge.off('mp:gameover');
      ge.off('mp:complete');
    });

    const kb = this.input.keyboard!;
    kb.on('keydown-P', () => this.togglePause());
    kb.on('keydown-ESC', () => this.onEsc());
    kb.on('keydown-R', () => this.onRestartKey());
    kb.on('keydown-UP', () => this.moveSel(-1));
    kb.on('keydown-DOWN', () => this.moveSel(1));
    kb.on('keydown-W', () => this.moveSel(-1));
    kb.on('keydown-S', () => this.moveSel(1));
    kb.on('keydown-ENTER', () => this.confirm());
    kb.on('keydown-SPACE', () => this.confirm());

    // Auto-pause when the tab loses visibility so timers/audio/inputs never run in the background.
    const onHide = () => {
      if (document.hidden) this.autoPause();
    };
    document.addEventListener('visibilitychange', onHide);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => document.removeEventListener('visibilitychange', onHide));
    this.onStart();
  }

  // ------------------------------------------------------------------------------------------ HUD
  private buildHud(): void {
    const D = DEPTH.prompt;
    for (let i = 0; i < 3; i++) {
      const h = this.add.image(14 + i * 17, 11, 'objects', 'pu_heart').setScale(SPRITE_SCALE * 0.66).setDepth(D);
      this.hearts.push(h);
    }
    this.add.image(76, 11, 'objects', 'icon_head').setScale(SPRITE_SCALE * 0.62).setDepth(D);
    this.livesText = pxText(this, 90, 7, 'X3', { depth: D });
    this.add.image(124, 11, 'objects', 'ticket_0').setScale(SPRITE_SCALE * 0.62).setDepth(D);
    this.ticketText = pxText(this, 138, 7, 'X000', { depth: D, color: COLORS.gold });
    pxText(this, 206, 7, 'SCORE', { depth: D, color: COLORS.cream });
    this.scoreText = pxText(this, 242, 7, '000000', { depth: D });
    pxText(this, 372, 7, `WORLD ${WORLD_ID}`, { depth: D, color: COLORS.cream });
    // mass meter
    this.meterLabel = pxText(this, 7, 22, 'MASS', { depth: D, color: COLORS.gold });
    this.meter = this.add.graphics().setDepth(D);
    this.timers = this.add.graphics().setDepth(D);
    // buttons (hit areas are larger than the icons for touch)
    this.pauseIcon = this.add.graphics().setDepth(D);
    this.soundIcon = this.add.graphics().setDepth(D);
    hitZone(this, 428, 0, 26, 26, () => { if (!inputHub.helpOpen()) this.togglePause(); }).setDepth(D);
    hitZone(this, 454, 0, 26, 26, () => { if (inputHub.helpOpen()) return; audio.unlock(); audio.toggleMute(); }).setDepth(D);
    this.drawIcons();
  }

  private drawIcons(): void {
    const p = this.pauseIcon.clear();
    p.fillStyle(0x000000, 1).fillRect(435, 4, 14, 14);
    p.fillStyle(0xffe9b8, 1).fillRect(438, 7, 3, 8).fillRect(444, 7, 3, 8);
    const s = this.soundIcon.clear();
    s.fillStyle(0x000000, 1).fillRect(459, 4, 14, 14);
    s.fillStyle(0xffe9b8, 1).fillRect(461, 9, 3, 4).fillTriangle(464, 9, 469, 6, 469, 16).fillTriangle(464, 13, 469, 16, 469, 6);
    if (audio.muted) s.lineStyle(2, 0xff5a4d, 1).lineBetween(461, 6, 471, 16);
  }

  private drawMeter(mass: number, massLeft: number, flash: boolean): void {
    const g = this.meter.clear();
    const x = 34;
    const y = 22;
    const w = 72;
    g.fillStyle(0x000000, 1).fillRect(x - 1, y - 1, w + 2, 10);
    g.fillStyle(0x3a2412, 1).fillRect(x, y, w, 8);
    if (massLeft > 0) {
      g.fillStyle(flash ? 0xffffff : 0xff9d2f, 1).fillRect(x, y, Math.round(w * massLeft), 8);
    } else if (mass > 0) {
      const full = mass >= MASS.max;
      g.fillStyle(full && flash ? 0xffffff : 0xffd23f, 1).fillRect(x, y, Math.round((w * mass) / MASS.max), 8);
    }
    g.fillStyle(0xffffff, 0.25).fillRect(x, y, w, 2);
  }

  private drawTimers(chai: number): void {
    const g = this.timers.clear();
    if (chai > 0) {
      g.fillStyle(0x000000, 1).fillRect(114, 22, 42, 10);
      g.fillStyle(0x7fe9ff, 1).fillRect(115, 23, Math.round(40 * chai), 8);
    }
  }

  update(time: number): void {
    const g = this.gameScene;
    if (!g) return;
    const s = g.state;
    const L = this.last;
    if (s.score !== L.score) { L.score = s.score; this.scoreText.setText(String(s.score).padStart(6, '0')); }
    if (s.tickets !== L.tickets) { L.tickets = s.tickets; this.ticketText.setText(`X${String(s.tickets).padStart(3, '0')}`); }
    if (s.lives !== L.lives) { L.lives = s.lives; this.livesText.setText(`X${s.lives}`); }
    if (s.health !== L.health) {
      L.health = s.health;
      this.hearts.forEach((h, i) => h.setTint(i < s.health ? 0xffffff : 0x2a2a2a).setAlpha(i < s.health ? 1 : 0.6));
    }
    const massLeft = g.powers.fraction('mass');
    const chai = g.powers.fraction('chai');
    const flash = Math.floor(time / 120) % 2 === 0;
    if (s.mass !== L.mass || Math.abs(massLeft - L.massLeft) > 0.005 || (flash !== L.flash && (s.mass >= MASS.max || massLeft > 0))) {
      L.mass = s.mass; L.massLeft = massLeft; L.flash = flash;
      this.drawMeter(s.mass, massLeft, flash);
      this.meterLabel.setText(massLeft > 0 ? 'MASS!' : 'MASS');
    }
    if (Math.abs(chai - L.chai) > 0.005) { L.chai = chai; this.drawTimers(chai); }
    if (audio.muted !== L.muted) { L.muted = audio.muted; this.drawIcons(); }
  }

  // ------------------------------------------------------------------------------------- banners
  private onStart(): void {
    this.closeOverlay(false);
    inputHub.onGameStart();
    this.ending = false;
    this.banner.forEach((o) => o.destroy());
    this.banner = [];
    const bar = this.add.rectangle(0, 96, LOGICAL_W, 56, 0x000000, 0.55).setOrigin(0, 0).setDepth(UI_DEPTH);
    const t1 = pxText(this, 240, 104, `WORLD ${WORLD_ID}`, { align: 'center', color: COLORS.gold, depth: UI_DEPTH + 1, scale: 2 });
    const t2 = pxText(this, 240, 128, 'PALLETOORI RACHA', { align: 'center', color: COLORS.cream, depth: UI_DEPTH + 1 });
    this.banner = [bar, t1, t2];
    this.tweens.add({
      targets: this.banner, alpha: 0, delay: 1700, duration: 450,
      onComplete: () => { this.banner.forEach((o) => o.destroy()); this.banner = []; },
    });
  }

  // ------------------------------------------------------------------------------------ overlays
  private makeOverlay(kind: Overlay['kind'], title: string, titleColor: number, lines: Array<[string, number]>, items: Array<{ text: () => string; action: () => void }>, titleScale = 2): void {
    this.closeOverlay(false);
    const objs: Phaser.GameObjects.GameObject[] = [];
    objs.push(this.add.rectangle(0, 0, LOGICAL_W, LOGICAL_H, 0x000000, kind === 'gameover' || kind === 'complete' ? 0.86 : 0.72).setOrigin(0, 0).setDepth(UI_DEPTH).setInteractive());
    objs.push(pxText(this, 240, 40, title, { align: 'center', color: titleColor, depth: UI_DEPTH + 1, scale: titleScale }));
    lines.forEach(([t, c], i) => objs.push(pxText(this, 240, 78 + i * 14, t, { align: 'center', color: c, depth: UI_DEPTH + 1 })));
    const baseY = 78 + lines.length * 14 + 14;
    const labels = items.map((it, i) => {
      const y = baseY + i * 18;
      const l = pxText(this, 240, y, it.text(), { align: 'center', depth: UI_DEPTH + 1 });
      objs.push(l);
      const z = hitZone(this, 150, y - 5, 180, 17, () => {
        if (inputHub.helpOpen()) return; // the DOM help card sits on top of the menu
        audio.unlock();
        if (this.overlay) { this.overlay.sel = i; this.confirm(); }
      }).setDepth(UI_DEPTH + 2);
      objs.push(z);
      return l;
    });
    this.overlay = { kind, objs, labels, actions: items.map((i) => i.action), texts: items.map((i) => i.text), sel: 0 };
    this.refreshSel();
  }

  private refreshSel(): void {
    const o = this.overlay;
    if (!o) return;
    o.labels.forEach((l, i) => {
      l.setText(`${i === o.sel ? '> ' : '  '}${o.texts[i]()}`.toUpperCase());
      l.setTint(i === o.sel ? COLORS.gold : COLORS.white);
    });
  }

  private moveSel(d: number): void {
    const o = this.overlay;
    if (!o || o.kind === 'controls' || inputHub.helpOpen()) return;
    o.sel = (o.sel + d + o.actions.length) % o.actions.length;
    bus.emit('sfx', 'menu');
    this.refreshSel();
  }

  private confirm(): void {
    const o = this.overlay;
    if (!o) return;
    if (inputHub.helpOpen()) return inputHub.closeHelp();
    audio.unlock();
    bus.emit('sfx', 'select');
    o.actions[o.sel]?.();
    this.refreshSel();
  }

  private closeOverlay(resume: boolean): void {
    if (!this.overlay) return;
    this.overlay.objs.forEach((o) => o.destroy());
    this.overlay = null;
    if (resume) this.resumeGame();
  }

  // pause --------------------------------------------------------------------------------------
  private canPause(): boolean {
    const g = this.gameScene;
    return !!g && !this.overlay && !this.ending && (g.mode === 'playing' || g.mode === 'defeat');
  }

  private onEsc(): void {
    if (inputHub.helpOpen()) return inputHub.closeHelp();
    if (this.overlay?.kind === 'pause') this.resumeFromOverlay();
    else if (this.overlay?.kind === 'controls') this.showPause();
    else this.togglePause();
  }

  togglePause(): void {
    if (inputHub.helpOpen()) return inputHub.closeHelp();
    if (this.overlay?.kind === 'pause') return this.resumeFromOverlay();
    if (this.canPause()) this.pauseGame();
  }

  private autoPause(): void {
    if (this.canPause()) this.pauseGame();
  }

  private pauseGame(): void {
    const g = this.gameScene;
    if (!g) return;
    this.scene.pause('Game');
    g.paused = true;
    resetTouchState();
    bus.emit('paused', true);
    this.showPause();
  }

  private showPause(): void {
    this.makeOverlay('pause', 'PAUSED', COLORS.gold, [], [
      { text: () => 'RESUME', action: () => this.resumeFromOverlay() },
      { text: () => 'RESTART', action: () => this.restart() },
      { text: () => `SOUND: ${audio.muted ? 'OFF' : 'ON'}`, action: () => audio.toggleMute() },
      { text: () => 'CONTROLS', action: () => this.showControls() },
      ...this.touchPauseItems(),
      { text: () => 'EXIT TO MENU', action: () => this.exitToMenu() },
    ]);
  }

  /** Touch-only pause-menu entries: control scheme preference + gesture help. */
  private touchPauseItems(): Array<{ text: () => string; action: () => void }> {
    if (!inputHub.touchRelevant()) return [];
    return [
      {
        text: () => `TOUCH: ${inputHub.getScheme() === 'gesture' ? 'GESTURES' : 'CLASSIC BUTTONS'}`,
        action: () => inputHub.setScheme(inputHub.getScheme() === 'gesture' ? 'classic' : 'gesture'),
      },
      { text: () => 'GESTURE HELP', action: () => inputHub.showHelp() },
    ];
  }

  private showControls(): void {
    this.makeOverlay('controls', 'CONTROLS', COLORS.gold, [
      ['MOVE: { } OR A D', COLORS.white],
      ['JUMP: SPACE, ^ OR W', COLORS.white],
      ['ENTER TUNNEL: | OR S', COLORS.white],
      ['PAUSE: P OR ESC   MUTE: M', COLORS.white],
      ['RESTART: R   FULLSCREEN: F', COLORS.white],
      ['TOUCH: SWIPE { } MOVE   TAP OR SWIPE ^ JUMP', COLORS.cyan],
      ['SWIPE | AT A TUNNEL TO ENTER', COLORS.cyan],
    ], [{ text: () => 'BACK', action: () => this.showPause() }]);
  }

  private resumeFromOverlay(): void {
    this.closeOverlay(true);
  }

  private resumeGame(): void {
    const g = this.gameScene;
    this.scene.resume('Game');
    if (g) g.paused = false;
    bus.emit('paused', false);
  }

  // end screens --------------------------------------------------------------------------------
  private fmt(ms: number): string {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  private showGameOver(): void {
    this.ending = true;
    const g = this.gameScene;
    const st = g?.stats();
    this.makeOverlay('gameover', 'GAME OVER', COLORS.red, [
      [`SCORE ${String(st?.score ?? 0).padStart(6, '0')}`, COLORS.white],
      [`TICKETS ${st?.tickets ?? 0}`, COLORS.gold],
      [`BEST ${String(st?.best ?? 0).padStart(6, '0')}`, COLORS.cream],
    ], [
      { text: () => 'TRY AGAIN', action: () => this.restart() },
      { text: () => 'EXIT', action: () => this.exitToMenu() },
    ]);
  }

  private showComplete(s: CompleteStats): void {
    this.ending = true;
    const lines: Array<[string, number]> = [
      ['WORLD 1-1 CLEARED', COLORS.cream],
      [`SCORE ${String(s.score).padStart(6, '0')}${s.newBestScore ? '  NEW BEST!' : ''}`, s.newBestScore ? COLORS.green : COLORS.white],
      [`TICKETS ${s.tickets} / ${s.totalTickets}`, COLORS.gold],
      [`KODI DEFEATED ${s.enemies}`, COLORS.white],
      [`TIME ${this.fmt(s.timeMs)}${s.newBestTime ? '  BEST!' : `  BEST ${this.fmt(s.current.bestTimeMs)}`}`, COLORS.cyan],
      [`BEST SCORE ${String(s.current.bestScore).padStart(6, '0')}`, COLORS.cream],
    ];
    this.makeOverlay('complete', 'BLOCKBUSTER!', COLORS.gold, lines, [
      { text: () => 'PLAY AGAIN', action: () => this.restart() },
      { text: () => 'BACK TO MENU', action: () => this.exitToMenu() },
    ], 2);
    const t = this.overlay?.objs[1] as Phaser.GameObjects.BitmapText | undefined;
    if (t) this.tweens.add({ targets: t, scale: t.scale * 1.08, yoyo: true, repeat: -1, duration: 420 });
    // "WORLD 1-2" is intentionally NOT offered: only World 1-1 exists in this build.
  }

  // actions ------------------------------------------------------------------------------------
  private onRestartKey(): void {
    const g = this.gameScene;
    if (!g || inputHub.helpOpen()) return;
    if (this.overlay?.kind === 'controls') return;
    this.restart();
  }

  private restart(): void {
    const g = this.gameScene;
    this.closeOverlay(false);
    this.ending = false;
    this.scene.resume('Game');
    bus.emit('paused', false);
    resetTouchState();
    g?.restartRun();
  }

  private exitToMenu(): void {
    this.closeOverlay(false);
    bus.emit('paused', false);
    bus.emit('musicStop', undefined);
    audio.newRun();
    resetTouchState();
    this.scene.stop('Game');
    this.scene.start('Menu');
    this.scene.stop();
  }
}

interface CompleteStats {
  score: number;
  tickets: number;
  totalTickets: number;
  enemies: number;
  timeMs: number;
  newBestScore: boolean;
  newBestTime: boolean;
  current: { bestScore: number; bestTimeMs: number; bestTickets: number };
}
