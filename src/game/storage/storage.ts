export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const memory = new Map<string, string>();
const memoryStore: KeyValueStore = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => void memory.set(k, v),
};

/** localStorage wrapper that never throws (private mode / blocked storage falls back to memory). */
export function defaultStore(): KeyValueStore {
  try {
    const ls = globalThis.localStorage;
    const k = '__mp_probe__';
    ls.setItem(k, '1');
    ls.removeItem(k);
    return ls;
  } catch {
    return memoryStore;
  }
}

export interface SaveData {
  bestScore: number;
  bestTimeMs: number | null;
  completed: Record<string, boolean>;
  plays: number;
  bestTickets: number;
}

export interface AudioPrefs {
  muted: boolean;
  master: number;
  music: number;
  sfx: number;
}

export interface ControlPrefs {
  /** 'gesture' is the default touch scheme; 'classic' brings back the on-screen buttons (accessibility option) */
  scheme: 'gesture' | 'classic';
  gestureTutorialSeen: boolean;
}

export const DEFAULT_CONTROLS: ControlPrefs = { scheme: 'gesture', gestureTutorialSeen: false };
export const DEFAULT_SAVE: SaveData = { bestScore: 0, bestTimeMs: null, completed: {}, plays: 0, bestTickets: 0 };
/** Initial mix: soundtrack 40 %, gameplay SFX 55 % (dialogue / defeat levels live in audioConfig LEVELS). */
export const DEFAULT_AUDIO: AudioPrefs = { muted: false, master: 1, music: 0.4, sfx: 0.55 };

const SAVE_KEY = 'megapixels.save.v1';
const AUDIO_KEY = 'megapixels.audio.v1';
const CONTROLS_KEY = 'megapixels.controls.v1';

function readJson<T>(store: KeyValueStore, key: string, fallback: T): T {
  try {
    const raw = store.getItem(key);
    if (!raw) return { ...fallback };
    const parsed = JSON.parse(raw) as Partial<T>;
    return { ...fallback, ...parsed };
  } catch {
    return { ...fallback };
  }
}

export class Persistence {
  constructor(private store: KeyValueStore = defaultStore()) {}

  loadSave(): SaveData {
    return readJson(this.store, SAVE_KEY, DEFAULT_SAVE);
  }

  private writeSave(s: SaveData): void {
    try {
      this.store.setItem(SAVE_KEY, JSON.stringify(s));
    } catch {
      /* storage full / blocked: statistics are best-effort */
    }
  }

  recordPlay(): void {
    const s = this.loadSave();
    s.plays += 1;
    this.writeSave(s);
  }

  /** Records a level completion and returns the stats *before* the update so the UI can show "personal best". */
  recordCompletion(worldId: string, score: number, timeMs: number, tickets: number) {
    const s = this.loadSave();
    const previous = { bestScore: s.bestScore, bestTimeMs: s.bestTimeMs, bestTickets: s.bestTickets };
    s.completed[worldId] = true;
    s.bestScore = Math.max(s.bestScore, score);
    s.bestTickets = Math.max(s.bestTickets, tickets);
    s.bestTimeMs = s.bestTimeMs === null ? timeMs : Math.min(s.bestTimeMs, timeMs);
    this.writeSave(s);
    return {
      previous,
      current: { bestScore: s.bestScore, bestTimeMs: s.bestTimeMs as number, bestTickets: s.bestTickets },
      newBestScore: score > previous.bestScore,
      newBestTime: previous.bestTimeMs === null || timeMs < previous.bestTimeMs,
    };
  }

  recordBestScore(score: number): void {
    const s = this.loadSave();
    if (score > s.bestScore) {
      s.bestScore = score;
      this.writeSave(s);
    }
  }

  loadAudio(): AudioPrefs {
    return readJson(this.store, AUDIO_KEY, DEFAULT_AUDIO);
  }

  saveAudio(p: AudioPrefs): void {
    try {
      this.store.setItem(AUDIO_KEY, JSON.stringify(p));
    } catch {
      /* ignore */
    }
  }

  loadControls(): ControlPrefs {
    const c = readJson(this.store, CONTROLS_KEY, DEFAULT_CONTROLS);
    return { scheme: c.scheme === 'classic' ? 'classic' : 'gesture', gestureTutorialSeen: c.gestureTutorialSeen === true };
  }

  saveControls(patch: Partial<ControlPrefs>): ControlPrefs {
    const next = { ...this.loadControls(), ...patch };
    try {
      this.store.setItem(CONTROLS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
    return next;
  }
}
