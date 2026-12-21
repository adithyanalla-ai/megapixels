/**
 * Audio slots. Every sound the game can play is described here; swapping a file (or adding the missing
 * Waaaaw recording) never touches gameplay code.
 *
 * LEGAL NOTE: the supplied MP3s are a commercial film song and film meme clips.  They are only served when
 * present in /assets/audio (they are git-ignored by default).  When they are absent — or when
 * VITE_USE_SUPPLIED_AUDIO=false — the game plays original synthesised substitutes through the same slots.
 */
export type VoiceSlot = 'altRun' | 'out1' | 'out2' | 'out3' | 'chickenDefeat' | 'waaaaw';
/** Gameplay soundtrack tracks (see `AUDIO_CONFIG.musicTracks`).  `running.mp3` (the old 38 s song) is preserved but not in the mix. */
export type MusicTrackId = 'unq1' | 'unq2';

/**
 * Central priority order for character recordings (highest first):
 *   1 defeat, 2 level complete, 3 Mass Mode, 4 enemy defeat, 5 special reward, 6 running reaction, (7 background soundtrack)
 * One recording at a time: a strictly higher priority interrupts a lower one; defeat may replace defeat.
 */
export type Priority = 'defeat' | 'complete' | 'mass' | 'enemy' | 'reward' | 'reaction';
export const PRIORITY_RANK: Record<Priority, number> = { defeat: 6, complete: 5, mass: 4, enemy: 3, reward: 2, reaction: 1 };

export const USE_SUPPLIED_AUDIO: boolean = (import.meta.env?.VITE_USE_SUPPLIED_AUDIO as string | undefined) !== 'false';

export interface VoiceConfig {
  /** path relative to the site base; null = not supplied (visual + synth chime only) */
  src: string | null;
  priority: Priority;
  /** optional file that is probed at start-up; it is only used when it really exists */
  probe?: boolean;
  cooldownMs?: number;
  /** playback level of this recording (0-1) before the master volume */
  volume: number;
  /** false = no synthesised stand-in when the recording is unavailable (the clip is simply skipped) */
  fallback?: boolean;
}

/** Initial mix (fractions of full scale).  Dialogue and defeat clips are played at their natural speed and pitch. */
export const LEVELS = {
  music: 0.4,
  dialogue: 0.9,
  defeat: 1,
  sfx: 0.55,
  /** absolute level of the soundtrack while a recording speaks */
  duck: 0.15,
} as const;

export const AUDIO_CONFIG = {
  /**
   * Supplied files (normalised names; `npm run audio:copy` maps the original names):
   *   Running unq1.mp3            -> running-unq-1.mp3  (~6.2 s)   background track
   *   Running unq2.mp3            -> running-unq-2.mp3  (~10.7 s)  background track
   *   Runnning-[AudioTrimmer].mp3 -> running-alt.mp3    (~1.1 s)   occasional running reaction
   *   Out 1 / Out 2 [AudioTrimmer]-> out-1.mp3 (1.25 s) / out-2.mp3 (3.11 s)  defeat clips
   *   Out 1(1).mp3                -> out-3.mp3          (~5.5 s)   defeat clip
   *   After Beating chicken.mp3   -> chicken-defeat.mp3 (~6.7 s)   chicken stomp reaction
   *   Running-[AudioTrimmer].mp3  -> running.mp3        (38 s song, PRESERVED but no longer a default track)
   * The recordings are continuous (no silence) clips of 6-11 s, so they are played as a randomised playlist with short
   * fades rather than as one endlessly repeated meme clip.
   */
  musicTracks: [
    { id: 'unq1', src: 'assets/audio/running-unq-1.mp3' },
    { id: 'unq2', src: 'assets/audio/running-unq-2.mp3' },
  ] as Array<{ id: MusicTrackId; src: string }>,
  /** The original soundtrack, kept on disk but excluded from the default selection. */
  legacyMusic: { id: 'running', src: 'assets/audio/running.mp3' },
  /** Clip lengths (ms) used only until the browser reports the real duration; the defeat pause waits for the clip. */
  clipMs: { out1: 1254, out2: 3109, out3: 5538, chickenDefeat: 6713 } as Partial<Record<VoiceSlot, number>>,
  voices: {
    altRun: { src: 'assets/audio/running-alt.mp3', priority: 'reaction', volume: LEVELS.dialogue },
    out1: { src: 'assets/audio/out-1.mp3', priority: 'defeat', volume: LEVELS.defeat },
    out2: { src: 'assets/audio/out-2.mp3', priority: 'defeat', volume: LEVELS.defeat },
    out3: { src: 'assets/audio/out-3.mp3', priority: 'defeat', volume: LEVELS.defeat },
    chickenDefeat: { src: 'assets/audio/chicken-defeat.mp3', priority: 'enemy', volume: LEVELS.dialogue, fallback: false },
    // No Waaaaw recording has been supplied yet. Drop an approved file at public/assets/audio/waaaaw.mp3 and it is
    // picked up automatically (the file is probed; a missing file simply keeps the visual reaction + chime).
    waaaaw: { src: 'assets/audio/waaaaw.mp3', priority: 'reward', probe: true, cooldownMs: 6000, volume: LEVELS.dialogue },
  } satisfies Record<VoiceSlot, VoiceConfig>,
  /** Active-gameplay seconds between the short running reactions (random in this range each time). */
  altRunIntervalSec: [25, 45] as [number, number],
};

/** The defeat recordings, in slot order. */
export const DEFEAT_SLOTS = ['out1', 'out2', 'out3'] as const;
export type DefeatSlot = (typeof DEFEAT_SLOTS)[number];

export type SfxName =
  | 'jump' | 'land' | 'ticket' | 'boxHit' | 'reward' | 'powerup' | 'special' | 'damage' | 'stomp'
  | 'break' | 'drum' | 'checkpoint' | 'tunnel' | 'massStart' | 'massEnd' | 'gameOver' | 'complete'
  | 'lifeLost' | 'oneUp' | 'menu' | 'select' | 'chime' | 'coconut';
