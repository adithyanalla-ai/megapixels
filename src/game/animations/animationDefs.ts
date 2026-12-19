import Phaser from 'phaser';

export interface AnimDef {
  key: string;
  atlas: string;
  frames: string[];
  fps: number;
  repeat: number; // -1 loop
}

const seq = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}_${i}`);

/** All animation definitions.  Frame names must exist in the processed atlases (unit-tested). */
export const ANIMATIONS: AnimDef[] = [
  { key: 'p_idle', atlas: 'player', frames: seq('idle', 4), fps: 3.5, repeat: -1 },
  { key: 'p_run', atlas: 'player', frames: seq('run', 6), fps: 11, repeat: -1 },
  { key: 'p_song', atlas: 'player', frames: seq('song', 6), fps: 11, repeat: -1 },
  { key: 'p_reward', atlas: 'player', frames: seq('reward', 6), fps: 9, repeat: 0 },
  { key: 'p_defeat1', atlas: 'player', frames: seq('defeat1', 8), fps: 9, repeat: 0 },
  { key: 'p_defeat2', atlas: 'player', frames: seq('defeat2', 8), fps: 9, repeat: 0 },
  { key: 'p_dance', atlas: 'player', frames: seq('dance', 8), fps: 11, repeat: -1 },
  { key: 'ticket_spin', atlas: 'objects', frames: seq('ticket', 6), fps: 9, repeat: -1 },
  { key: 'box_shine', atlas: 'objects', frames: ['box_0', 'box_1', 'box_2', 'box_1'], fps: 4, repeat: -1 },
  { key: 'chicken_walk', atlas: 'objects', frames: ['chicken_1', 'chicken_2', 'chicken_0', 'chicken_2'], fps: 7, repeat: -1 },
  { key: 'chicken_idle', atlas: 'objects', frames: ['chicken_0'], fps: 1, repeat: -1 },
  { key: 'chicken_defeat', atlas: 'objects', frames: ['chicken_4', 'chicken_5'], fps: 4, repeat: 0 },
  { key: 'drum_bounce', atlas: 'objects', frames: ['drum_1', 'drum_2', 'drum_3', 'drum_0'], fps: 18, repeat: 0 },
];

export function createAnimations(scene: Phaser.Scene): void {
  for (const a of ANIMATIONS) {
    if (scene.anims.exists(a.key)) continue;
    scene.anims.create({
      key: a.key,
      frames: a.frames.map((f) => ({ key: a.atlas, frame: f })),
      frameRate: a.fps,
      repeat: a.repeat,
    });
  }
}
