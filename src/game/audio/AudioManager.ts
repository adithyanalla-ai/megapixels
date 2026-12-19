import { Persistence, type AudioPrefs } from '../storage/storage';
import { Emitter } from '../utils/emitter';
import { AUDIO_CONFIG, USE_SUPPLIED_AUDIO, type MusicTrackId, type SfxName, type VoiceSlot } from './audioConfig';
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

  /** one element per running track; only `currentTrack` may ever be playing */
  private musicEls = new Map<MusicTrackId, HTMLAudioElement>();
  private trackAvail: Record<MusicTrackId, boolean> = { running: false, runningAlt: false };
  private currentTrack: MusicTrackId | null = null;
  private musicWanted = false;
  private ducked = false;
  private primed = new WeakSet<HTMLAudioElement>();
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
    const exists = async (src: string | null): Promise<boolean> => {
      if (!src) return false;
      try {
        const r = await fetch(base(src), { method: 'HEAD' });
        const type = r.headers.get('content-type') ?? '';
        return r.ok && /audio|mpeg|octet-stream/.test(type) && !/html/.test(type);
      } catch {
        return false;
      }
    };
    await Promise.all([
      ...AUDIO_CONFIG.musicTracks.map(async (t) => { this.trackAvail[t.id] = await exists(t.src); }),
      ...(Object.entries(AUDIO_CONFIG.voices) as [VoiceSlot, { src: string | null }][]).map(async ([k, v]) => { this.available[k] = await exists(v.src); }),
    ]);
    this.available.music = Object.values(this.trackAvail).some(Boolean);
    this.note(`probe ${JSON.stringify(this.available)} tracks ${JSON.stringify(this.trackAvail)}`);
    this.preload();
    this.applyMusic();
  }

  /** Must be called from a user gesture (pointerdown / keydown). Safe to call repeatedly. */
  unlock(): void {
    if (this.unlocked) {
      void this.ctx?.resume();
      this.primeElements();
      // A previous play() may have been refused by the browser (autoplay policy); this gesture lets it through.
      this.applyMusic();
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
    this.primeElements();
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
    for (const el of [...this.musicEls.values(), ...this.voiceEls.values()]) {
      if (!this.routed.has(el)) {
        el.muted = this.prefs.muted;
        el.volume = Math.min(1, this.prefs.master * ([...this.musicEls.values()].includes(el) ? this.prefs.music : 1));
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
    // every session picks its own running track (alternating): forget the previous one and rewind all of them
    this.currentTrack = null;
    this.applyMusic();
    for (const el of this.musicEls.values()) el.currentTime = 0;
    this.synth?.stopMusic();
    this.setDuck(false);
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
    for (const el of this.musicEls.values()) el.currentTime = 0;
    this.synth?.stopMusic();
  }

  /** Resume the soundtrack after a defeat (position is kept). */
  resumeMusicAfterDefeat(): void {
    this.cancelVoice(); // the defeat clip never bleeds into the respawned run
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

  /** Create (and start loading) every audio element up front; nothing is played here. */
  private preload(): void {
    if (typeof Audio === 'undefined' || !USE_SUPPLIED_AUDIO) return;
    for (const t of AUDIO_CONFIG.musicTracks) if (this.trackAvail[t.id]) this.musicEl(t.id);
    for (const slot of Object.keys(AUDIO_CONFIG.voices) as VoiceSlot[]) this.voiceEl(slot);
  }

  /**
   * iOS Safari / Chrome only allow element.play() inside a user gesture unless the element was already started by
   * one.  On the first gestures we start every element *muted* and pause it again, which "unlocks" it so the
   * soundtrack can start later from game code (scene start, respawn).  Nothing is audible and nothing starts
   * before a gesture.
   */
  private primeElements(): void {
    const els = [...this.musicEls.values(), ...this.voiceEls.values()];
    for (const el of els) {
      if (this.primed.has(el) || !el.paused) continue;
      this.primed.add(el);
      const restore = () => { el.muted = this.routed.has(el) ? false : this.prefs.muted; };
      el.muted = true;
      el.play().then(() => {
        if (!this.isIntended(el)) { el.pause(); el.currentTime = 0; }
        restore();
      }).catch(() => { restore(); this.primed.delete(el); });
    }
  }

  private isIntended(el: HTMLAudioElement): boolean {
    const track = this.currentTrack ? this.musicEls.get(this.currentTrack) : null;
    if (el === track && this.musicWanted && this.holds.size === 0) return true;
    const v = this.arbiter.active;
    return !!v && this.voiceEls.get(v.slot) === el;
  }

  private musicEl(id: MusicTrackId): HTMLAudioElement | null {
    let el = this.musicEls.get(id);
    if (!el) {
      const cfg = AUDIO_CONFIG.musicTracks.find((t) => t.id === id);
      if (!cfg || typeof Audio === 'undefined') return null;
      el = new Audio();
      el.src = base(cfg.src);
      el.loop = true;
      el.preload = 'auto';
      el.addEventListener('error', () => {
        this.trackAvail[id] = false;
        if (this.currentTrack === id) this.currentTrack = null;
        this.note(`music ${id} error -> next track / synth`);
        this.applyMusic();
      });
      this.musicEls.set(id, el);
    }
    if (this.ctx && !this.routed.has(el)) {
      try {
        this.ctx.createMediaElementSource(el).connect(this.duck);
        this.routed.add(el);
      } catch {
        /* keep element volume control */
      }
    }
    return el;
  }

  /** Alternates the two supplied running tracks from one session to the next (remembered across page loads). */
  private pickTrack(): MusicTrackId | null {
    const ids = AUDIO_CONFIG.musicTracks.map((t) => t.id).filter((id) => this.trackAvail[id]);
    if (!ids.length) return null;
    let last: string | null = null;
    try { last = localStorage.getItem('megapixels.lastTrack.v1'); } catch { /* storage blocked */ }
    const i = last ? ids.indexOf(last as MusicTrackId) : -1;
    const next = ids[(i + 1) % ids.length];
    try { localStorage.setItem('megapixels.lastTrack.v1', next); } catch { /* ignore */ }
    this.note(`track ${next}`);
    return next;
  }

  get track(): MusicTrackId | null {
    return this.currentTrack;
  }

  private applyMusic(): void {
    if (!this.unlocked) return;
    const shouldPlay = this.musicWanted && this.holds.size === 0;
    // Never two tracks at once: everything except the chosen one is paused first.
    for (const [id, el] of this.musicEls) if (id !== this.currentTrack && !el.paused) el.pause();
    if (!shouldPlay) {
      if (this.currentTrack) this.musicEls.get(this.currentTrack)?.pause();
      this.synth?.pauseMusic();
      return;
    }
    if (USE_SUPPLIED_AUDIO && this.currentTrack === null) this.currentTrack = this.pickTrack();
    const id = this.currentTrack;
    if (USE_SUPPLIED_AUDIO && id) {
      this.synth?.pauseMusic();
      const el = this.musicEl(id);
      if (el && el.paused) {
        const token = this.runToken;
        el.play().catch((err: unknown) => {
          if (token !== this.runToken) return;
          // Autoplay refusal is temporary (the next gesture retries via unlock()); a real failure drops the file.
          if ((err as { name?: string })?.name === 'NotAllowedError') { this.note('music play blocked, will retry on next gesture'); return; }
          this.trackAvail[id] = false;
          this.currentTrack = null;
          this.applyMusic();
        });
      }
    } else {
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
    this.ducked = on;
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
    // One defeat clip per defeat: a duplicate event while the 'defeat' hold is still set must not replay it.
    if (this.holds.has('defeat')) { this.note('lifeLost ignored (duplicate)'); return; }
    this.holds.add('defeat');
    this.applyMusic(); // running music stops immediately
    this.playVoice(variant === 1 ? 'out1' : 'out2', 'lifeLost');
  }

  /** How long the defeat pose is held: at least the classic 1.5 s, or until the defeat clip has finished. */
  defeatHoldMs(variant: 1 | 2): number {
    const slot: VoiceSlot = variant === 1 ? 'out1' : 'out2';
    if (!this.hasVoice(slot)) return 1500;
    const d = this.voiceEls.get(slot)?.duration;
    const ms = d && Number.isFinite(d) ? d * 1000 : AUDIO_CONFIG.clipMs[slot] ?? 1500;
    return Math.min(4500, Math.max(1500, ms + 250));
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
    // when the short clip is itself this session's running track it must not also be layered on top of itself
    if (this.currentTrack === 'runningAlt') return;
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
      musicPlaying: this.playingTracks().length > 0,
      playingTracks: this.playingTracks(),
      track: this.currentTrack,
      ducked: this.ducked,
      musicTime: (this.currentTrack ? this.musicEls.get(this.currentTrack)?.currentTime : 0) ?? 0,
      voicePlaying: [...this.voiceEls.entries()].filter(([, e]) => !e.paused).map(([k]) => k),
      synthMusic: !(USE_SUPPLIED_AUDIO && this.available.music) && this.musicWanted && this.holds.size === 0,
      voice: this.arbiter.active?.slot ?? null,
      available: { ...this.available },
      log: [...this.log],
    };
  }

  private playingTracks(): MusicTrackId[] {
    return [...this.musicEls.entries()].filter(([, e]) => !e.paused).map(([k]) => k);
  }

  /** Resolves once availability probing is complete (used by tests). */
  ready(): Promise<void> {
    return this.probed;
  }
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
