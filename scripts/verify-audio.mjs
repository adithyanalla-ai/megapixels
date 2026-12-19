// Verifies the four production recordings, either in a folder or on a live host:
//   node scripts/verify-audio.mjs dist/assets/audio
//   node scripts/verify-audio.mjs https://<host>            (uses <host>/assets/audio/<file>)
// For hosts behind Vercel Deployment Protection set VERCEL_AUTOMATION_BYPASS_SECRET (sent as the official
// x-vercel-protection-bypass header).  Each file must be a real MP3 of the expected length (not an HTML page from a
// routing fallback), served as audio/* with HTTP 200 (or 206 for a range request).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXPECTED, TOLERANCE_SEC, mp3Info } from './mp3.mjs';

const target = process.argv[2];
if (!target) {
  console.error('usage: node scripts/verify-audio.mjs <folder | https://host>');
  process.exit(2);
}
const isUrl = /^https?:\/\//i.test(target);
const headers = process.env.VERCEL_AUTOMATION_BYPASS_SECRET ? { 'x-vercel-protection-bypass': process.env.VERCEL_AUTOMATION_BYPASS_SECRET } : {};
let failed = 0;
const fail = (name, msg) => { failed++; console.log(`FAIL ${name}: ${msg}`); };

for (const [name, exp] of Object.entries(EXPECTED)) {
  let buf;
  let meta = '';
  if (isUrl) {
    const url = `${target.replace(/\/$/, '')}/assets/audio/${name}`;
    let res;
    try { res = await fetch(url, { headers, redirect: 'manual' }); } catch (e) { fail(name, `request failed: ${e.message}`); continue; }
    const type = res.headers.get('content-type') ?? '';
    meta = `${res.status} ${type}`;
    if (res.status >= 300 && res.status < 400) { fail(name, `redirect (${res.status}) — host requires login / protection?  ${url}`); continue; }
    if (res.status !== 200 && res.status !== 206) { fail(name, `HTTP ${res.status}  ${url}`); continue; }
    if (/html/i.test(type)) { fail(name, `an HTML page was served (routing fallback?)  ${url}`); continue; }
    if (!/audio\//i.test(type)) { fail(name, `content-type "${type}" is not audio/*`); continue; }
    buf = new Uint8Array(await res.arrayBuffer());
  } else {
    const f = join(target, name);
    if (!existsSync(f)) { fail(name, `not found in ${target}`); continue; }
    buf = new Uint8Array(readFileSync(f));
  }
  const info = mp3Info(buf);
  if (!info.ok) { fail(name, info.error); continue; }
  if (Math.abs(info.durationSec - exp.sec) > TOLERANCE_SEC) { fail(name, `duration ${info.durationSec.toFixed(3)} s, expected ~${exp.sec} s`); continue; }
  console.log(`ok   ${name}  ${meta ? meta + '  ' : ''}${buf.length} bytes  ${info.durationSec.toFixed(3)} s (${exp.note})`);
}
if (failed) { console.log(`${failed} of ${Object.keys(EXPECTED).length} recordings failed`); process.exit(1); }
console.log('all four recordings verified');
