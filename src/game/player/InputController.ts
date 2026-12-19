import Phaser from 'phaser';
import { touchState } from './TouchState';
import type { MoveInput } from '../physics/MovementModel';

export type OverrideInput = Partial<{ left: boolean; right: boolean; jump: boolean; down: boolean }>;

/** Merges keyboard and touch into one MoveInput + edge-triggered actions. */
export class InputController {
  private keys: Record<string, Phaser.Input.Keyboard.Key>;
  private prevJump = false;
  private prevDown = false;
  private prevInteract = false;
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
  }

  read(): MoveInput & { downPressed: boolean } {
    const k = this.keys;
    const o = typeof this.override === 'function' ? this.override() : this.override;
    const left = !!(o?.left ?? (k.left.isDown || k.a.isDown || touchState.left));
    const right = !!(o?.right ?? (k.right.isDown || k.d.isDown || touchState.right));
    const jumpHeld = !!(o?.jump ?? (k.space.isDown || k.up.isDown || k.w.isDown || touchState.jump));
    const down = !!(o?.down ?? (k.down.isDown || k.s.isDown));
    const interact = touchState.interact;
    const jumpPressed = jumpHeld && !this.prevJump;
    const downPressed = (down && !this.prevDown) || (interact && !this.prevInteract);
    this.prevJump = jumpHeld;
    this.prevDown = down;
    this.prevInteract = interact;
    if (this.locked) return { left: false, right: false, jumpHeld: false, jumpPressed: false, downPressed: false };
    // opposite directions cancel out
    return { left: left && !right, right: right && !left, jumpHeld, jumpPressed, downPressed };
  }

  /** True when any "confirm" style key/touch is pressed this frame (skip defeat wait, etc.). */
  anyActionJustPressed(): boolean {
    return Phaser.Input.Keyboard.JustDown(this.keys.space) || Phaser.Input.Keyboard.JustDown(this.keys.up) || Phaser.Input.Keyboard.JustDown(this.keys.w);
  }

  resetEdges(): void {
    this.prevJump = this.prevDown = this.prevInteract = true;
  }
}
