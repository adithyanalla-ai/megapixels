import { Persistence, type AudioPrefs } from '../storage/storage';
import { Emitter } from '../utils/emitter';
import { AUDIO_CONFIG, LEVELS, USE_SUPPLIED_AUDIO, type DefeatSlot, type MusicTrackId, type SfxName, type VoiceSlot } from './audioConfig';
import { AltRunScheduler, DefeatPicker, TrackShuffler, VoiceArbiter, type VoiceClaim } from './VoiceArbiter';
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
  private trackAvail: Record<MusicTrackId, boolean> = { unq1: false, unq2: false };
  /** per-track gain node: fades each track in/out so playlist transitions are smooth */
  private trackGains = new Map<MusicTrackId, GainNode>();
  private shuffler = new TrackShuffler<MusicTrackId>();
  private musicWatch: number | null = null;
  private currentTrack: MusicTrackId | null = null;
  private musicWanted = false;
  private ducked = false;
  private primed = new WeakSet<HTMLAudioElement>();
  private holds = new Set<Hold>();
  private voiceEls = new Map<VoiceSlot, HTMLAudioElement>();
  private routed = new WeakSet<HTMLAudioElement>();
  private available: Record<'music' | VoiceSlot, boolean> = { music: false, altRun: false, out1: false, out2: false, out3: false, chickenDefeat: false, waaaaw: false };
  private voiceGains = new Map<VoiceSlot, GainNode>();
  /** defeat recording chosen by pickDefeatVariant() for the defeat that is about to start */
  private pendingDefeat: DefeatSlot = 'out1';
  private probed: Promise<void>;
  /** false until the availability probe has finished: synth music must never start merely because we are still waiting */
  private probeDone = false;
  /** per-file failure counts: a file is only dropped (-> synth) after repeated failures or a confirmed decode error */
  private failures = new Map<string, number>();
  private lastError: { where: string; name: string; message: string } | null = null;
  private lastPlayRejection: string | null = null;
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
    this.prefs = sanitizePrefs(persistence.loadAudio());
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
    if (!USE_SUPPLIED_AUDIO || typeof fetch === 'undefined') {
      this.probeDone = true;
      return;
    }
    const okType = (r: Response) => {
      const type = r.headers.get('content-type') ?? '';
      return r.ok && /audio|mpeg|octet-stream/.test(type) && !/html/.test(type);
    };
    // HEAD first; some hosts/CDNs refuse HEAD or fail transiently, so fall back to a 1-byte ranged GET and retry once.
    const exists = async (src: string | null): Promise<boolean> => {
      if (!src) return false;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const h = await fetch(base(src), { method: 'HEAD' });
          if (okType(h)) return true;
          if (h.status === 404 || (h.ok && /html/.test(h.headers.get('content-type') ?? ''))) return false; // definite "not there"
        } catch {
          /* fall through to the GET probe */
        }
        try {
          const g = await fetch(base(src), { headers: { Range: 'bytes=0-1' } });
          void g.body?.cancel();
          if (okType(g) || (g.status === 206 && !/html/.test(g.headers.get('content-type') ?? ''))) return true;
          if (g.status === 404) return false;
        } catch (e) {
          this.noteError(`probe ${src}`, e);
        }
        await new Promise((r) => setTimeout(r, 400));
      }
      return false;
    };
    await Promise.all([
      ...AUDIO_CONFIG.musicTracks.map(async (t) => { this.trackAvail[t.id] = await exists(t.src); }),
      ...(Object.entries(AUDIO_CONFIG.voices) as [VoiceSlot, { src: string | null }][]).map(async ([k, v]) => { this.available[k] = await exists(v.src); }),
    ]);
    this.available.music = Object.values(this.trackAvail).some(Boolean);
    this.probeDone = true;
    this.note(`probe ${JSON.stringify(this.available)} tracks ${JSON.stringify(this.trackAvail)}`);
    this.preload();
    this.applyMusic();
    this.emit('stateChanged', undefined);
  }

  /** Must be called from a user gesture (pointerdown / keydown). Safe to call repeatedly. */
  unlock(): void {
    if (this.unlocked) {
      this.resumeContext();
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
    this.resumeContext();
    this.unlocked = true;
    this.note('unlocked');
    this.primeElements();
    this.applyMusic();
    this.emit('stateChanged', undefined);
  }

  /** Resume a suspended / interrupted context (iOS "interrupted" state included); rejections are recorded, never thrown. */
  private resumeContext(): void {
    const c = this.ctx;
    if (!c || c.state === 'running') return;
    c.resume().catch((e: unknown) => this.noteError('AudioContext.resume', e));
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
    // a new run restarts the soundtrack from the top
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
    this.stopWatch();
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
      // The tracks are short: they are played as a shuffled playlist (see advanceTrack), not looped one by one.
      el.loop = false;
      el.preload = 'auto';
      el.addEventListener('ended', () => {
        if (this.currentTrack === id && this.musicWanted && this.holds.size === 0) this.advanceTrack();
      });
      el.addEventListener('error', () => {
        const code = el?.error?.code ?? 0;
        this.noteError(`music ${id}`, { name: `MediaError${code}`, message: el?.error?.message ?? '' });
        // MEDIA_ERR_NETWORK (2) is usually transient: reload twice before giving up.  A decode/unsupported error is final.
        const n = (this.failures.get(id) ?? 0) + 1;
        this.failures.set(id, n);
        if (code === 2 && n <= 2 && el) {
          this.note(`music ${id} network error, reload ${n}`);
          setTimeout(() => { el?.load(); this.applyMusic(); }, 600 * n);
          return;
        }
        this.trackAvail[id] = false;
        if (this.currentTrack === id) this.currentTrack = null;
        this.available.music = Object.values(this.trackAvail).some(Boolean);
        this.note(`music ${id} error -> next track / synth fallback`);
        this.applyMusic();
      });
      this.musicEls.set(id, el);
    }
    if (this.ctx && !this.routed.has(el)) {
      try {
        const gain = this.ctx.createGain();
        gain.gain.value = 1;
        this.ctx.createMediaElementSource(el).connect(gain).connect(this.duck);
        this.trackGains.set(id, gain);
        this.routed.add(el);
      } catch {
        /* keep element volume control */
      }
    }
    return el;
  }

  private availableTracks(): MusicTrackId[] {
    return AUDIO_CONFIG.musicTracks.map((t) => t.id).filter((t) => this.trackAvail[t]);
  }

  /** The gameplay soundtrack: a random available track, never the one that played last (when there is a choice). */
  private pickTrack(): MusicTrackId | null {
    const id = this.shuffler.next(this.availableTracks());
    if (id) this.note(`track ${id}`);
    return id;
  }

  /** The track ended: start another one (random, not the same) from its beginning; a single track simply repeats. */
  private advanceTrack(): void {
    const prev = this.currentTrack;
    const next = this.pickTrack();
    if (!next) return;
    this.currentTrack = next;
    for (const [id, el] of this.musicEls) if (id !== next && !el.paused) el.pause();
    const el = this.musicEl(next);
    if (el) {
      el.currentTime = 0;
      el.loop = false;
    }
    this.note(`advance ${prev} -> ${next}`);
    this.applyMusic();
  }

  /** Smooth edges: 0.35 s fade-in at the start and fade-out before the end of every track. */
  static envelope(pos: number, dur: number): number {
    const F = 0.35;
    const fin = Math.min(1, pos / F);
    const fout = Number.isFinite(dur) && dur > 0 ? Math.min(1, Math.max(0, (dur - pos) / F)) : 1;
    return Math.max(0, Math.min(fin, fout));
  }

  private startWatch(): void {
    if (this.musicWatch !== null || typeof window === 'undefined') return;
    this.musicWatch = window.setInterval(() => {
      const id = this.currentTrack;
      const el = id ? this.musicEls.get(id) : undefined;
      if (!id || !el || el.paused) return;
      const g = this.trackGains.get(id);
      if (g && this.ctx) g.gain.setTargetAtTime(AudioManager.envelope(el.currentTime, el.duration), this.ctx.currentTime, 0.04);
    }, 80);
  }

  private stopWatch(): void {
    if (this.musicWatch !== null) {
      clearInterval(this.musicWatch);
      this.musicWatch = null;
    }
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
      this.stopWatch();
      return;
    }
    // The recordings take priority: while availability is still being probed, wait (the probe calls applyMusic again)
    // instead of starting the synth.
    if (USE_SUPPLIED_AUDIO && !this.probeDone) {
      this.synth?.pauseMusic();
      return;
    }
    if (USE_SUPPLIED_AUDIO && this.currentTrack === null) this.currentTrack = this.pickTrack();
    const id = this.currentTrack;
    if (USE_SUPPLIED_AUDIO && id) {
      this.synth?.pauseMusic();
      const el = this.musicEl(id);
      if (el) el.loop = this.availableTracks().length === 1; // a lone track repeats; otherwise the playlist advances
      this.startWatch();
      if (el && el.paused) {
        const token = this.runToken;
        el.play().catch((err: unknown) => {
          if (token !== this.runToken) return;
          this.lastPlayRejection = `${(err as { name?: string })?.name ?? 'Error'}: ${(err as { message?: string })?.message ?? ''}`;
          this.noteError(`music ${id} play()`, err);
          const name = (err as { name?: string })?.name;
          // Autoplay refusal is temporary (the next gesture retries via unlock()).  AbortError = interrupted by pause()/load().
          if (name === 'NotAllowedError' || name === 'AbortError') { this.note(`music play ${name}, will retry`); return; }
          // Anything else: retry a couple of times, then (and only then) drop the file -> synth.
          const n = (this.failures.get(`play-${id}`) ?? 0) + 1;
          this.failures.set(`play-${id}`, n);
          if (n <= 2) { setTimeout(() => { if (token === this.runToken) this.applyMusic(); }, 500 * n); return; }
          this.trackAvail[id] = false;
          this.currentTrack = null;
          this.available.music = Object.values(this.trackAvail).some(Boolean);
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
        // per-recording level (dialogue 90 %, defeat 100 %): a gain node, because element.volume is ignored on iOS
        const gain = this.ctx.createGain();
        gain.gain.value = AUDIO_CONFIG.voices[slot].volume;
        this.ctx.createMediaElementSource(el).connect(gain).connect(this.voiceBus);
        this.voiceGains.set(slot, gain);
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
    // Recordings with no synthesised stand-in (the chicken reaction) are skipped entirely when unavailable:
    // no claim, no ducking, no phantom 0.9 s channel hold.
    if ((cfg as { fallback?: boolean }).fallback === false && !this.hasVoice(slot)) return false;
    const decision = this.arbiter.request(slot, cfg.priority, performance.now(), (cfg as { cooldownMs?: number }).cooldownMs ?? 0);
    if (!decision.allowed) return false;
    if (decision.interrupt) this.stopVoiceClaim(decision.interrupt);
    const claim = decision.claim;
    const token = this.runToken;
    this.note(`voice ${slot}`);

    // The short running reaction never pauses or restarts the soundtrack: it only dips under it (see setDuck).
    if (slot === 'altRun') this.emit('altRunStart', undefined);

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
    this.setDuck(true);
    this.emit('stateChanged', undefined);
    return true;
  }

  /** Lower the music under a spoken/meme clip so the clip stays intelligible. */
  private setDuck(on: boolean): void {
    this.ducked = on;
    // quick dip, smooth (~0.6 s) recovery
    // while a recording speaks the soundtrack sits at LEVELS.duck (15 %) of full scale, whatever the music volume is
    const dipped = Math.min(1, LEVELS.duck / Math.max(0.05, this.prefs.music));
    if (this.ctx) this.duck.gain.setTargetAtTime(on ? dipped : 1, this.ctx.currentTime, on ? 0.04 : 0.2);
  }

  private afterVoice(slot: VoiceSlot): void {
    this.setDuck(false);
    if (this.voiceTimer !== null) {
      clearTimeout(this.voiceTimer);
      this.voiceTimer = null;
    }
    if (slot === 'altRun') {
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
    if (claim.slot === 'altRun') this.emit('altRunEnd', undefined);
  }

  /** Stop whatever recording is playing (restart / respawn / exit). */
  cancelVoice(): void {
    const cur = this.arbiter.active;
    if (cur) {
      this.stopVoiceClaim(cur);
      this.arbiter.clear();
    }
    this.setDuck(false);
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
  /**
   * Choose the defeat recording (out-1 / out-2 / out-3, random, never the same twice in a row) and the matching pose.
   * Returns the animation variant (1|2); the recording is remembered for lifeLost() / defeatHoldMs().
   */
  pickDefeatVariant(): 1 | 2 {
    const avail = { out1: this.hasVoice('out1'), out2: this.hasVoice('out2'), out3: this.hasVoice('out3') };
    const pick = this.defeatPicker.pick(avail);
    this.pendingDefeat = pick.slot;
    this.note(`defeat pick ${pick.slot} pose ${pick.variant}`);
    return pick.variant;
  }

  get defeatClip(): DefeatSlot {
    return this.pendingDefeat;
  }

  lifeLost(_variant?: 1 | 2): void {
    // One defeat clip per defeat: a duplicate event while the 'defeat' hold is still set must not replay it.
    if (this.holds.has('defeat')) { this.note('lifeLost ignored (duplicate)'); return; }
    this.holds.add('defeat');
    this.applyMusic(); // running music stops immediately
    this.playVoice(this.pendingDefeat, 'lifeLost'); // defeat outranks every other recording and cancels a chicken reaction
  }

  /** How long the defeat pose is held: at least the classic 1.5 s, or until the (actual, loaded) defeat clip has finished. */
  defeatHoldMs(_variant?: 1 | 2): number {
    const slot = this.pendingDefeat;
    if (!this.hasVoice(slot)) return 1500;
    const d = this.voiceEls.get(slot)?.duration;
    const ms = d && Number.isFinite(d) ? d * 1000 : AUDIO_CONFIG.clipMs[slot] ?? 1500;
    return Math.min(6200, Math.max(1500, ms + 250));
  }

  /**
   * Chiranjeevi stomped (or mass-mode crushed) a chicken: the funny reaction plays once, ducks the soundtrack and is
   * skipped when another recording of equal or higher priority is speaking.  Returns whether it started.
   */
  enemyDefeated(): boolean {
    if (!this.unlocked || this.holds.has('defeat')) return false;
    return this.playVoice('chickenDefeat', null);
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

  private noteError(where: string, e: unknown): void {
    const err = e as { name?: string; message?: string };
    this.lastError = { where, name: err?.name ?? 'Error', message: err?.message ?? String(e) };
    this.note(`error ${where}: ${this.lastError.name} ${this.lastError.message}`);
    if (import.meta.env?.DEV) console.warn('[audio]', where, e);
  }

  /** Structured per-source status for the dev overlay / tests / real-device bug reports. */
  diagnostics() {
    const el = this.currentTrack ? this.musicEls.get(this.currentTrack) : undefined;
    const cfg = this.currentTrack ? AUDIO_CONFIG.musicTracks.find((t) => t.id === this.currentTrack) : undefined;
    const supplied = USE_SUPPLIED_AUDIO && this.available.music;
    return {
      source: supplied ? 'mp3' : USE_SUPPLIED_AUDIO && !this.probeDone ? 'pending' : 'synth',
      selectedTrack: this.currentTrack,
      url: el?.currentSrc || (cfg ? new URL(base(cfg.src), location.href).href : null),
      probeDone: this.probeDone,
      loadStatus: !el ? (this.probeDone ? 'none' : 'probing') : el.error ? `error:${el.error.code}` : ['empty', 'metadata', 'current', 'future', 'enough'][el.readyState] ?? 'unknown',
      networkState: el?.networkState ?? null,
      playbackStatus: !el ? 'none' : el.paused ? 'paused' : el.ended ? 'ended' : 'playing',
      position: el?.currentTime ?? 0,
      duration: Number.isFinite(el?.duration) ? el?.duration ?? 0 : 0,
      loop: el?.loop ?? null,
      elementVolume: el?.volume ?? null,
      elementMuted: el?.muted ?? null,
      effectiveVolume: this.prefs.muted ? 0 : +(this.prefs.master * this.prefs.music).toFixed(3),
      muted: this.prefs.muted,
      contextState: this.ctx?.state ?? 'none',
      synthFallbackActive: !supplied && (this.probeDone || !USE_SUPPLIED_AUDIO) && this.musicWanted && this.holds.size === 0,
      lastPlayRejection: this.lastPlayRejection,
      lastError: this.lastError,
    };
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
      synthMusic: !(USE_SUPPLIED_AUDIO && (this.available.music || !this.probeDone)) && this.musicWanted && this.holds.size === 0,
      voice: this.arbiter.active?.slot ?? null,
      available: { ...this.available },
      diag: this.diagnostics(),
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

/**
 * Saved preferences must never leave the game inaudible by accident: out-of-range or near-zero volumes (from older
 * builds / manual edits) are restored.  `muted` is an explicit choice and stays (it is shown by the sound icon).
 */
export function sanitizePrefs(p: AudioPrefs): AudioPrefs {
  const vol = (v: unknown, def: number, floor: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(floor, clamp01(v)) : def);
  // Preferences saved by earlier builds still hold the old defaults (master 0.9 / music 0.7 / sfx 0.8): move them to the new mix.
  const legacy = p.master === 0.9 && p.music === 0.7 && p.sfx === 0.8;
  if (legacy) return { muted: p.muted === true, master: LEVELS_DEFAULT.master, music: LEVELS_DEFAULT.music, sfx: LEVELS_DEFAULT.sfx };
  return {
    muted: p.muted === true,
    master: vol(p.master, LEVELS_DEFAULT.master, 0.5),
    music: vol(p.music, LEVELS_DEFAULT.music, 0.25),
    sfx: vol(p.sfx, LEVELS_DEFAULT.sfx, 0.3),
  };
}

const LEVELS_DEFAULT = { master: 1, music: LEVELS.music, sfx: LEVELS.sfx };
