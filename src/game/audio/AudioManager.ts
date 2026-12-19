import { Persistence, type AudioPrefs } from '../storage/storage';
import { Emitter } from '../utils/emitter';
import { AUDIO_CONFIG, USE_SUPPLIED_AUDIO, type SfxName, type VoiceSlot } from './audioConfig';
import { AltRunScheduler, DefeatPicker, VoiceArbiter, type VoiceClaim } from './VoiceArbiter';
import { Synth } from './Synth';

type Hold = 'voice' | 'defeat' | 'pause' | 'hidden' | 'complete';

export interface AudioEvents extends Record<string, unknown> {
  altRunStart: undefined;
  altRunEnd: undefined;
  stateChanged: undefined;
}

const base = (p: string) => `${import.meta.env?.BASE_URL ?? '/'}${p}`.replace(/\/{2,}/g, '/');

/**
 * Central, event-driven audio.  Gameplay code only ever calls semantic methods (sfx(), lifeLost(), ...);
 * it never touches elements or file names.  Features:
 *  - master / music / sfx volume + mute, persisted locally
 *  - one voice channel with priority arbitration (see VoiceArbiter)
 *  - run tokens: every async callback checks the token, so stale `ended`/timer callbacks can never restart
 *    audio after a restart, pause or exit
 *  - graceful degradation: missing files fall back to original synthesised substitutes
 */
export class AudioManager extends Emitter<AudioEvents> {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private duck!: GainNode;
  private sfxBus!: GainNode;
  private voiceBus!: GainNode;
  private synth: Synth | null = null;

  private prefs: AudioPrefs;
  private unlocked = false;
  private runToken = 0;

  private musicEl: HTMLAudioElement | null = null;
  private musicRouted = false;
  private musicWanted = false;
  private holds = new Set<Hold>();
  private voiceEls = new Map<VoiceSlot, HTMLAudioElement>();
  private routed = new WeakSet<HTMLAudioElement>();
  private available: Record<'music' | VoiceSlot, boolean> = { music: false, altRun: false, out1: false, out2: false, waaaaw: false };
  private probed: Promise<void>;
  private arbiter = new VoiceArbiter();
  private defeatPicker = new DefeatPicker();
  private altRun = new AltRunScheduler(AUDIO_CONFIG.altRunIntervalSec);
  private voiceTimer: number | null = null;
  private gamePaused = false;
  private lastSfx = new Map<SfxName, number>();
  /** diagnostics for tests / debugging */
  readonly log: string[] = [];

  constructor(private persistence: Persistence = new Persistence()) {
    super();
    this.prefs = persistence.loadAudio();
    this.probed = this.probe();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.hold('hidden');
        else this.release('hidden');
      });
    }
  }

  // ---------------------------------------------------------------------------------------------
  // availability + unlock
  private async probe(): Promise<void> {
    if (!USE_SUPPLIED_AUDIO || typeof fetch === 'undefined') return;
    const check = async (key: 'music' | VoiceSlot, src: string | null) => {
      if (!src) return;
      try {
        const r = await fetch(base(src), { method: 'HEAD' });
        const type = r.headers.get('content-type') ?? '';
        this.available[key] = r.ok && /audio|mpeg|octet-stream/.test(type) && !/html/.test(type);
      } catch {
        this.available[key] = false;
      }
    };
    await Promise.all([
      check('music', AUDIO_CONFIG.music.src),
      ...(Object.entries(AUDIO_CONFIG.voices) as [VoiceSlot, { src: string | null }][]).map(([k, v]) => check(k, v.src)),
    ]);
    this.note(`probe ${JSON.stringify(this.available)}`);
  }

  /** Must be called from a user gesture (pointerdown / keydown). Safe to call repeatedly. */
  unlock(): void {
    if (this.unlocked) {
      void this.ctx?.resume();
      return;
    }
    const AC: typeof AudioContext | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) {
      this.unlocked = true;
      return;
    }
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain();
    this.musicBus = c.createGain();
    this.duck = c.createGain();
    this.sfxBus = c.createGain();
    this.voiceBus = c.createGain();
    this.duck.connect(this.musicBus).connect(this.master);
    this.sfxBus.connect(this.master);
    this.voiceBus.connect(this.master);
    this.master.connect(c.destination);
    this.synth = new Synth(c, this.sfxBus, this.duck);
    this.applyVolumes();
    void c.resume();
    this.unlocked = true;
    this.note('unlocked');
    this.applyMusic();
    this.emit('stateChanged', undefined);
  }

  get isUnlocked(): boolean {
    return this.unlocked;
  }

  // ---------------------------------------------------------------------------------------------
  // volumes
  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.prefs.muted ? 0 : this.prefs.master, t, 0.01);
    this.musicBus.gain.setTargetAtTime(this.prefs.music, t, 0.01);
    this.sfxBus.gain.setTargetAtTime(this.prefs.sfx, t, 0.01);
    this.voiceBus.gain.setTargetAtTime(1, t, 0.01);
    for (const el of [this.musicEl, ...this.voiceEls.values()]) {
      if (el && !this.routed.has(el)) {
        el.muted = this.prefs.muted;
        el.volume = Math.min(1, this.prefs.master * (el === this.musicEl ? this.prefs.music : 1));
      }
    }
  }

  getPrefs(): AudioPrefs {
    return { ...this.prefs };
  }

  private savePrefs(): void {
    this.persistence.saveAudio(this.prefs);
    this.applyVolumes();
    this.emit('stateChanged', undefined);
  }

  get muted(): boolean {
    return this.prefs.muted;
  }

  setMuted(m: boolean): void {
    this.prefs.muted = m;
    this.savePrefs();
  }

  toggleMute(): boolean {
    this.setMuted(!this.prefs.muted);
    return this.prefs.muted;
  }

  setMaster(v: number): void { this.prefs.master = clamp01(v); this.savePrefs(); }
  setMusic(v: number): void { this.prefs.music = clamp01(v); this.savePrefs(); }
  setSfx(v: number): void { this.prefs.sfx = clamp01(v); this.savePrefs(); }

  // ---------------------------------------------------------------------------------------------
  // runs
  /** Begin a fresh run: cancels everything belonging to the previous one. Returns the new run token. */
  newRun(): number {
    this.runToken++;
    this.cancelVoice();
    this.musicWanted = false;
    this.holds.clear();
    this.altRun.reset();
    this.applyMusic();
    if (this.musicEl) this.musicEl.currentTime = 0;
    this.synth?.stopMusic();
    this.note(`newRun ${this.runToken}`);
    return this.runToken;
  }

  get token(): number {
    return this.runToken;
  }

  // ---------------------------------------------------------------------------------------------
  // music
  startMusic(): void {
    this.musicWanted = true;
    this.holds.delete('defeat');
    this.holds.delete('complete');
    this.applyMusic();
  }

  stopMusic(): void {
    this.musicWanted = false;
    this.applyMusic();
    if (this.musicEl) this.musicEl.currentTime = 0;
    this.synth?.stopMusic();
  }

  /** Resume the soundtrack after a defeat (position is kept). */
  resumeMusicAfterDefeat(): void {
    this.holds.delete('defeat');
    this.applyMusic();
  }

  private hold(h: Hold): void {
    this.holds.add(h);
    this.applyMusic();
    if (h === 'pause' || h === 'hidden') this.pauseVoiceElement();
  }

  private release(h: Hold): void {
    this.holds.delete(h);
    if ((h === 'pause' || h === 'hidden') && !this.holds.has('pause') && !this.holds.has('hidden')) this.resumeVoiceElement();
    this.applyMusic();
  }

  private ensureMusicEl(): HTMLAudioElement | null {
    if (!this.musicEl) {
      const el = new Audio();
      el.src = base(AUDIO_CONFIG.music.src);
      el.loop = true;
      el.preload = 'auto';
      el.addEventListener('error', () => {
        this.available.music = false;
        this.note('music error -> synth');
        this.applyMusic();
      });
      this.musicEl = el;
    }
    if (this.ctx && !this.musicRouted && this.musicEl) {
      try {
        this.ctx.createMediaElementSource(this.musicEl).connect(this.duck);
        this.musicRouted = true;
        this.routed.add(this.musicEl);
      } catch {
        /* keep element volume control */
      }
    }
    return this.musicEl;
  }

  private applyMusic(): void {
    if (!this.unlocked) return;
    const shouldPlay = this.musicWanted && this.holds.size === 0;
    const useFile = USE_SUPPLIED_AUDIO && this.available.music;
    if (!shouldPlay) {
      this.musicEl?.pause();
      this.synth?.pauseMusic();
      return;
    }
    if (useFile) {
      this.synth?.pauseMusic();
      const el = this.ensureMusicEl();
      if (el && el.paused) {
        const token = this.runToken;
        el.play().catch(() => {
          if (token !== this.runToken) return;
          this.available.music = false;
          this.applyMusic();
        });
      }
    } else {
      this.musicEl?.pause();
      this.synth?.startMusic();
    }
  }

  // ---------------------------------------------------------------------------------------------
  // SFX
  sfx(name: SfxName): void {
    if (!this.unlocked || !this.synth) return;
    const now = performance.now();
    const last = this.lastSfx.get(name) ?? -1e9;
    if (now - last < 35) return; // de-dupe bursts (e.g. many tickets in one frame)
    this.lastSfx.set(name, now);
    this.synth.play(name);
  }

  // ---------------------------------------------------------------------------------------------
  // voice channel
  private voiceEl(slot: VoiceSlot): HTMLAudioElement | null {
    const cfg = AUDIO_CONFIG.voices[slot];
    if (!cfg.src || !this.available[slot]) return null;
    let el = this.voiceEls.get(slot);
    if (!el) {
      el = new Audio();
      el.src = base(cfg.src);
      el.preload = 'auto';
      this.voiceEls.set(slot, el);
    }
    if (this.ctx && !this.routed.has(el)) {
      try {
        this.ctx.createMediaElementSource(el).connect(this.voiceBus);
        this.routed.add(el);
      } catch {
        /* fall back to element volume */
      }
    }
    el.muted = this.routed.has(el) ? false : this.prefs.muted;
    return el;
  }

  hasVoice(slot: VoiceSlot): boolean {
    return USE_SUPPLIED_AUDIO && this.available[slot];
  }

  get voiceBusy(): VoiceClaim | null {
    return this.arbiter.active;
  }

  private playVoice(slot: VoiceSlot, fallback: SfxName | null): boolean {
    if (!this.unlocked) return false;
    const cfg = AUDIO_CONFIG.voices[slot];
    const decision = this.arbiter.request(slot, cfg.priority, performance.now(), (cfg as { cooldownMs?: number }).cooldownMs ?? 0);
    if (!decision.allowed) return false;
    if (decision.interrupt) this.stopVoiceClaim(decision.interrupt);
    const claim = decision.claim;
    const token = this.runToken;
    this.note(`voice ${slot}`);

    if (slot === 'altRun') {
      this.hold('voice');
      this.emit('altRunStart', undefined);
    }

    const el = this.voiceEl(slot);
    if (el && this.hasVoice(slot)) {
      el.currentTime = 0;
      el.onended = () => {
        if (token !== this.runToken) return; // stale callback from an earlier run
        if (this.arbiter.release(claim.id)) this.afterVoice(slot);
      };
      el.play().catch(() => {
        if (token !== this.runToken) return;
        if (this.arbiter.release(claim.id)) this.afterVoice(slot);
        if (fallback) this.sfx(fallback);
      });
    } else {
      // No recording for this slot: original synthesised stand-in, then free the channel.
      if (fallback) this.synth?.play(fallback);
      const ms = slot === 'altRun' ? 1800 : 900;
      this.voiceTimer = window.setTimeout(() => {
        if (token !== this.runToken) return;
        if (this.arbiter.release(claim.id)) this.afterVoice(slot);
      }, ms);
    }
    this.setDuck(slot !== 'altRun');
    this.emit('stateChanged', undefined);
    return true;
  }

  /** Lower the music under a spoken/meme clip so the clip stays intelligible. */
  private setDuck(on: boolean): void {
    if (this.ctx) this.duck.gain.setTargetAtTime(on ? 0.35 : 1, this.ctx.currentTime, 0.05);
  }

  private afterVoice(slot: VoiceSlot): void {
    this.setDuck(false);
    if (this.voiceTimer !== null) {
      clearTimeout(this.voiceTimer);
      this.voiceTimer = null;
    }
    if (slot === 'altRun') {
      this.release('voice');
      this.altRun.reset();
      this.emit('altRunEnd', undefined);
    }
    this.emit('stateChanged', undefined);
  }

  private stopVoiceClaim(claim: VoiceClaim): void {
    const el = this.voiceEls.get(claim.slot);
    if (el) {
      el.onended = null;
      el.pause();
      el.currentTime = 0;
    }
    if (this.voiceTimer !== null) {
      clearTimeout(this.voiceTimer);
      this.voiceTimer = null;
    }
    if (claim.slot === 'altRun') {
      this.release('voice');
      this.emit('altRunEnd', undefined);
    }
  }

  /** Stop whatever recording is playing (restart / respawn / exit). */
  cancelVoice(): void {
    const cur = this.arbiter.active;
    if (cur) {
      this.stopVoiceClaim(cur);
      this.arbiter.clear();
    }
    this.emit('stateChanged', undefined);
  }

  private pauseVoiceElement(): void {
    const cur = this.arbiter.active;
    if (cur) this.voiceEls.get(cur.slot)?.pause();
  }

  private resumeVoiceElement(): void {
    const cur = this.arbiter.active;
    if (!cur) return;
    const el = this.voiceEls.get(cur.slot);
    if (el && !el.ended) void el.play().catch(() => undefined);
  }

  // ---------------------------------------------------------------------------------------------
  // semantic events used by the game
  /** Choose which defeat variant (1|2) to use; the scene uses the same value for the animation. */
  pickDefeatVariant(): 1 | 2 {
    return this.defeatPicker.pick({ 1: this.hasVoice('out1'), 2: this.hasVoice('out2') });
  }

  lifeLost(variant: 1 | 2): void {
    this.holds.add('defeat');
    this.applyMusic();
    this.playVoice(variant === 1 ? 'out1' : 'out2', 'lifeLost');
  }

  /** Game over: music is silenced; the defeat clip (if any) keeps playing. */
  gameOver(): void {
    this.musicWanted = false;
    this.applyMusic();
    this.sfx('gameOver');
  }

  /** Level complete: highest priority, resumes the (approved) running song and adds a fanfare. */
  levelComplete(): void {
    this.cancelVoice();
    this.holds.delete('defeat');
    this.holds.delete('voice');
    this.musicWanted = true;
    this.applyMusic();
    this.sfx('complete');
  }

  /** Special reward / secret: the Waaaaw slot (recording optional) + chime. */
  special(): boolean {
    this.sfx('special');
    return this.playVoice('waaaaw', null);
  }

  /** Call every frame with active-gameplay dt; plays the alternate running clip when due. */
  tickRunning(dtMs: number, running: boolean, allowed: boolean): void {
    if (!this.unlocked || !allowed || this.gamePaused) return;
    if (this.altRun.tick(dtMs, running) && !this.arbiter.active) {
      if (this.playVoice('altRun', 'chime')) this.altRun.reset();
    }
  }

  forceAltRun(): boolean {
    return this.playVoice('altRun', 'chime');
  }

  // ---------------------------------------------------------------------------------------------
  // pause / visibility
  setGamePaused(p: boolean): void {
    this.gamePaused = p;
    if (p) {
      this.hold('pause');
      void this.ctx?.suspend();
    } else {
      void this.ctx?.resume();
      this.release('pause');
    }
  }

  // ---------------------------------------------------------------------------------------------
  private note(s: string): void {
    this.log.push(s);
    if (this.log.length > 80) this.log.shift();
  }

  /** Snapshot for tests and the debug overlay. */
  debug() {
    return {
      unlocked: this.unlocked,
      muted: this.prefs.muted,
      runToken: this.runToken,
      musicWanted: this.musicWanted,
      holds: [...this.holds],
      suppliedMusic: USE_SUPPLIED_AUDIO && this.available.music,
      musicPlaying: !!this.musicEl && !this.musicEl.paused,
      musicTime: this.musicEl?.currentTime ?? 0,
      synthMusic: !(USE_SUPPLIED_AUDIO && this.available.music) && this.musicWanted && this.holds.size === 0,
      voice: this.arbiter.active?.slot ?? null,
      available: { ...this.available },
      log: [...this.log],
    };
  }

  /** Resolves once availability probing is complete (used by tests). */
  ready(): Promise<void> {
    return this.probed;
  }
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
