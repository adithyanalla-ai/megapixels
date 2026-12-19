// Copies the supplied recordings (unchanged bytes) from assets-original/ into public/assets/audio/ with
// URL-safe names.  The audio is NOT committed to git by default — see README "Audio permissions".
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const map = {
  'Running.mp3': 'running.mp3',
  'Runnning.mp3': 'running-alt.mp3',
  'Out 1.mp3': 'out-1.mp3',
  'Out 2.mp3': 'out-2.mp3',
};
mkdirSync(join(root, 'public/assets/audio'), { recursive: true });
for (const [from, to] of Object.entries(map)) {
  const src = join(root, 'assets-original', from);
  if (!existsSync(src)) {
    console.warn(`skip (missing): ${from}`);
    continue;
  }
  copyFileSync(src, join(root, 'public/assets/audio', to));
  console.log(`copied ${from} -> public/assets/audio/${to}`);
}
