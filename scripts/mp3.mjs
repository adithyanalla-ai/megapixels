// Minimal MPEG audio (Layer III) reader: validates frame sync and sums the frame durations, so the audio scripts
// can check "is this really the expected recording?" without ffmpeg.
const BITRATES = {
  // [MPEG1 L3, MPEG2/2.5 L3] kbps by index
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** @param {Uint8Array} buf @returns {{ok:boolean, durationSec:number, frames:number, sampleRate:number, error?:string}} */
export function mp3Info(buf) {
  let pos = 0;
  if (buf.length > 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    pos = 10 + ((buf[6] & 0x7f) << 21 | (buf[7] & 0x7f) << 14 | (buf[8] & 0x7f) << 7 | (buf[9] & 0x7f));
  }
  let frames = 0;
  let seconds = 0;
  let sampleRate = 0;
  while (pos + 4 <= buf.length) {
    if (buf[pos] !== 0xff || (buf[pos + 1] & 0xe0) !== 0xe0) { pos++; continue; }
    const version = (buf[pos + 1] >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
    const layer = (buf[pos + 1] >> 1) & 3; // 1 = Layer III
    const br = buf[pos + 2] >> 4;
    const sr = (buf[pos + 2] >> 2) & 3;
    const pad = (buf[pos + 2] >> 1) & 1;
    if (version === 1 || layer !== 1 || br === 0 || br === 15 || sr === 3) { pos++; continue; }
    const kbps = BITRATES[version === 3 ? 1 : 2][br];
    const rate = RATES[version][sr];
    const samples = version === 3 ? 1152 : 576;
    const len = Math.floor(((version === 3 ? 144 : 72) * kbps * 1000) / rate) + pad;
    if (len < 4) { pos++; continue; }
    frames++;
    seconds += samples / rate;
    sampleRate = rate;
    pos += len;
  }
  if (frames < 3) return { ok: false, durationSec: 0, frames, sampleRate, error: 'no valid MP3 frames' };
  return { ok: true, durationSec: seconds, frames, sampleRate };
}

/** The approved production recordings and their expected lengths (seconds). `legacy` = kept for the record, not in the default mix. */
export const EXPECTED = {
  'running.mp3': { sec: 38.112, note: 'original 38 s song (legacy, no longer a default soundtrack)', legacy: true },
  'running-alt.mp3': { sec: 1.097, note: 'short running reaction' },
  'out-1.mp3': { sec: 1.254, note: 'defeat 1' },
  'out-2.mp3': { sec: 3.109, note: 'defeat 2' },
  'running-unq-1.mp3': { sec: 6.24, note: 'background track 1' },
  'running-unq-2.mp3': { sec: 10.684, note: 'background track 2' },
  'out-3.mp3': { sec: 5.538, note: 'defeat 3' },
  'chicken-defeat.mp3': { sec: 6.713, note: 'chicken stomp reaction' },
};
export const TOLERANCE_SEC = 0.15;
