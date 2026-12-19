import Phaser from 'phaser';

/**
 * Original 5x7 bitmap font, rasterised at boot into a canvas texture (1 font pixel = 1 logical px = 2 texels)
 * with a built-in 1-px black outline, then registered as a Phaser BitmapFont.  Glyphs are drawn white so
 * BitmapText.setTint() can colour them while the outline stays black.
 */
const G: Record<string, string> = {
  A: '01110,10001,10001,11111,10001,10001,10001', B: '11110,10001,10001,11110,10001,10001,11110',
  C: '01110,10001,10000,10000,10000,10001,01110', D: '11110,10001,10001,10001,10001,10001,11110',
  E: '11111,10000,10000,11110,10000,10000,11111', F: '11111,10000,10000,11110,10000,10000,10000',
  G: '01110,10001,10000,10111,10001,10001,01111', H: '10001,10001,10001,11111,10001,10001,10001',
  I: '01110,00100,00100,00100,00100,00100,01110', J: '00111,00010,00010,00010,00010,10010,01100',
  K: '10001,10010,10100,11000,10100,10010,10001', L: '10000,10000,10000,10000,10000,10000,11111',
  M: '10001,11011,10101,10101,10001,10001,10001', N: '10001,10001,11001,10101,10011,10001,10001',
  O: '01110,10001,10001,10001,10001,10001,01110', P: '11110,10001,10001,11110,10000,10000,10000',
  Q: '01110,10001,10001,10001,10101,10010,01101', R: '11110,10001,10001,11110,10100,10010,10001',
  S: '01111,10000,10000,01110,00001,00001,11110', T: '11111,00100,00100,00100,00100,00100,00100',
  U: '10001,10001,10001,10001,10001,10001,01110', V: '10001,10001,10001,10001,10001,01010,00100',
  W: '10001,10001,10001,10101,10101,10101,01010', X: '10001,10001,01010,00100,01010,10001,10001',
  Y: '10001,10001,01010,00100,00100,00100,00100', Z: '11111,00001,00010,00100,01000,10000,11111',
  '0': '01110,10001,10011,10101,11001,10001,01110', '1': '00100,01100,00100,00100,00100,00100,01110',
  '2': '01110,10001,00001,00010,00100,01000,11111', '3': '11110,00001,00001,01110,00001,00001,11110',
  '4': '00010,00110,01010,10010,11111,00010,00010', '5': '11111,10000,11110,00001,00001,10001,01110',
  '6': '00110,01000,10000,11110,10001,10001,01110', '7': '11111,00001,00010,00100,01000,01000,01000',
  '8': '01110,10001,10001,01110,10001,10001,01110', '9': '01110,10001,10001,01111,00001,00010,01100',
  '.': '00000,00000,00000,00000,00000,01100,01100', ',': '00000,00000,00000,00000,01100,00100,01000',
  ':': '00000,01100,01100,00000,01100,01100,00000', '!': '00100,00100,00100,00100,00100,00000,00100',
  '?': '01110,10001,00001,00010,00100,00000,00100', '-': '00000,00000,00000,11111,00000,00000,00000',
  '+': '00000,00100,00100,11111,00100,00100,00000', '/': '00001,00001,00010,00100,01000,10000,10000',
  '%': '11000,11001,00010,00100,01000,10011,00011', "'": '00100,00100,01000,00000,00000,00000,00000',
  '(': '00010,00100,01000,01000,01000,00100,00010', ')': '01000,00100,00010,00010,00010,00100,01000',
  '<': '00010,00100,01000,10000,01000,00100,00010', '>': '01000,00100,00010,00001,00010,00100,01000',
  '=': '00000,00000,11111,00000,11111,00000,00000', '*': '00000,10101,01110,11111,01110,10101,00000',
  _: '00000,00000,00000,00000,00000,00000,11111', '&': '01100,10010,10100,01000,10101,10010,01101',
  '#': '01010,01010,11111,01010,11111,01010,01010',
  // arrows (placeholders for keys that cannot be typed in text): ^ up, | down, { left, } right
  '^': '00100,01110,10101,00100,00100,00100,00100', '|': '00100,00100,00100,00100,10101,01110,00100',
  '{': '00100,01000,11111,01000,00100,00000,00000', '}': '00100,00010,11111,00010,00100,00000,00000',
  ' ': '00000,00000,00000,00000,00000,00000,00000',
};

const PX = 2; // texels per font pixel
const CELL_W = 7 * PX; // 5 glyph + 2 outline
const CELL_H = 9 * PX;
export const FONT_KEY = 'pixfont';
export const FONT_ADVANCE = 6; // logical px
export const FONT_LINE = 10;

export function registerPixelFont(scene: Phaser.Scene): void {
  if (scene.textures.exists(FONT_KEY)) return;
  const chars = Object.keys(G);
  const cols = 16;
  const rows = Math.ceil(chars.length / cols);
  const canvas = document.createElement('canvas');
  canvas.width = cols * CELL_W;
  canvas.height = rows * CELL_H;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const data: Record<number, unknown> = {};
  chars.forEach((ch, i) => {
    const cx = (i % cols) * CELL_W;
    const cy = Math.floor(i / cols) * CELL_H;
    const rowsBits = G[ch].split(',');
    // outline pass
    ctx.fillStyle = '#000';
    rowsBits.forEach((r, y) =>
      [...r].forEach((b, x) => {
        if (b === '1') ctx.fillRect(cx + x * PX, cy + y * PX, 3 * PX, 3 * PX); // 3x3 block around the pixel (offset by +1 cell => outline)
      }),
    );
    ctx.fillStyle = '#fff';
    rowsBits.forEach((r, y) =>
      [...r].forEach((b, x) => {
        if (b === '1') ctx.fillRect(cx + (x + 1) * PX, cy + (y + 1) * PX, PX, PX);
      }),
    );
    const code = ch.charCodeAt(0);
    data[code] = {
      x: cx, y: cy, width: CELL_W, height: CELL_H, centerX: CELL_W / 2, centerY: CELL_H / 2,
      xOffset: -PX, yOffset: -PX, xAdvance: FONT_ADVANCE * PX, data: {}, kerning: {},
      // UVs are what the WebGL bitmap-text batcher actually reads
      u0: cx / canvas.width, v0: cy / canvas.height, u1: (cx + CELL_W) / canvas.width, v1: (cy + CELL_H) / canvas.height,
    };
  });
  scene.textures.addCanvas(FONT_KEY, canvas);
  scene.textures.get(FONT_KEY).setFilter(Phaser.Textures.FilterMode.NEAREST);
  scene.cache.bitmapFont.add(FONT_KEY, {
    data: { font: FONT_KEY, size: 8 * PX, lineHeight: FONT_LINE * PX, chars, retroFont: false } as unknown as never,
    texture: FONT_KEY,
    frame: null as unknown as never,
  });
  // The cache entry needs the char map under data.chars
  const entry = scene.cache.bitmapFont.get(FONT_KEY) as { data: { chars: unknown } };
  entry.data.chars = data;
}

export interface TextOpts {
  color?: number;
  align?: 'left' | 'center' | 'right';
  depth?: number;
  scale?: number;
  scrollFactor?: number;
}

export const COLORS = {
  white: 0xffffff,
  gold: 0xffd23f,
  red: 0xff5a4d,
  cream: 0xfff1c9,
  green: 0x9bff6a,
  cyan: 0x7fe9ff,
  grey: 0xb8b8c8,
};

/** Creates BitmapText in logical coordinates (the font texture is 2x, so scale 0.5). */
export function pxText(scene: Phaser.Scene, x: number, y: number, text: string, o: TextOpts = {}): Phaser.GameObjects.BitmapText {
  const t = scene.add.bitmapText(x, y, FONT_KEY, text.toUpperCase(), 8 * PX);
  t.setScale((o.scale ?? 1) / PX);
  t.setOrigin(o.align === 'center' ? 0.5 : o.align === 'right' ? 1 : 0, 0);
  t.setTint(o.color ?? COLORS.white);
  if (o.depth !== undefined) t.setDepth(o.depth);
  if (o.scrollFactor !== undefined) t.setScrollFactor(o.scrollFactor);
  return t;
}

export function textWidth(text: string, scale = 1): number {
  return text.length * FONT_ADVANCE * scale;
}
