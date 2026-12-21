// Prepares the four production recordings in public/assets/audio/ from the supplied AudioTrimmer exports
// (unchanged bytes, URL-safe names).  Usage:  node scripts/copy-audio.mjs [--from <dir>]
//   default source dir: assets-original/
// Safety checks (the script exits non-zero instead of installing the wrong audio):
//   - a source must be a valid MP3 whose length matches the approved recording (see EXPECTED in mp3.mjs), so an older /
//     longer take can never be picked up by name
//   - several files for one slot (e.g. duplicate uploads with hash prefixes) are fine only if byte-identical
// The audio is NOT committed to git until distribution rights are confirmed — see README "Audio permissions".
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXPECTED, TOLERANCE_SEC, mp3Info } from './mp3.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fromIdx = process.argv.indexOf('--from');
const srcDir = fromIdx > 0 ? resolve(process.argv[fromIdx + 1]) : join(root, 'assets-original');
const outDir = join(root, 'public/assets/audio');

/** target file -> normalised stems that identify it (lower-case, only a-z0-9) */
const targets = {
  'running.mp3': ['running', 'runningaudiotrimmercom'],
  'running-alt.mp3': ['runnning', 'runnningaudiotrimmercom'],
  'out-1.mp3': ['out1', 'out1audiotrimmercom'],
  'out-2.mp3': ['out2', 'out2audiotrimmercom'],
  'running-unq-1.mp3': ['runningunq1', 'runningunq'],
  'running-unq-2.mp3': ['runningunq2'],
  // supplied as "Out 1(1).mp3" / "Out_1.mp3": the same stem as the original Out 1, told apart by its length (5.5 s vs 1.25 s)
  'out-3.mp3': ['out1', 'out11', 'out1copy'],
  'chicken-defeat.mp3': ['afterbeatingchicken', 'afterbeatingchicken1'],
};
// ignores an upload-hash prefix such as "9a23cc35-"
const norm = (name) => name.replace(/\.mp3$/i, '').replace(/^[0-9a-f]{8}-/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');

if (!existsSync(srcDir)) {
  console.error(`source directory not found: ${srcDir}`);
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
const files = readdirSync(srcDir).filter((f) => /\.mp3$/i.test(f)).sort();
let problems = 0;
for (const [to, stems] of Object.entries(targets)) {
  const want = EXPECTED[to].sec;
  // exact stem match only (so "Running" never captures "Runnning"), and the recording must have the approved length:
  // that is what tells the new 5.5 s "Out_1" apart from the original 1.25 s "Out 1", and stops an older take being used.
  const named = files.filter((f) => stems.includes(norm(f)));
  const matches = [];
  const rejected = [];
  for (const f of named) {
    const info = mp3Info(readFileSync(join(srcDir, f)));
    if (info.ok && Math.abs(info.durationSec - want) <= TOLERANCE_SEC) matches.push(f);
    else rejected.push(`${f} (${info.ok ? info.durationSec.toFixed(3) + ' s' : info.error})`);
  }
  if (!matches.length) {
    if (rejected.length) console.error(`WRONG RECORDING for ${to}: ${rejected.join(', ')}; expected ~${want} s`);
    else console.error(`MISSING  ${to}  (expected e.g. "${stems[stems.length - 1]}" in ${srcDir})`);
    problems++;
    continue;
  }
  const hashes = new Set(matches.map((f) => sha(join(srcDir, f))));
  if (hashes.size > 1) {
    console.error(`AMBIGUOUS ${to}: ${matches.length} different recordings match (${matches.join(', ')}). Remove the old ones.`);
    problems++;
    continue;
  }
  const info = mp3Info(readFileSync(join(srcDir, matches[0])));
  copyFileSync(join(srcDir, matches[0]), join(outDir, to));
  console.log(`copied ${matches[0]} -> public/assets/audio/${to}  (${info.durationSec.toFixed(3)} s${matches.length > 1 ? `, ${matches.length} identical copies` : ''})`);
}
if (problems) {
  console.error(`${problems} problem(s): nothing wrong was installed; the game falls back to synthesised audio for those slots.`);
  process.exit(1);
}
