import Phaser from 'phaser';
import { touchState } from './TouchState';
import type { MoveInput } from '../physics/MovementModel';

export type OverrideInput = Partial<{ left: boolean; right: boolean; jump: boolean; down: boolean }>;

/** Merges keyboard, touch gestures and classic touch buttons into one MoveInput + edge-triggered actions. */
export class InputController {
  private keys: Record<string, Phaser.Input.Keyboard.Key>;
  private prevJump = false;
  private prevDown = false;
  private prevInteract = false;
  private prevJumpSeq = 0;
  private prevDownSeq = 0;
  /** synthetic input for tests / cutscenes */
  override: OverrideInput | (() => OverrideInput) | null = null;
  locked = false;

  constructor(scene: Phaser.Scene) {
    const kb = scene.input.keyboard!;
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = kb.addKeys({
      left: K.LEFT, a: K.A, right: K.RIGHT, d: K.D, up: K.UP, w: K.W, space: K.SPACE, down: K.DOWN, s: K.S,
    }) as Record<string, Phaser.Input.Keyboard.Key>;
    kb.addCapture([K.LEFT, K.RIGHT, K.UP, K.DOWN, K.SPACE]);
    this.resetEdges();
  }

  read(): MoveInput & { downPressed: boolean } {
    const k = this.keys;
    touchState.poll?.();
    const g = touchState.gesture;
    const o = typeof this.override === 'function' ? this.override() : this.override;
    const kbLeft = k.left.isDown || k.a.isDown;
    const kbRight = k.right.isDown || k.d.isDown;
    const kbJump = k.space.isDown || k.up.isDown || k.w.isDown;
    const kbDown = k.down.isDown || k.s.isDown;
    if (kbLeft || kbRight || kbJump || kbDown) touchState.lastInput = 'keyboard';
    const left = !!(o?.left ?? (kbLeft || touchState.left || g.left));
    const right = !!(o?.right ?? (kbRight || touchState.right || g.right));
    const jumpHeld = !!(o?.jump ?? (kbJump || touchState.jump || g.jump));
    const down = !!(o?.down ?? kbDown);
    const interact = touchState.interact;
    // Every discrete gesture jump is an edge, even if the previous tap's hold window has not ended yet.
    const gestureJump = g.jumpSeq !== this.prevJumpSeq;
    const gestureDown = g.downSeq !== this.prevDownSeq;
    const jumpPressed = (jumpHeld && !this.prevJump) || gestureJump;
    const downPressed = (down && !this.prevDown) || (interact && !this.prevInteract) || gestureDown;
    this.prevJump = jumpHeld;
    this.prevDown = down;
    this.prevInteract = interact;
    this.prevJumpSeq = g.jumpSeq;
    this.prevDownSeq = g.downSeq;
    if (this.locked) return { left: false, right: false, jumpHeld: false, jumpPressed: false, downPressed: false };
    // opposite directions cancel out
    return { left: left && !right, right: right && !left, jumpHeld, jumpPressed, downPressed };
  }

  /** True when any "confirm" style key/touch is pressed this frame (skip defeat wait, etc.). */
  anyActionJustPressed(): boolean {
    return Phaser.Input.Keyboard.JustDown(this.keys.space) || Phaser.Input.Keyboard.JustDown(this.keys.up) || Phaser.Input.Keyboard.JustDown(this.keys.w);
  }

  /** Swallow whatever is currently held / pending so it is not mistaken for a fresh press (respawn, tunnel...). */
  resetEdges(): void {
    this.prevJump = this.prevDown = this.prevInteract = true;
    this.prevJumpSeq = touchState.gesture.jumpSeq;
    this.prevDownSeq = touchState.gesture.downSeq;
  }
}
