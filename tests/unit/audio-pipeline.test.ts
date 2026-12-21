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
/** the supplied-name -> production-name pairs `copy-audio` understands */
const SOURCES: Array<[string, string]> = [
  ['Running-AudioTrimmer.com.mp3', 'running'], ['Runnning-AudioTrimmer.com.mp3', 'running-alt'], ['Out_1-AudioTrimmer.com.mp3', 'out-1'],
  ['Out_2-AudioTrimmer.com.mp3', 'out-2'], ['Running_unq1.mp3', 'running-unq-1'], ['Running_unq2.mp3', 'running-unq-2'],
  ['Out_1.mp3', 'out-3'], ['After_Beating_chicken.mp3', 'chicken-defeat'],
];

describe('audio config: final file mapping', () => {
  it('maps the four approved recordings to their production URLs', () => {
    expect(AUDIO_CONFIG.musicTracks).toEqual([{ id: 'unq1', src: 'assets/audio/running-unq-1.mp3' }, { id: 'unq2', src: 'assets/audio/running-unq-2.mp3' }]);
    expect(AUDIO_CONFIG.voices.altRun.src).toBe('assets/audio/running-alt.mp3');
    expect(AUDIO_CONFIG.voices.out1.src).toBe('assets/audio/out-1.mp3');
    expect(AUDIO_CONFIG.voices.out2.src).toBe('assets/audio/out-2.mp3');
    expect(AUDIO_CONFIG.voices.out3.src).toBe('assets/audio/out-3.mp3');
    expect(AUDIO_CONFIG.voices.chickenDefeat.src).toBe('assets/audio/chicken-defeat.mp3');
    expect(AUDIO_CONFIG.altRunIntervalSec).toEqual([25, 45]);
  });
});

describe('sanitizePrefs (saved preferences never silence the game by accident)', () => {
  it('repairs tiny / invalid volumes, keeps explicit mute', () => {
    expect(sanitizePrefs({ muted: false, master: 0.01, music: 0, sfx: 0 })).toEqual({ muted: false, master: 0.5, music: 0.25, sfx: 0.3 });
    expect(sanitizePrefs({ muted: true, master: 0.9, music: 0.7, sfx: 0.8 }).muted).toBe(true);
    const bad = sanitizePrefs({ muted: 'yes', master: NaN, music: 'x', sfx: 7 } as never);
    expect(bad).toEqual({ muted: false, master: 1, music: 0.4, sfx: 1 });
  });
  it('keeps the new default mix (soundtrack 40 %, SFX 55 %) and moves the previous defaults (0.9 / 0.7 / 0.8) onto it', () => {
    expect(sanitizePrefs({ muted: false, master: 1, music: 0.4, sfx: 0.55 })).toEqual({ muted: false, master: 1, music: 0.4, sfx: 0.55 });
    expect(sanitizePrefs({ muted: true, master: 0.9, music: 0.7, sfx: 0.8 })).toEqual({ muted: true, master: 1, music: 0.4, sfx: 0.55 });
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

  const fill = (d: string, skip = '') => { for (const [n, f] of SOURCES) if (n !== skip) copyFileSync(join(dir, `${f}.mp3`), join(d, n)); };

  it('installs all eight recordings, telling the 5.5 s "Out_1" (out-3) from the original 1.25 s "Out 1" (out-1) by length', () => {
    const d = tmpSrc();
    try {
      fill(d);
      const r = run(d);
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/Out_1-AudioTrimmer\.com\.mp3 -> public\/assets\/audio\/out-1\.mp3/);
      expect(r.stdout).toMatch(/Out_1\.mp3 -> public\/assets\/audio\/out-3\.mp3/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('refuses a recording of the wrong length (an older/longer take can never be selected)', () => {
    const d = tmpSrc();
    try {
      fill(d, 'Runnning-AudioTrimmer.com.mp3');
      copyFileSync(join(dir, 'running.mp3'), join(d, 'Runnning-AudioTrimmer.com.mp3')); // 38 s where ~1.1 s is expected
      const r = run(d);
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/WRONG RECORDING for running-alt\.mp3: Runnning/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('refuses two different recordings for one slot, accepts identical duplicates', () => {
    const d = tmpSrc();
    try {
      fill(d);
      copyFileSync(join(dir, 'chicken-defeat.mp3'), join(d, '9a23cc35-After_Beating_chicken.mp3')); // identical duplicate upload
      expect(run(d).status).toBe(0);
      writeFileSync(join(d, 'After beating chicken.mp3'), Buffer.concat([readFileSync(join(dir, 'chicken-defeat.mp3')), Buffer.from([0, 0])])); // different bytes
      const r = run(d);
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/AMBIGUOUS chicken-defeat\.mp3/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  it('verify-audio.mjs passes for the installed set and fails for a folder with an HTML file', () => {
    expect(execFileSync('node', ['scripts/verify-audio.mjs', dir], { encoding: 'utf8' })).toMatch(/all recordings verified/);
    const d = tmpSrc();
    try {
      for (const f of Object.keys(EXPECTED as object)) writeFileSync(join(d, f), '<!doctype html><html></html>');
      expect(spawnSync('node', ['scripts/verify-audio.mjs', d]).status).toBe(1);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
});
