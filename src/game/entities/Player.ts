import Phaser from 'phaser';
import { DEPTH, PHYSICS, SPRITE_SCALE } from '../config/constants';
import { dust } from './fx';
import { bus } from '../services';
import { MovementModel, type MoveInput } from '../physics/MovementModel';

export type PlayerState =
  | 'IDLE' | 'RUNNING' | 'SONG_RUNNING' | 'JUMP_START' | 'JUMP_ASCEND' | 'JUMP_APEX' | 'FALLING'
  | 'LANDING' | 'REWARD_REACTION' | 'HURT' | 'DEFEAT_01' | 'DEFEAT_02' | 'CELEBRATION';

/** Texel geometry of the prepared player cells (see scripts/prep_player.py). */
export const PLAYER_CELL = { w: 72, h: 112, baseline: 106 };
const BODY = { w: 32, h: 80, ox: 20, oy: 26 };

/**
 * The hero.  Movement maths lives in MovementModel (pure, unit tested); this class only applies it to the
 * Arcade body and chooses the animation state.  The collision body is a fixed 16x40 logical box that never
 * changes with the animation frame (stable collision).
 */
export class Player extends Phaser.Physics.Arcade.Sprite {
  readonly model = new MovementModel();
  pstate: PlayerState = 'IDLE';
  facing: 1 | -1 = 1;
  /** while true the song-running animation replaces the normal run (alternate soundtrack clip). */
  songMode = false;
  invulnerableMs = 0;
  /** timed power flags set by the scene */
  massMode = false;
  grounded = false;
  private stateMs = 0;
  private lastGrounded = false;
  private landingMs = 0;
  private jumpStartMs = 0;
  private rewardMs = 0;
  lockedInput = false;
  /** the platform currently carrying the player this frame */
  rider: Phaser.Physics.Arcade.Body | null = null;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, 'player', 'idle_0');
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setOrigin(0.5, PLAYER_CELL.baseline / PLAYER_CELL.h);
    this.setScale(SPRITE_SCALE);
    this.setDepth(DEPTH.player);
    const body = this.body as Phaser.Physics.Arcade.Body;
    body.setSize(BODY.w, BODY.h, false);
    body.setOffset(BODY.ox, BODY.oy);
    body.setMaxVelocity(400, 700);
    body.setCollideWorldBounds(false);
    this.play('p_idle');
  }

  get arcade(): Phaser.Physics.Arcade.Body {
    return this.body as Phaser.Physics.Arcade.Body;
  }

  /** Body bottom (feet) in world coordinates. */
  get feetY(): number {
    return this.arcade.bottom;
  }

  get isDead(): boolean {
    return this.pstate === 'DEFEAT_01' || this.pstate === 'DEFEAT_02';
  }

  get busy(): boolean {
    return this.isDead || this.pstate === 'HURT' || this.pstate === 'CELEBRATION';
  }

  enter(s: PlayerState): void {
    if (this.pstate === s) return;
    this.pstate = s;
    this.stateMs = 0;
  }

  /** @param dt seconds */
  step(dt: number, input: MoveInput): void {
    const body = this.arcade;
    this.stateMs += dt * 1000;
    if (this.invulnerableMs > 0) {
      this.invulnerableMs = Math.max(0, this.invulnerableMs - dt * 1000);
      this.setAlpha(this.massMode ? 1 : Math.floor(this.invulnerableMs / 70) % 2 === 0 ? 0.35 : 1);
      if (this.invulnerableMs === 0) this.setAlpha(1);
    }
    this.grounded = body.blocked.down || body.touching.down;

    if (this.pstate === 'CELEBRATION') {
      body.setVelocityX(0);
      return;
    }
    if (this.isDead) {
      // keep sliding to a stop; gravity continues so a pit death keeps falling
      body.setVelocityX(body.velocity.x * 0.9);
      return;
    }
    if (this.pstate === 'HURT') {
      if (this.stateMs > 320) this.enter('FALLING');
      else return;
    }

    const eff: MoveInput = this.lockedInput
      ? { left: false, right: false, jumpHeld: false, jumpPressed: false }
      : input;
    const out = this.model.update(dt, eff, this.grounded, body.velocity.x, body.velocity.y);
    body.setVelocityX(out.vx);
    body.setVelocityY(Math.min(out.vy, PHYSICS.maxFallSpeed));
    body.setGravityY((out.gravityScale - 1) * PHYSICS.gravity);

    if (eff.left && !eff.right) this.facing = -1;
    else if (eff.right && !eff.left) this.facing = 1;
    this.setFlipX(this.facing === -1);

    if (out.jumped || out.doubleJumped) {
      this.jumpStartMs = 70;
      this.landingMs = 0;
    }
    if (out.doubleJumped) {
      // same jump frames as the first jump, plus a small dust puff under the feet and the jump blip
      dust(this.scene, this.x, body.bottom, 3);
      bus.emit('sfx', 'jump');
    }
    if (out.landed && !this.lastGrounded) this.landingMs = 90;
    this.lastGrounded = this.grounded;
    this.jumpStartMs = Math.max(0, this.jumpStartMs - dt * 1000);
    this.landingMs = Math.max(0, this.landingMs - dt * 1000);
    this.rewardMs = Math.max(0, this.rewardMs - dt * 1000);

    this.chooseState(out.vx, body.velocity.y);
  }

  private chooseState(vx: number, vy: number): void {
    let next: PlayerState;
    if (!this.grounded) {
      if (this.jumpStartMs > 0) next = 'JUMP_START';
      else if (vy < -70) next = 'JUMP_ASCEND';
      else if (vy <= 70) next = 'JUMP_APEX';
      else next = 'FALLING';
    } else if (this.landingMs > 0) next = 'LANDING';
    else if (this.rewardMs > 0 && Math.abs(vx) < 10) next = 'REWARD_REACTION';
    else if (Math.abs(vx) > 14) next = this.songMode ? 'SONG_RUNNING' : 'RUNNING';
    else next = 'IDLE';
    this.enter(next);
    this.applyAnimation(vx);
  }

  private applyAnimation(vx: number): void {
    const jump = (n: number) => this.setFrame(`jump_${n}`);
    switch (this.pstate) {
      case 'IDLE': this.playIf('p_idle'); break;
      case 'RUNNING':
      case 'SONG_RUNNING': {
        const key = this.pstate === 'RUNNING' ? 'p_run' : 'p_song';
        this.playIf(key);
        this.anims.timeScale = Phaser.Math.Clamp(Math.abs(vx) / PHYSICS.maxRunSpeed, 0.6, 1.5);
        break;
      }
      case 'JUMP_START': this.stopAnim(); jump(0); break;
      case 'JUMP_ASCEND': this.stopAnim(); jump(1); break;
      case 'JUMP_APEX': this.stopAnim(); jump(2); break;
      case 'FALLING': this.stopAnim(); jump(3); break;
      case 'LANDING': this.stopAnim(); jump(5); break;
      case 'REWARD_REACTION': this.playIf('p_reward'); break;
      default: break;
    }
    if (this.pstate !== 'RUNNING' && this.pstate !== 'SONG_RUNNING') this.anims.timeScale = 1;
  }

  private playIf(key: string): void {
    if (this.anims.currentAnim?.key !== key || !this.anims.isPlaying) this.play(key, true);
  }

  private stopAnim(): void {
    if (this.anims.isPlaying) this.anims.stop();
  }

  reactReward(): void {
    this.rewardMs = 650;
  }

  hurt(fromX: number): void {
    this.enter('HURT');
    this.anims.stop();
    this.setFrame('defeat1_0');
    this.arcade.setVelocity(this.x < fromX ? -PHYSICS.hurtKnockbackX : PHYSICS.hurtKnockbackX, PHYSICS.hurtKnockbackY);
    this.arcade.setGravityY(0);
    this.invulnerableMs = PHYSICS.invulnerableMs;
  }

  defeat(variant: 1 | 2): void {
    this.enter(variant === 1 ? 'DEFEAT_01' : 'DEFEAT_02');
    this.setAlpha(1);
    this.invulnerableMs = 0;
    this.arcade.setVelocityX(0);
    this.arcade.setGravityY(0);
    this.play(variant === 1 ? 'p_defeat1' : 'p_defeat2', true);
  }

  celebrate(): void {
    this.enter('CELEBRATION');
    this.setAlpha(1);
    this.arcade.setVelocityX(0);
    this.play('p_dance', true);
  }

  /** Respawn at a safe point with temporary invulnerability. */
  respawn(x: number, y: number, invulnMs = 1800): void {
    this.setPosition(x, y);
    this.arcade.reset(x, y);
    this.arcade.setVelocity(0, 0);
    this.arcade.setGravityY(0);
    this.model.reset();
    this.lastGrounded = false;
    this.landingMs = this.jumpStartMs = this.rewardMs = 0;
    this.enter('IDLE');
    this.play('p_idle', true);
    this.invulnerableMs = invulnMs;
    this.lockedInput = false;
  }
}
