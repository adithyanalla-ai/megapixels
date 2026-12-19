import type { SfxName } from './audioConfig';

type Wave = OscillatorType;

/** Original, procedurally generated sound effects and a substitute chiptune loop (no samples, no licensing). */
export class Synth {
  constructor(private ctx: AudioContext, private sfxBus: GainNode, private musicBus: GainNode) {}

  private tone(opts: { f: number; f2?: number; dur: number; type?: Wave; vol?: number; delay?: number; bus?: GainNode }) {
    const { ctx } = this;
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = opts.type ?? 'square';
    o.frequency.setValueAtTime(opts.f, t0);
    if (opts.f2) o.frequency.exponentialRampToValueAtTime(Math.max(1, opts.f2), t0 + opts.dur);
    const v = opts.vol ?? 0.18;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
    o.connect(g).connect(opts.bus ?? this.sfxBus);
    o.start(t0);
    o.stop(t0 + opts.dur + 0.02);
  }

  private noise(dur: number, vol = 0.2, delay = 0, hp = 800) {
    const { ctx } = this;
    const t0 = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.sfxBus);
    src.start(t0);
  }

  private arp(notes: number[], step: number, type: Wave = 'square', vol = 0.16, len = step * 1.4) {
    notes.forEach((f, i) => this.tone({ f, dur: len, type, vol, delay: i * step }));
  }

  play(name: SfxName): void {
    switch (name) {
      case 'jump': this.tone({ f: 280, f2: 620, dur: 0.14, type: 'square', vol: 0.12 }); break;
      case 'land': this.noise(0.07, 0.12, 0, 200); break;
      case 'ticket': this.tone({ f: 988, dur: 0.07, vol: 0.13 }); this.tone({ f: 1319, dur: 0.14, vol: 0.13, delay: 0.07 }); break;
      case 'boxHit': this.tone({ f: 110, f2: 70, dur: 0.12, type: 'triangle', vol: 0.3 }); this.noise(0.05, 0.1, 0, 1200); break;
      case 'reward': this.arp([523, 659, 784, 1047], 0.06); break;
      case 'powerup': this.arp([392, 523, 659, 784, 1047, 1319], 0.05, 'square', 0.14); break;
      case 'special': this.arp([784, 988, 1175, 1568, 1976, 2349], 0.07, 'triangle', 0.22, 0.2); this.tone({ f: 523, dur: 0.6, type: 'sine', vol: 0.12, delay: 0.1 }); break;
      case 'chime': this.arp([1319, 1568, 2093], 0.07, 'sine', 0.16, 0.25); break;
      case 'damage': this.tone({ f: 420, f2: 80, dur: 0.3, type: 'sawtooth', vol: 0.18 }); this.noise(0.12, 0.12, 0, 400); break;
      case 'stomp': this.tone({ f: 200, f2: 520, dur: 0.12, type: 'square', vol: 0.15 }); this.tone({ f: 660, dur: 0.08, vol: 0.1, delay: 0.1 }); break;
      case 'break': this.noise(0.22, 0.3, 0, 300); this.tone({ f: 130, f2: 50, dur: 0.18, type: 'triangle', vol: 0.25 }); break;
      case 'drum': this.tone({ f: 160, f2: 55, dur: 0.22, type: 'sine', vol: 0.42 }); this.noise(0.05, 0.12, 0, 1500); this.tone({ f: 330, f2: 110, dur: 0.12, type: 'triangle', vol: 0.1, delay: 0.05 }); break;
      case 'checkpoint': this.arp([523, 659, 784, 1047, 784, 1047], 0.08, 'square', 0.14); break;
      case 'tunnel': this.tone({ f: 600, f2: 120, dur: 0.35, type: 'sine', vol: 0.2 }); break;
      case 'coconut': this.noise(0.18, 0.2, 0, 200); break;
      case 'massStart': this.tone({ f: 130, f2: 1040, dur: 0.6, type: 'sawtooth', vol: 0.14 }); this.arp([523, 659, 784, 1047], 0.09, 'square', 0.16); break;
      case 'massEnd': this.tone({ f: 800, f2: 200, dur: 0.4, type: 'triangle', vol: 0.16 }); break;
      case 'lifeLost': this.arp([523, 466, 392, 311, 262], 0.13, 'triangle', 0.2, 0.2); break;
      case 'gameOver': this.arp([392, 330, 262, 196, 131], 0.2, 'triangle', 0.22, 0.3); break;
      case 'complete': this.arp([523, 523, 523, 659, 784, 659, 784, 1047], 0.11, 'square', 0.15, 0.16); this.arp([262, 262, 262, 330, 392, 330, 392, 523], 0.11, 'triangle', 0.2, 0.2); break;
      case 'oneUp': this.arp([659, 784, 1319, 1047, 1175, 1568], 0.08, 'square', 0.14); break;
      case 'menu': this.tone({ f: 660, dur: 0.05, vol: 0.1 }); break;
      case 'select': this.arp([784, 1175], 0.06, 'square', 0.13); break;
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Substitute soundtrack: original 16-step loop (A-minor pentatonic) with bass, lead and noise hats.
  private step = 0;
  private timer: number | null = null;
  private nextTime = 0;
  private readonly bpm = 128;
  private readonly lead = [0, 0, 7, 0, 9, 0, 7, 0, 5, 0, 4, 0, 2, 4, 5, 0, 0, 0, 7, 0, 9, 0, 12, 0, 9, 0, 7, 0, 5, 4, 2, 0];
  private readonly bass = [0, 0, -12, 0, -12, 0, -5, 0, -7, 0, -7, 0, -10, 0, -5, 0];

  private mtof(semitone: number): number {
    return 220 * Math.pow(2, semitone / 12);
  }

  startMusic(): void {
    if (this.timer !== null) return;
    this.nextTime = this.ctx.currentTime + 0.05;
    const pump = () => {
      const stepDur = 60 / this.bpm / 2;
      while (this.nextTime < this.ctx.currentTime + 0.35) {
        const i = this.step % this.lead.length;
        const lead = this.lead[i];
        const t = this.nextTime - this.ctx.currentTime;
        if (lead !== 0 || i % 8 === 0) this.tone({ f: this.mtof(lead + (i % 8 === 0 ? 0 : 0)), dur: stepDur * 0.9, type: 'square', vol: 0.05, delay: t, bus: this.musicBus });
        const b = this.bass[i % this.bass.length];
        if (i % 2 === 0) this.tone({ f: this.mtof(b - 12), dur: stepDur * 1.8, type: 'triangle', vol: 0.12, delay: t, bus: this.musicBus });
        if (i % 4 === 2) {
          const dd = this.ctx.createBufferSource();
          const len = Math.floor(this.ctx.sampleRate * 0.03);
          const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
          const ch = buf.getChannelData(0);
          for (let k = 0; k < len; k++) ch[k] = (Math.random() * 2 - 1) * (1 - k / len);
          dd.buffer = buf;
          const hp = this.ctx.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.value = 6000;
          const gg = this.ctx.createGain();
          gg.gain.value = 0.05;
          dd.connect(hp).connect(gg).connect(this.musicBus);
          dd.start(this.nextTime);
        }
        this.step++;
        this.nextTime += stepDur;
      }
    };
    pump();
    this.timer = window.setInterval(pump, 100);
  }

  pauseMusic(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  stopMusic(): void {
    this.pauseMusic();
    this.step = 0;
  }
}
