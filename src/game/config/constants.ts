/** Logical world is 480x270; art is authored at TEXEL texels per logical pixel and shown 1:1 on the canvas. */
export const LOGICAL_W = 480;
export const LOGICAL_H = 270;
export const TEXEL = 2;
export const RENDER_W = LOGICAL_W * TEXEL;
export const RENDER_H = LOGICAL_H * TEXEL;
/** Sprites are authored in texels; this converts them to logical (world) units. */
export const SPRITE_SCALE = 1 / TEXEL;
/** A scroll-factor-0 object placed at CAM_ORIGIN appears at the top-left of the (zoomed) viewport. */
export const CAM_ORIGIN_X = (RENDER_W - LOGICAL_W) / 2;
export const CAM_ORIGIN_Y = (RENDER_H - LOGICAL_H) / 2;

export const TILE = 32;
export const GROUND_Y = 206;
/** Collision top of the ground sits a few px below the image top so feet sink into the grass blades. */
export const GROUND_SURFACE_OFFSET = 3;

export const PLAYER_BODY = { w: 16, h: 40 };
/** One-way platform colliders (top = the visible surface).  Thicker than the per-step fall distance (maxFallSpeed / 60 + gravity step < 8 px) so nothing can tunnel through. */
export const ONE_WAY_THICKNESS = 14;
/** Surprise / clay blocks are 28x28 logical px; tickets are collected inside a 20x16 box (shared with the level simulator). */
export const BLOCK_SIZE = 28;
export const TICKET_HIT = { w: 20, h: 16 };

/** Tunable movement values (logical px / second). Tuned by playtest, see docs in LEVEL-1-DESIGN.md. */
export const PHYSICS = {
  maxRunSpeed: 140,
  groundAccel: 1050,
  groundDecel: 1300,
  /** Turning around on the ground is snappier than plain deceleration. */
  groundTurn: 1900,
  airAccel: 800,
  airDecel: 260,
  gravity: 1000,
  jumpVelocity: -340,
  /** Second (mid-air) jump: a little weaker than the first so the double jump adds ~45 px instead of doubling the reach. */
  doubleJumpVelocity: -265,
  /** Jumps allowed between landings (ground jump + one mid-air jump). */
  maxJumps: 2,
  /** Releasing jump while rising faster than this clamps vertical speed to it (variable jump height). */
  jumpCutVelocity: -110,
  fallGravityMultiplier: 1.35,
  releaseGravityMultiplier: 2.1,
  maxFallSpeed: 450,
  coyoteMs: 100,
  jumpBufferMs: 120,
  stompBounce: -240,
  drumBounce: -470,
  hurtKnockbackX: 120,
  hurtKnockbackY: -170,
  invulnerableMs: 1000,
  chaiSpeedMultiplier: 1.2,
} as const;

export const POWER = {
  chaiMs: 6000,
  massMs: 8000,
} as const;

export const SCORE = {
  ticket: 100,
  chickenStomp: 200,
  filmReel: 500,
  clayBreak: 50,
} as const;

export const MASS = {
  max: 100,
  ticket: 2,
  chicken: 10,
  reel: 20,
} as const;

export const HEALTH = { max: 3, startLives: 3 } as const;

export const DEPTH = {
  bg: 0,
  pit: 2,
  decor: 8,
  terrain: 10,
  platforms: 20,
  blocks: 30,
  collectibles: 40,
  enemies: 50,
  player: 60,
  fx: 70,
  prompt: 80,
} as const;

export const WORLD_ID = '1-1';
export const BACK_URL: string = (import.meta.env?.VITE_BACK_URL as string | undefined) ?? '';
