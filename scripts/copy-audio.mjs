// Copies the supplied recordings (unchanged bytes) into public/assets/audio/ with URL-safe, normalised names.
// The audio is NOT committed to git by default — see README "Audio permissions".
//
// Accepted source names (looked up in assets-original/): the AudioTrimmer exports as delivered, with or without the
// brackets / spaces / underscores, and the older plain names.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'assets-original');
const outDir = join(root, 'public/assets/audio');

/** target file -> normalised stems that identify it (lower-case, only a-z0-9) */
const targets = {
  'running.mp3': ['running', 'runningaudiotrimmercom'],
  'running-alt.mp3': ['runnning', 'runnningaudiotrimmercom'],
  'out-1.mp3': ['out1', 'out1audiotrimmercom'],
  'out-2.mp3': ['out2', 'out2audiotrimmercom'],
};
const norm = (name) => name.replace(/\.mp3$/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');

mkdirSync(outDir, { recursive: true });
const files = existsSync(srcDir) ? readdirSync(srcDir).filter((f) => /\.mp3$/i.test(f)) : [];
let missing = 0;
for (const [to, stems] of Object.entries(targets)) {
  // exact stem match only, so "Running" never captures "Runnning" (three n's)
  const from = files.find((f) => stems.includes(norm(f)));
  if (!from) {
    console.warn(`skip (missing): ${to}  (expected e.g. ${stems[1]})`);
    missing++;
    continue;
  }
  copyFileSync(join(srcDir, from), join(outDir, to));
  console.log(`copied ${from} -> public/assets/audio/${to}`);
}
if (missing) console.warn(`${missing} recording(s) missing: the game falls back to synthesised audio for those slots.`);
