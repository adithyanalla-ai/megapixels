import Phaser from 'phaser';
import {
  CAM_ORIGIN_X, CAM_ORIGIN_Y, DEPTH, GROUND_Y, LOGICAL_H, LOGICAL_W, MASS, PHYSICS, SCORE, SPRITE_SCALE,
  ONE_WAY_THICKNESS,
} from '../config/constants';
import { createAnimations } from '../animations/animationDefs';
import { audio, bus, persistence } from '../services';
import { GameState } from '../systems/GameState';
import { PowerUpSystem } from '../systems/PowerUpSystem';
import { InputController } from '../player/InputController';
import { resetTouchState, touchState } from '../player/TouchState';
import { Player } from '../entities/Player';
import { BLOCK_SIZE, ClayBlock, SurpriseBox } from '../entities/Blocks';
import { Chicken, Coconut } from '../entities/Enemies';
import { Pickup, TICKET_HIT, type PickupKind } from '../entities/Items';
import { burst, confetti, dust, popup, ring, spark } from '../entities/fx';
import { world11, S } from '../levels/world1-1';
import type { LevelData, PlatformData, RewardType } from '../levels/types';
import { COLORS, pxText } from '../ui/PixelFont';
import { mulberry32 } from '../utils/rng';

type Mode = 'playing' | 'defeat' | 'gameover' | 'complete' | 'transition';

interface TicketRef { id: string; sprite: Phaser.GameObjects.Sprite; x: number; y: number; taken: boolean; bonus: boolean }

const FRAME_W: Record<string, number> = { // texel widths of platform frames
  wood_small: 59, wood_med: 171, wood_long: 264, grass_small: 58, grass_med: 171, grass_long: 264, roof_med: 175, roof_long: 269, ornate: 78,
};

export class GameScene extends Phaser.Scene {
  level: LevelData = world11;
  state!: GameState;
  powers!: PowerUpSystem;
  player!: Player;
  inputCtl!: InputController;
  mode: Mode = 'playing';
  inBonus = false;
  checkpointReached = false;
  paused = false;
  songActive = false;

  private solids: Phaser.GameObjects.Zone[] = [];
  private oneWay: Phaser.GameObjects.Zone[] = [];
  private movers: Array<{ zone: Phaser.GameObjects.Zone; sprite: Phaser.GameObjects.Image; x1: number; x2: number; dir: 1 | -1; speed: number }> = [];
  private boxes: SurpriseBox[] = [];
  private clays: ClayBlock[] = [];
  private chickens: Chicken[] = [];
  private coconuts: Coconut[] = [];
  private coconutTriggered = new Set<string>();
  private pickups: Pickup[] = [];
  private tickets: TicketRef[] = [];
  private bg!: Phaser.GameObjects.TileSprite;
  private tunnelSprite!: Phaser.GameObjects.Sprite;
  private cinema!: Phaser.GameObjects.Sprite;
  private checkpointBoard!: Phaser.GameObjects.Image;
  private checkpointText!: Phaser.GameObjects.BitmapText;
  private prompt!: Phaser.GameObjects.BitmapText;
  private massAura!: Phaser.GameObjects.Image;
  private rng = mulberry32(world11.seed);
  private giftCount = 0;
  private camCx = 0;
  private lookAhead = 0;
  private camMin = 0;
  private camMax = world11.width;
  private shake = 0;
  private tickFrame = 0;
  private respawnTimer?: Phaser.Time.TimerEvent;
  /** What happens when the defeat pose ends (respawn / game over). Cleared when it runs, so it can only ever run once. */
  private defeatAction: (() => void) | null = null;
  private defeatAtMs = 0;
  private defeatSeq = 0;
  private defeatPrevJump = false;
  private pitFalls = 0;
  private deathAtRespawn = false;
  private unsub: Array<() => void> = [];
  /** exposed for tests */
  debugLog: string[] = [];

  constructor() {
    super('Game');
  }

  // =================================================================================================
  create(): void {
    this.level = world11;
    this.mode = 'playing';
    this.defeatAction = null;
    this.inBonus = false;
    this.checkpointReached = false;
    this.paused = false;
    this.songActive = false;
    this.solids = [];
    this.oneWay = [];
    this.movers = [];
    this.boxes = [];
    this.clays = [];
    this.chickens = [];
    this.coconuts = [];
    this.coconutTriggered = new Set();
    this.pickups = [];
    this.tickets = [];
    this.giftCount = 0;
    this.rng = mulberry32(this.level.seed);
    this.shake = 0;
    this.pitFalls = 0;
    this.camMin = 0;
    this.camMax = this.level.width;

    createAnimations(this);
    this.state = new GameState();
    this.powers = new PowerUpSystem();
    audio.newRun();
    persistence.recordPlay();

    const cam = this.cameras.main;
    cam.setZoom(2).setRoundPixels(true).setBackgroundColor(0x120a07);

    this.buildBackground();
    this.buildTerrain();
    this.buildScenery();
    this.buildBlocks();
    this.buildCollectibles();
    this.buildEnemies();
    this.buildBonusRoom();
    this.buildPlayer();
    this.wireSystems();
    this.buildColliders();

    resetTouchState(); // never inherit a finger from the menu / previous run
    this.inputCtl = new InputController(this);
    this.camCx = Phaser.Math.Clamp(this.player.x + 40, this.camMin + LOGICAL_W / 2, this.camMax - LOGICAL_W / 2);
    this.applyCamera();

    if (new URLSearchParams(location.search).get('bodies') === '1') this.physics.world.createDebugGraphic();
    this.unsub = [
      audio.on('altRunStart', () => this.setSongMode(true)),
      audio.on('altRunEnd', () => this.setSongMode(false)),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.cleanup());
    bus.emit('musicStart', undefined);
    this.game.events.emit('mp:start');
  }

  private cleanup(): void {
    this.respawnTimer?.remove();
    this.unsub.forEach((f) => f());
    this.unsub = [];
    this.state.clear();
    this.powers.clear();
    touchState.interactVisible = false;
  }

  // ------------------------------------------------------------------------------------------ build
  private buildBackground(): void {
    this.bg = this.add.tileSprite(CAM_ORIGIN_X, CAM_ORIGIN_Y, LOGICAL_W, 214, 'bg_village')
      .setOrigin(0, 0).setScrollFactor(0).setTileScale(SPRITE_SCALE, SPRITE_SCALE).setDepth(DEPTH.bg);
    this.add.rectangle(CAM_ORIGIN_X, CAM_ORIGIN_Y + 214, LOGICAL_W, LOGICAL_H - 214, 0x140b07)
      .setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH.pit);
  }

  private zone(x: number, y: number, w: number, h: number, dynamic = false): Phaser.GameObjects.Zone {
    const z = this.add.zone(x, y, w, h);
    this.physics.add.existing(z, !dynamic);
    return z;
  }

  private buildTerrain(): void {
    const lv = this.level;
    for (const seg of lv.ground) {
      this.groundVisual(seg.x, seg.w, 0xffffff);
      this.solids.push(this.zone(seg.x + seg.w / 2, S + 60, seg.w, 120));
    }
    // invisible walls so the player cannot leave the level
    this.solids.push(this.zone(-12, 100, 24, 900));
    this.solids.push(this.zone(lv.width + 12, 100, 24, 900));
    // one-way platforms
    for (const p of lv.platforms) this.addPlatform(p);
    for (const m of lv.movers) {
      const w = FRAME_W[m.kind] / 2;
      const z = this.zone((m.x1 + m.x2) / 2, m.y + ONE_WAY_THICKNESS / 2, w, ONE_WAY_THICKNESS, true);
      const body = z.body as Phaser.Physics.Arcade.Body;
      body.setImmovable(true).setAllowGravity(false);
      body.checkCollision.down = body.checkCollision.left = body.checkCollision.right = false;
      const sprite = this.add.image(z.x, m.y, 'platforms', `plat_${m.kind}`).setOrigin(0.5, 0).setScale(SPRITE_SCALE).setDepth(DEPTH.platforms);
      z.setPosition(m.x1, m.y + ONE_WAY_THICKNESS / 2);
      body.reset(m.x1, m.y + ONE_WAY_THICKNESS / 2);
      body.setVelocityX(m.speed);
      this.movers.push({ zone: z, sprite, x1: m.x1, x2: m.x2, dir: 1, speed: m.speed });
    }
  }

  private groundVisual(x: number, w: number, tint: number): void {
    const capL = 29.5;
    const capR = 29;
    const OVERLAP = 1; // mid tiles run 1px under the caps (caps draw on top) so no sub-texel seam can show through
    const caps: Phaser.GameObjects.GameObject[] = [];
    const mids: Phaser.GameObjects.GameObject[] = [];
    caps.push(this.add.image(x, GROUND_Y, 'terrain', 'ground_left').setOrigin(0, 0).setScale(SPRITE_SCALE));
    caps.push(this.add.image(x + w - capR, GROUND_Y, 'terrain', 'ground_right').setOrigin(0, 0).setScale(SPRITE_SCALE));
    mids.push(this.add.tileSprite(x + capL - OVERLAP, GROUND_Y, w - capL - capR + OVERLAP * 2, 32, 'ground_top').setOrigin(0, 0).setTileScale(SPRITE_SCALE, SPRITE_SCALE));
    caps.push(this.add.image(x, GROUND_Y + 32, 'terrain', 'soil_left').setOrigin(0, 0).setScale(SPRITE_SCALE));
    caps.push(this.add.image(x + w - 28.5, GROUND_Y + 32, 'terrain', 'soil_right').setOrigin(0, 0).setScale(SPRITE_SCALE));
    mids.push(this.add.tileSprite(x + 29 - OVERLAP, GROUND_Y + 32, w - 29 - 28.5 + OVERLAP * 2, 32, 'ground_soil').setOrigin(0, 0).setTileScale(SPRITE_SCALE, SPRITE_SCALE));
    const style = (o: Phaser.GameObjects.GameObject, d: number) => {
      (o as unknown as Phaser.GameObjects.Components.Depth).setDepth(d);
      if (tint !== 0xffffff) (o as unknown as Phaser.GameObjects.Image).setTint(tint);
    };
    mids.forEach((o) => style(o, DEPTH.terrain));
    caps.forEach((o) => style(o, DEPTH.terrain + 0.01));
  }

  private addPlatform(p: PlatformData): void {
    const w = FRAME_W[p.kind] / 2;
    this.add.image(p.x, p.y, 'platforms', `plat_${p.kind}`).setOrigin(0.5, 0).setScale(SPRITE_SCALE).setDepth(DEPTH.platforms);
    const z = this.zone(p.x, p.y + ONE_WAY_THICKNESS / 2, w - 2, ONE_WAY_THICKNESS);
    const body = z.body as Phaser.Physics.Arcade.StaticBody;
    body.checkCollision.down = body.checkCollision.left = body.checkCollision.right = false;
    this.oneWay.push(z);
  }

  private buildScenery(): void {
    const lv = this.level;
    // signs: wooden board + posts, text drawn programmatically
    for (const s of lv.signs) {
      const frame = s.wide ? 'plat_wood_long' : 'plat_wood_med';
      const w = s.wide ? 132 : 85.5;
      this.add.rectangle(s.x - w / 2 + 14, S - 26, 4, 26, 0x5b3a1e).setOrigin(0.5, 0).setDepth(DEPTH.decor);
      this.add.rectangle(s.x + w / 2 - 14, S - 26, 4, 26, 0x5b3a1e).setOrigin(0.5, 0).setDepth(DEPTH.decor);
      this.add.image(s.x, S - 42, 'platforms', frame).setOrigin(0.5, 0).setScale(SPRITE_SCALE).setDepth(DEPTH.decor + 1);
      pxText(this, s.x, S - 36, s.text, { align: 'center', color: COLORS.cream, depth: DEPTH.decor + 2 });
    }
    // INTERVAL checkpoint
    const cx = lv.checkpoint.x;
    this.add.rectangle(cx - 52, S - 64, 5, 64, 0x5b3a1e).setOrigin(0.5, 0).setDepth(DEPTH.decor);
    this.add.rectangle(cx + 52, S - 64, 5, 64, 0x5b3a1e).setOrigin(0.5, 0).setDepth(DEPTH.decor);
    this.checkpointBoard = this.add.image(cx, S - 72, 'platforms', 'plat_wood_long').setOrigin(0.5, 0).setScale(SPRITE_SCALE).setDepth(DEPTH.decor + 1).setTint(0xb8b8b8);
    this.checkpointText = pxText(this, cx, S - 66, 'INTERVAL', { align: 'center', color: COLORS.grey, depth: DEPTH.decor + 2 });
    // tunnel
    this.tunnelSprite = this.add.sprite(lv.tunnel.x, S + 1, 'objects', 'tunnel_closed').setOrigin(0.5, 1).setScale(SPRITE_SCALE).setDepth(DEPTH.decor + 1);
    // cinema goal
    this.cinema = this.add.sprite(lv.goal.x, S + 1, 'objects', 'cinema_closed').setOrigin(0.5, 1).setScale(SPRITE_SCALE).setDepth(DEPTH.decor + 1);
    this.prompt = pxText(this, 0, 0, '', { align: 'center', color: COLORS.gold, depth: DEPTH.prompt }).setVisible(false);
    this.massAura = this.add.image(0, 0, 'objects', 'fx_ring').setScale(SPRITE_SCALE * 0.9).setDepth(DEPTH.player - 1).setVisible(false).setAlpha(0.8);
  }

  private buildBlocks(): void {
    const lv = this.level;
    for (const b of lv.boxes) {
      const box = new SurpriseBox(this, b);
      this.boxes.push(box);
    }
    for (const c of lv.clay) this.clays.push(new ClayBlock(this, c));
    for (const d of lv.drums) {
      const spr = this.add.sprite(d.x, S + 1, 'objects', 'drum_0').setOrigin(0.5, 0.96).setScale(SPRITE_SCALE).setDepth(DEPTH.blocks);
      const z = this.zone(d.x, S - 12, 34, 24);
      z.setData('drum', spr);
      this.drumZones.push(z);
    }
  }
  private drumZones: Phaser.GameObjects.Zone[] = [];

  private buildCollectibles(): void {
    const lv = this.level;
    const mk = (id: string, x: number, y: number, bonus: boolean) => {
      const s = this.add.sprite(x, y, 'objects', 'ticket_0').setScale(SPRITE_SCALE).setDepth(DEPTH.collectibles);
      this.tickets.push({ id, sprite: s, x, y, taken: false, bonus });
    };
    for (const t of lv.tickets) mk(t.id, t.x, t.y, false);
    for (const t of lv.bonus.tickets) mk(t.id, t.x, t.y, true);
    for (const p of [...lv.pickups, ...lv.bonus.pickups]) {
      this.pickups.push(new Pickup(this, p.id, p.type as PickupKind, p.x, p.y));
    }
  }

  private buildEnemies(): void {
    for (const c of this.level.chickens) {
      const ch = new Chicken(this, c, S + 1);
      this.chickens.push(ch);
    }
  }

  private buildBonusRoom(): void {
    const b = this.level.bonus;
    this.add.rectangle(b.originX, 0, b.width, LOGICAL_H, 0x1c1530).setOrigin(0, 0).setDepth(DEPTH.pit + 1);
    for (let i = 0; i < 6; i++) {
      this.add.rectangle(b.originX + 40 + i * 84, 0, 18, 40 + (i % 3) * 22, 0x2a2047).setOrigin(0.5, 0).setDepth(DEPTH.pit + 2);
      this.add.rectangle(b.originX + 40 + i * 84, S, 26, 18 + (i % 2) * 14, 0x2a2047).setOrigin(0.5, 1).setDepth(DEPTH.pit + 2);
    }
    this.groundVisual(b.originX, b.width, 0x9a8cc8);
    this.solids.push(this.zone(b.originX + b.width / 2, S + 60, b.width, 120));
    this.solids.push(this.zone(b.originX - 12, 100, 24, 900));
    this.solids.push(this.zone(b.originX + b.width + 12, 100, 24, 900));
    for (const p of b.platforms) this.addPlatform(p);
    pxText(this, b.originX + 240, 40, 'SECRET ROOM!', { align: 'center', color: COLORS.gold, depth: DEPTH.decor });
    this.add.sprite(b.exitX, S + 1, 'objects', 'tunnel_open').setOrigin(0.5, 1).setScale(SPRITE_SCALE).setDepth(DEPTH.decor + 1);
  }

  private buildPlayer(): void {
    this.player = new Player(this, this.level.spawn.x, S);
    this.player.arcade.reset(this.level.spawn.x, S);
  }

  // ----------------------------------------------------------------------------------------- systems
  private wireSystems(): void {
    this.powers.on('start', ({ kind }) => {
      if (kind === 'chai') {
        this.player.model.speedMultiplier = PHYSICS.chaiSpeedMultiplier;
        this.player.setTint(0xbff6ff);
      } else {
        this.player.massMode = true;
        this.player.invulnerableMs = 0;
        this.player.setAlpha(1);
        this.player.setTint(0xffe27a);
        this.massAura.setVisible(true);
        bus.emit('sfx', 'massStart');
      }
    });
    this.powers.on('end', ({ kind }) => {
      if (kind === 'chai') {
        this.player.model.speedMultiplier = 1;
        if (!this.powers.isActive('mass')) this.player.clearTint();
        else this.player.setTint(0xffe27a);
      } else {
        this.player.massMode = false;
        this.player.invulnerableMs = 600;
        this.massAura.setVisible(false);
        if (this.powers.isActive('chai')) this.player.setTint(0xbff6ff);
        else this.player.clearTint();
        bus.emit('sfx', 'massEnd');
      }
    });
    // Design choice: the Mass meter auto-activates Mass Mode the moment it fills (no extra button press).
    this.state.on('massFull', () => {
      this.state.resetMass();
      this.startMass();
    });
    this.state.on('lifeLost', () => undefined);
  }

  private startMass(): void {
    this.powers.activate('mass');
    popup(this, this.player.x, this.player.y - 52, 'MASS MODE!', COLORS.gold);
    ring(this, this.player.x, this.player.y - 20);
    confetti(this, this.player.x, this.player.y - 30, 8);
    this.player.reactReward();
  }

  private buildColliders(): void {
    const p = this.player;
    this.physics.add.collider(p, this.solids);
    this.physics.add.collider(p, this.oneWay, undefined, (pl, plat) => this.oneWayCheck(pl as Player, plat as Phaser.GameObjects.Zone));
    // Arcade's own platform friction carries the player along a moving platform (body.friction.x = 1).
    this.physics.add.collider(p, this.movers.map((m) => m.zone), undefined, (pl, plat) => this.oneWayCheck(pl as Player, plat as Phaser.GameObjects.Zone));
    this.physics.add.collider(p, this.boxes.map((b) => b.zone), (_pl, z) => this.onBoxHit(z as Phaser.GameObjects.Zone), (pl, z) => this.boxProcess(pl as Player, z as Phaser.GameObjects.Zone));
    this.physics.add.collider(p, this.clays.map((c) => c.zone), (_pl, z) => this.onClayHit(z as Phaser.GameObjects.Zone));
    this.physics.add.collider(p, this.drumZones, (pl, z) => this.onDrum(pl as Player, z as Phaser.GameObjects.Zone));
    this.physics.add.overlap(p, this.chickens, (pl, c) => this.onChicken(pl as Player, c as Chicken));
  }

  private oneWayCheck(pl: Player, plat: Phaser.GameObjects.Zone): boolean {
    const pb = pl.arcade;
    const top = (plat.body as Phaser.Physics.Arcade.StaticBody | Phaser.Physics.Arcade.Body).top;
    return pb.velocity.y >= 0 && pb.prev.y + pb.height <= top + 4;
  }

  private boxProcess(pl: Player, z: Phaser.GameObjects.Zone): boolean {
    const box = z.getData('ref') as SurpriseBox;
    if (box.revealed) return true;
    // hidden block: only solid when the player jumps into it from below
    const pb = pl.arcade;
    return pb.velocity.y < 0 && pb.prev.y >= (z.body as Phaser.Physics.Arcade.StaticBody).bottom - 3;
  }

  // ----------------------------------------------------------------------------------------- hits
  private onBoxHit(z: Phaser.GameObjects.Zone): void {
    const pb = this.player.arcade;
    if (!pb.touching.up && !pb.blocked.up) return;
    const box = z.getData('ref') as SurpriseBox;
    const first = box.hit();
    bus.emit('sfx', 'boxHit');
    if (first) this.releaseReward(box.reward, box.data.id, box.data.x, box.data.y - BLOCK_SIZE / 2);
  }

  private onClayHit(z: Phaser.GameObjects.Zone): void {
    const pb = this.player.arcade;
    if (!pb.touching.up && !pb.blocked.up) return;
    const clay = z.getData('ref') as ClayBlock;
    const broke = clay.hit(this.powers.isActive('mass'));
    bus.emit('sfx', broke ? 'break' : 'boxHit');
    if (broke) {
      if (this.state.breakBlock(clay.data.id)) popup(this, clay.data.x, clay.data.y - 20, `+${SCORE.clayBreak}`, COLORS.cream);
      if (clay.data.reveal) this.releaseReward(clay.data.reveal, `${clay.data.id}_r`, clay.data.x, clay.data.y - 14);
    }
  }

  private releaseReward(type: RewardType, id: string, x: number, y: number): void {
    if (type === 'ticket') {
      if (this.collectTicketById(`${id}_t`)) {
        const s = this.add.sprite(x, y - 6, 'objects', 'ticket_0').setScale(SPRITE_SCALE).setDepth(DEPTH.fx);
        s.play('ticket_spin');
        this.tweens.add({ targets: s, y: y - 40, alpha: 0, duration: 520, ease: 'Cubic.easeOut', onComplete: () => s.destroy() });
        popup(this, x, y - 30, `+${SCORE.ticket}`);
      }
      return;
    }
    const kind = type as PickupKind;
    const pu = new Pickup(this, `${id}_p`, kind, x, y);
    pu.popOut(this, y);
    this.pickups.push(pu);
    spark(this, x, y);
  }

  private collectTicketById(id: string): boolean {
    const mass = this.powers.isActive('mass') ? 0 : undefined;
    const ok = this.state.collectTicket(id, undefined, mass);
    if (ok) bus.emit('sfx', 'ticket');
    return ok;
  }

  private onDrum(pl: Player, z: Phaser.GameObjects.Zone): void {
    const pb = pl.arcade;
    if (!pb.touching.down) return;
    pb.setVelocityY(PHYSICS.drumBounce);
    pl.model.forcedHold = true;
    pl.model.consumeCoyote();
    const spr = z.getData('drum') as Phaser.GameObjects.Sprite;
    spr.play('drum_bounce');
    bus.emit('sfx', 'drum');
    ring(this, z.x, S - 22);
    this.debugLog.push('drum');
  }

  private onChicken(pl: Player, c: Chicken): void {
    if (c.defeated || this.mode !== 'playing') return;
    const pb = pl.arcade;
    const stomp = pb.velocity.y > 0 && pb.prev.y + pb.height <= c.arcade.top + 9;
    if (stomp) {
      this.defeatChicken(c);
      pb.setVelocityY(PHYSICS.stompBounce);
      pl.model.forcedHold = true;
      pl.model.consumeCoyote();
    } else if (this.powers.isActive('mass')) {
      this.defeatChicken(c);
    } else {
      this.takeDamage(c.x);
    }
  }

  private defeatChicken(c: Chicken): void {
    if (c.defeated) return;
    c.defeat();
    const mass = this.powers.isActive('mass') ? 0 : undefined;
    if (this.state.defeatEnemy(c.cfg.id, undefined, mass)) {
      popup(this, c.x, c.y - 30, `+${SCORE.chickenStomp}`, COLORS.cream);
      burst(this, c.x, c.y - 12);
      bus.emit('sfx', 'stomp');
      // the funny reaction: once per defeated chicken, skipped while another recording speaks (never on damage)
      audio.enemyDefeated();
    }
  }

  takeDamage(fromX: number): void {
    const pl = this.player;
    if (this.mode !== 'playing' || pl.invulnerableMs > 0 || this.powers.isActive('mass')) return;
    const dead = this.state.damage();
    if (dead) {
      this.loseLife('damage');
      return;
    }
    pl.hurt(fromX);
    bus.emit('sfx', 'damage');
    this.shake = 5;
  }

  // ------------------------------------------------------------------------------------- life flow
  private loseLife(reason: 'damage' | 'pit'): void {
    if (this.mode !== 'playing') return;
    this.mode = 'defeat';
    resetTouchState();
    this.powers.clear();
    this.player.model.speedMultiplier = 1;
    this.player.massMode = false;
    this.player.clearTint();
    this.massAura.setVisible(false);
    this.endSong();
    const variant = audio.pickDefeatVariant();
    const gameOver = this.state.loseLife();
    bus.emit('lifeLost', { variant });
    bus.emit('sfx', 'lifeLost');
    this.deathAtRespawn = reason === 'pit';
    // hold the final defeat frame for as long as the (meme) clip keeps playing
    const holdMs = audio.defeatHoldMs(variant);
    if (reason === 'pit') {
      this.pitFalls += 1;
      // pit death: continue the defeat at the respawn point (the fall happens off-screen)
      this.placeAtRespawn();
    }
    this.player.defeat(variant);
    this.player.arcade.setGravityY(0);
    if (gameOver) bus.emit('gameOver', undefined);
    this.defeatAction = gameOver
      ? () => {
          this.mode = 'gameover';
          persistence.recordBestScore(this.state.score);
          this.game.events.emit('mp:gameover', this.stats());
        }
      : () => this.respawn();
    this.defeatAtMs = this.time.now;
    this.defeatSeq = touchState.gesture.jumpSeq;
    this.defeatPrevJump = true;
    this.respawnTimer?.remove();
    this.respawnTimer = this.time.delayedCall(holdMs, () => this.endDefeat(false));
  }

  /** Input-protection interval before a defeat can be skipped (long on touch: no accidental skips). */
  private static readonly SKIP_PROTECT_MS = { keyboard: 350, touch: 650 };

  /**
   * Ends the defeat pose exactly once, whether the timer ran out or the player chose to continue.  A skipped
   * defeat cancels its audio at once; a stale timer finds `defeatAction` already null and does nothing.
   */
  private endDefeat(skipped: boolean): void {
    const action = this.defeatAction;
    if (!action || this.mode !== 'defeat') return;
    this.defeatAction = null;
    this.respawnTimer?.remove();
    this.respawnTimer = undefined;
    this.prompt.setVisible(false);
    if (skipped) audio.cancelVoice();
    action();
  }

  private updateDefeatSkip(): void {
    if (!this.defeatAction) return;
    const touch = touchState.lastInput === 'touch';
    const protect = touch ? GameScene.SKIP_PROTECT_MS.touch : GameScene.SKIP_PROTECT_MS.keyboard;
    const elapsed = this.time.now - this.defeatAtMs;
    const key = this.inputCtl.anyActionJustPressed();
    const jumpNow = touchState.jump;
    const tapped = touchState.gesture.jumpSeq !== this.defeatSeq || (jumpNow && !this.defeatPrevJump);
    this.defeatPrevJump = jumpNow;
    if (elapsed < protect) {
      // taps / presses during the protection interval are swallowed, not queued
      this.defeatSeq = touchState.gesture.jumpSeq;
      return;
    }
    if (!this.prompt.visible) {
      this.prompt.setVisible(true).setText(touch ? 'TAP TO CONTINUE' : 'SPACE TO CONTINUE').setPosition(this.player.x, S - 70);
    }
    if (key || tapped) this.endDefeat(true);
  }

  private respawnPoint(): number {
    return this.checkpointReached ? this.level.checkpoint.x : this.level.spawn.x;
  }

  private placeAtRespawn(): void {
    if (this.inBonus) this.exitBonus(true);
    const x = this.respawnPoint();
    this.player.respawn(x, S, 0);
    this.player.enter('IDLE');
    this.clearCoconuts();
    this.camCx = Phaser.Math.Clamp(x + 40, this.camMin + LOGICAL_W / 2, this.camMax - LOGICAL_W / 2);
    this.applyCamera();
  }

  private respawn(): void {
    this.state.restoreHealth();
    if (!this.deathAtRespawn) this.placeAtRespawn();
    this.player.respawn(this.respawnPoint(), S, 1800);
    this.mode = 'playing';
    bus.emit('respawn', undefined);
    this.inputCtl.resetEdges();
  }

  private clearCoconuts(): void {
    this.coconuts.forEach((c) => c.active && c.destroy());
    this.coconuts = [];
    this.coconutTriggered.clear();
  }

  stats() {
    const total = this.tickets.filter((t) => !t.bonus).length + this.tickets.filter((t) => t.bonus).length;
    return {
      score: this.state.score,
      tickets: this.state.tickets,
      totalTickets: total,
      enemies: this.state.enemiesDefeated,
      timeMs: this.state.elapsedMs,
      lives: this.state.lives,
      best: persistence.loadSave().bestScore,
    };
  }

  // ------------------------------------------------------------------------------ tunnel / bonus
  private nearTunnel(): boolean {
    const x = this.inBonus ? this.level.bonus.exitX : this.level.tunnel.x;
    return this.player.grounded && Math.abs(this.player.x - x) < 26;
  }

  private useTunnel(): void {
    if (this.mode !== 'playing') return;
    this.mode = 'transition';
    resetTouchState();
    bus.emit('sfx', 'tunnel');
    const cam = this.cameras.main;
    cam.fadeOut(220, 0, 0, 0);
    cam.once('camerafadeoutcomplete', () => {
      if (!this.inBonus) this.enterBonus();
      else this.exitBonus(false);
      cam.fadeIn(220, 0, 0, 0);
      this.mode = 'playing';
      this.inputCtl.resetEdges();
    });
  }

  private enterBonus(): void {
    const b = this.level.bonus;
    this.inBonus = true;
    this.player.arcade.reset(b.spawnX, S);
    this.player.setPosition(b.spawnX, S);
    this.camMin = b.originX;
    this.camMax = b.originX + b.width;
    this.camCx = b.originX + b.width / 2;
    this.applyCamera();
    this.tunnelSprite.setFrame('tunnel_closed');
  }

  private exitBonus(silent: boolean): void {
    this.inBonus = false;
    const x = this.level.tunnel.x + 44;
    this.player.arcade.reset(x, S);
    this.player.setPosition(x, S);
    this.camMin = 0;
    this.camMax = this.level.width;
    this.camCx = Phaser.Math.Clamp(x + 40, this.camMin + LOGICAL_W / 2, this.camMax - LOGICAL_W / 2);
    if (!silent) this.applyCamera();
  }

  // --------------------------------------------------------------------------------- pickups
  private collectPickup(p: Pickup): void {
    p.taken = true;
    const { x, y } = p;
    p.destroy();
    spark(this, x, y, true);
    const mass = this.powers.isActive('mass') ? 0 : undefined;
    switch (p.kind) {
      case 'reel':
        this.state.addScore(SCORE.filmReel);
        if (mass !== 0) this.state.addMass(MASS.reel);
        popup(this, x, y - 16, `+${SCORE.filmReel}`, COLORS.gold);
        bus.emit('sfx', 'reward');
        bus.emit('special', undefined);
        this.player.reactReward();
        burst(this, x, y);
        break;
      case 'heart':
        if (!this.state.heal()) {
          this.state.addScore(SCORE.ticket);
          popup(this, x, y - 16, `+${SCORE.ticket}`, COLORS.cream);
        } else popup(this, x, y - 16, 'HEART!', COLORS.red);
        bus.emit('sfx', 'powerup');
        break;
      case 'chai':
        this.powers.activate('chai');
        popup(this, x, y - 16, 'CHAI SPEED!', COLORS.cyan);
        bus.emit('sfx', 'powerup');
        break;
      case 'life':
        this.state.addLife();
        popup(this, x, y - 16, '1UP!', COLORS.green);
        bus.emit('sfx', 'oneUp');
        this.player.reactReward();
        break;
      case 'mass':
        this.startMass();
        break;
      case 'gift':
        this.openGift(x, y);
        break;
    }
  }

  private openGift(x: number, y: number): void {
    const pool = this.level.giftPool;
    const pick = pool[Math.floor(this.rng() * pool.length)];
    this.giftCount += 1;
    bus.emit('sfx', 'special');
    this.player.reactReward();
    ring(this, x, y);
    switch (pick) {
      case 'reel':
        this.state.addScore(SCORE.filmReel);
        popup(this, x, y - 18, `GIFT: REEL +${SCORE.filmReel}`, COLORS.gold);
        break;
      case 'chai':
        this.powers.activate('chai');
        popup(this, x, y - 18, 'GIFT: CHAI!', COLORS.cyan);
        break;
      case 'heart':
        if (!this.state.heal()) this.state.addScore(SCORE.ticket);
        popup(this, x, y - 18, 'GIFT: HEART!', COLORS.red);
        break;
      case 'tickets':
        for (let i = 0; i < 5; i++) this.collectTicketById(`gift${this.giftCount}_t${i}`);
        popup(this, x, y - 18, 'GIFT: 5 TICKETS!', COLORS.gold);
        break;
    }
  }

  // ----------------------------------------------------------------------------------------- goal
  private completeLevel(): void {
    if (this.mode !== 'playing') return;
    this.mode = 'complete';
    this.endSong();
    this.powers.clear();
    const pl = this.player;
    pl.lockedInput = true;
    bus.emit('complete', undefined);
    this.cinema.setFrame('cinema_open');
    confetti(this, this.level.goal.x, S - 80, 26);
    pl.celebrate();
    const stats = this.stats();
    const rec = persistence.recordCompletion(this.level.id, stats.score, stats.timeMs, stats.tickets);
    this.time.delayedCall(2600, () => this.game.events.emit('mp:complete', { ...this.stats(), ...rec }));
  }

  // --------------------------------------------------------------------------------------- alt song
  private endSong(): void {
    this.songActive = false;
    this.player.songMode = false;
  }

  // =================================================================================================
  update(time: number, delta: number): void {
    const dt = Math.min(delta, 50) / 1000;
    this.tickFrame++;
    const pl = this.player;

    // moving platforms ping-pong
    for (const m of this.movers) {
      const b = m.zone.body as Phaser.Physics.Arcade.Body;
      if (m.zone.x >= m.x2) { m.dir = -1; b.setVelocityX(-m.speed); }
      else if (m.zone.x <= m.x1) { m.dir = 1; b.setVelocityX(m.speed); }
      m.sprite.x = m.zone.x;
    }
    const input = this.inputCtl.read();

    if (this.mode === 'playing' || this.mode === 'defeat' || this.mode === 'complete') {
      if (this.mode === 'playing') {
        this.state.tick(delta);
        this.powers.update(delta);
      }
      pl.step(dt, input);
    }

    if (this.mode === 'defeat') this.updateDefeatSkip();

    if (this.mode === 'playing') {
      this.updateInteractions(input.downPressed, time);
      this.updateEnemies(dt);
      this.updateTriggers();
      // pit
      if (pl.y > 300) this.loseLife('pit');
      bus.emit('running', {
        dtMs: delta,
        running: pl.grounded && Math.abs(pl.arcade.velocity.x) > 40,
        allowed: !pl.busy,
      });
    }

    this.updateVisuals(time);
    this.updateCamera(dt);
    touchState.interactVisible = this.mode === 'playing' && this.nearTunnel();
    touchState.interactLabel = this.inBonus ? 'EXIT' : 'ENTER';
    (this.game as unknown as { touch?: { syncInteract(): void } }).touch?.syncInteract();
  }

  private updateInteractions(downPressed: boolean, time: number): void {
    const pl = this.player;
    const pb = pl.arcade;
    // tickets
    const px0 = pb.left - 4;
    const px1 = pb.right + 4;
    const py0 = pb.top - 2;
    const py1 = pb.bottom + 2;
    for (const t of this.tickets) {
      if (t.taken) continue;
      if (t.x < px0 - 14 || t.x > px1 + 14) continue;
      if (t.x + TICKET_HIT.w / 2 > px0 && t.x - TICKET_HIT.w / 2 < px1 && t.y + TICKET_HIT.h / 2 > py0 && t.y - TICKET_HIT.h / 2 < py1) {
        if (this.inBonus !== t.bonus) continue;
        t.taken = true;
        if (this.collectTicketById(t.id)) {
          spark(this, t.x, t.y);
          t.sprite.destroy();
        }
      }
    }
    // pickups
    for (const p of this.pickups) {
      if (p.taken || !p.collectible || !p.active) continue;
      p.bob(time);
      if (Math.abs(p.x - pl.x) < 16 && p.y > py0 - 12 && p.y < py1 + 12) this.collectPickup(p);
    }
    this.pickups = this.pickups.filter((p) => p.active);

    // tunnel
    if (this.nearTunnel()) {
      // "|" is the pixel font's down-arrow glyph.  Touch players (gesture scheme) are told to swipe; keyboard players
      // (and Classic Touch Controls, which have their own ENTER button) keep the original wording.
      const swipe = touchState.lastInput === 'touch' && touchState.scheme === 'gesture';
      this.prompt.setVisible(true).setText(swipe ? '| SWIPE DOWN' : this.inBonus ? '| EXIT' : '| ENTER');
      const x = this.inBonus ? this.level.bonus.exitX : this.level.tunnel.x;
      this.prompt.setPosition(x, S - 70);
      if (!this.inBonus) this.tunnelSprite.setFrame('tunnel_open');
      if (downPressed) this.useTunnel();
    } else {
      this.prompt.setVisible(false);
      if (!this.inBonus) this.tunnelSprite.setFrame('tunnel_closed');
    }
  }

  private updateEnemies(dt: number): void {
    const camL = this.camCx - LOGICAL_W / 2;
    const near = (x: number) => x > camL - 200 && x < camL + LOGICAL_W + 200;
    for (const c of this.chickens) {
      if (!c.active || c.defeated) continue;
      if (near(c.x)) c.patrol();
      else c.arcade.setVelocityX(0);
    }
    this.coconuts = this.coconuts.filter((c) => c.active);
    for (const c of this.coconuts) {
      if (c.smashed) continue;
      c.roll(dt);
      if (c.y > 330 || c.x < camL - 120) c.destroy();
      else if (Math.abs(c.x - this.player.x) < 20 && Math.abs(c.y - (this.player.y - 14)) < 22 && this.mode === 'playing') {
        if (this.powers.isActive('mass')) {
          c.smash();
          burst(this, c.x, c.y);
          bus.emit('sfx', 'coconut');
        } else this.takeDamage(c.x);
      }
    }
  }

  private updateTriggers(): void {
    const px = this.player.x;
    const lv = this.level;
    if (!this.inBonus) {
      for (const n of lv.coconuts) {
        if (!this.coconutTriggered.has(n.id) && px >= n.triggerX && px < n.spawnX) {
          this.coconutTriggered.add(n.id);
          const c = new Coconut(this, n, S);
          this.physics.add.collider(c, this.solids);
          this.coconuts.push(c);
        }
      }
      if (!this.checkpointReached && px >= lv.checkpoint.x) {
        this.checkpointReached = true;
        this.checkpointBoard.clearTint();
        this.checkpointText.setTint(COLORS.gold).setText('INTERVAL!');
        popup(this, lv.checkpoint.x, S - 84, 'CHECKPOINT', COLORS.green);
        ring(this, lv.checkpoint.x, S - 30);
        bus.emit('sfx', 'checkpoint');
      }
      if (px >= lv.goal.x - 30) this.completeLevel();
    }
  }

  private updateVisuals(time: number): void {
    const frame = Math.floor(time / 110) % 6;
    const camL = this.camCx - LOGICAL_W / 2;
    for (const t of this.tickets) {
      if (t.taken) continue;
      if (t.x < camL - 20 || t.x > camL + LOGICAL_W + 20) continue;
      t.sprite.setFrame(`ticket_${(frame + Math.floor(t.x / 24)) % 6}`);
    }
    if (this.massAura.visible) {
      const left = this.powers.remainingMs('mass');
      this.massAura.setPosition(this.player.x, this.player.y - 20);
      this.massAura.setAlpha(left < 2000 ? (Math.floor(time / 90) % 2 ? 0.2 : 0.8) : 0.7);
      this.massAura.setScale(SPRITE_SCALE * (1.2 + Math.sin(time / 120) * 0.08));
      if (left < 2000) this.player.setAlpha(Math.floor(time / 90) % 2 ? 0.6 : 1);
      else if (this.player.invulnerableMs <= 0) this.player.setAlpha(1);
    }
  }

  // ---------------------------------------------------------------------------------------- camera
  private updateCamera(dt: number): void {
    const p = this.player;
    const vx = p.arcade.velocity.x;
    const target = Math.abs(vx) > 18 ? Math.sign(vx) * 38 : p.facing * 14;
    this.lookAhead += (target - this.lookAhead) * Math.min(1, dt * 2.6);
    const desired = p.x + this.lookAhead;
    const dz = 22;
    let cx = this.camCx;
    if (this.inBonus) cx = (this.camMin + this.camMax) / 2;
    else {
      const smooth = Math.min(1, dt * 9);
      if (desired > cx + dz) cx += (desired - dz - cx) * smooth;
      else if (desired < cx - dz) cx += (desired + dz - cx) * smooth;
    }
    this.camCx = Phaser.Math.Clamp(cx, this.camMin + LOGICAL_W / 2, this.camMax - LOGICAL_W / 2);
    this.applyCamera();
  }

  private applyCamera(): void {
    const cam = this.cameras.main;
    const left = Math.round((this.camCx - LOGICAL_W / 2) * 2) / 2;
    let sy = 0;
    if (this.shake > 0) {
      sy = (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - 0.6);
    }
    cam.setScroll(left - CAM_ORIGIN_X, Math.round(sy * 2) / 2 - CAM_ORIGIN_Y);
    this.bg.tilePositionX = left * 0.25 * 2;
  }

  // ------------------------------------------------------------------------------- public controls
  /** Called by UIScene. */
  restartRun(): void {
    resetTouchState();
    this.defeatAction = null;
    this.respawnTimer?.remove();
    this.scene.restart();
  }

  /** Alternate soundtrack clip started / ended (driven by the audio events). */
  setSongMode(on: boolean): void {
    this.songActive = on;
    this.player.songMode = on;
  }
}
void dust;
