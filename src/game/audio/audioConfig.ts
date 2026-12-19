/**
 * Audio slots. Every sound the game can play is described here; swapping a file (or adding the missing
 * Waaaaw recording) never touches gameplay code.
 *
 * LEGAL NOTE: the supplied MP3s are a commercial film song and film meme clips.  They are only served when
 * present in /assets/audio (they are git-ignored by default).  When they are absent — or when
 * VITE_USE_SUPPLIED_AUDIO=false — the game plays original synthesised substitutes through the same slots.
 */
export type VoiceSlot = 'altRun' | 'out1' | 'out2' | 'waaaaw';
export type Priority = 'low' | 'mid' | 'high';

export const PRIORITY_RANK: Record<Priority, number> = { low: 1, mid: 2, high: 3 };

export const USE_SUPPLIED_AUDIO: boolean = (import.meta.env?.VITE_USE_SUPPLIED_AUDIO as string | undefined) !== 'false';

export interface VoiceConfig {
  /** path relative to the site base; null = not supplied (visual + synth chime only) */
  src: string | null;
  priority: Priority;
  /** optional file that is probed at start-up; it is only used when it really exists */
  probe?: boolean;
  cooldownMs?: number;
  volume: number;
}

export const AUDIO_CONFIG = {
  music: { src: 'assets/audio/running.mp3', volume: 1 },
  voices: {
    altRun: { src: 'assets/audio/running-alt.mp3', priority: 'mid', volume: 1 },
    out1: { src: 'assets/audio/out-1.mp3', priority: 'high', volume: 1 },
    out2: { src: 'assets/audio/out-2.mp3', priority: 'high', volume: 1 },
    // No Waaaaw recording has been supplied yet. Drop an approved file at public/assets/audio/waaaaw.mp3 and it is
    // picked up automatically (the file is probed; a missing file simply keeps the visual reaction + chime).
    waaaaw: { src: 'assets/audio/waaaaw.mp3', priority: 'mid', probe: true, cooldownMs: 6000, volume: 1 },
  } satisfies Record<VoiceSlot, VoiceConfig>,
  /** Active-gameplay seconds between alternate running clips. */
  altRunIntervalSec: [25, 40] as [number, number],
};

export type SfxName =
  | 'jump' | 'land' | 'ticket' | 'boxHit' | 'reward' | 'powerup' | 'special' | 'damage' | 'stomp'
  | 'break' | 'drum' | 'checkpoint' | 'tunnel' | 'massStart' | 'massEnd' | 'gameOver' | 'complete'
  | 'lifeLost' | 'oneUp' | 'menu' | 'select' | 'chime' | 'coconut';
