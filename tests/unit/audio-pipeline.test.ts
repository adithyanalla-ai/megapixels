import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM helper shared with the node scripts
import { EXPECTED, mp3Info } from '../../scripts/mp3.mjs';
import { sanitizePrefs } from '../../src/game/audio/AudioManager';
import { AUDIO_CONFIG } from '../../src/game/audio/audioConfig';

const dir = 'public/assets/audio';
const have = Object.keys(EXPECTED as Record<string, unknown>).every((f) => existsSync(join(dir, f)));

describe('audio config: final file mapping', () => {
  it('maps the four approved recordings to their production URLs', () => {
    expect(AUDIO_CONFIG.musicTracks).toEqual([{ id: 'running', src: 'assets/audio/running.mp3' }]);
    expect(AUDIO_CONFIG.voices.altRun.src).toBe('assets/audio/running-alt.mp3');
    expect(AUDIO_CONFIG.voices.out1.src).toBe('assets/audio/out-1.mp3');
    expect(AUDIO_CONFIG.voices.out2.src).toBe('assets/audio/out-2.mp3');
    expect(AUDIO_CONFIG.altRunIntervalSec).toEqual([25, 45]);
  });
});

describe('sanitizePrefs (saved preferences never silence the game by accident)', () => {
  it('repairs tiny / invalid volumes, keeps explicit mute', () => {
    expect(sanitizePrefs({ muted: false, master: 0.01, music: 0, sfx: 0 })).toEqual({ muted: false, master: 0.5, music: 0.5, sfx: 0.4 });
    expect(sanitizePrefs({ muted: true, master: 0.9, music: 0.7, sfx: 0.8 }).muted).toBe(true);
    const bad = sanitizePrefs({ muted: 'yes', master: NaN, music: 'x', sfx: 7 } as never);
    expect(bad).toEqual({ muted: false, master: 0.9, music: 0.7, sfx: 1 });
  });
  it('leaves sane defaults untouched (music ~70% of master 90%)', () => {
    expect(sanitizePrefs({ muted: false, master: 0.9, music: 0.7, sfx: 0.8 })).toEqual({ muted: false, master: 0.9, music: 0.7, sfx: 0.8 });
  });
});

describe('mp3 reader', () => {
  it('rejects non-MP3 data (e.g. an HTML routing fallback)', () => {
    expect(mp3Info(new TextEncoder().encode('<!doctype html><html></html>')).ok).toBe(false);
  });
});

describe.skipIf(!have)('installed recordings (present locally; git-ignored until distribution rights are confirmed)', () => {
  for (const [f, exp] of Object.entries(EXPECTED as Record<string, { sec: number }>)) {
    it(`${f} is a valid MP3 of the approved length (~${exp.sec} s)`, () => {
      const info = mp3Info(new Uint8Array(readFileSync(join(dir, f))));
      expect(info.ok).toBe(true);
      expect(Math.abs(info.durationSec - exp.sec)).toBeLessThan(0.15);
    });
  }
});

describe.skipIf(!have)('scripts/copy-audio.mjs selection safety', () => {
  const run = (src: string) => spawnSync('node', ['scripts/copy-audio.mjs', '--from', src], { encoding: 'utf8' });
  const tmpSrc = () => mkdtempSync(join(tmpdir(), 'mp-audio-'));

  it('refuses a recording of the wrong length (an older/longer take can never be selected)', () => {
    const d = tmpSrc();
    try {
      copyFileSync(join(dir, 'running.mp3'), join(d, 'Running-AudioTrimmer.com.mp3'));
      copyFileSync(join(dir, 'running.mp3'), join(d, 'Runnning-AudioTrimmer.com.mp3')); // 38 s where ~1.1 s is expected
      copyFileSync(join(dir, 'out-1.mp3'), join(d, 'Out_1-AudioTrimmer.com.mp3'));
      copyFileSync(join(dir, 'out-2.mp3'), join(d, 'Out_2-AudioTrimmer.com.mp3'));
      const r = run(d);
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/WRONG RECORDING Runnning/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('refuses two different recordings for one slot, accepts identical duplicates', () => {
    const d = tmpSrc();
    try {
      for (const [n, f] of [['Running-AudioTrimmer.com.mp3', 'running'], ['Runnning-AudioTrimmer.com.mp3', 'running-alt'], ['Out_1-AudioTrimmer.com.mp3', 'out-1'], ['Out_2-AudioTrimmer.com.mp3', 'out-2']]) copyFileSync(join(dir, `${f}.mp3`), join(d, n));
      copyFileSync(join(dir, 'out-1.mp3'), join(d, '9a23cc35-Out_1-AudioTrimmer.com.mp3')); // identical duplicate upload
      expect(run(d).status).toBe(0);
      writeFileSync(join(d, 'Out 1.mp3'), Buffer.concat([readFileSync(join(dir, 'out-1.mp3')), Buffer.from([0, 0])])); // different bytes
      const r = run(d);
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/AMBIGUOUS out-1\.mp3/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('verify-audio.mjs passes for the installed set and fails for a folder with an HTML file', () => {
    expect(execFileSync('node', ['scripts/verify-audio.mjs', dir], { encoding: 'utf8' })).toMatch(/all four recordings verified/);
    const d = tmpSrc();
    try {
      for (const f of Object.keys(EXPECTED as object)) writeFileSync(join(d, f), '<!doctype html><html></html>');
      expect(spawnSync('node', ['scripts/verify-audio.mjs', d]).status).toBe(1);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
});
