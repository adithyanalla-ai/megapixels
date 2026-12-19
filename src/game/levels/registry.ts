import type { LevelData } from './types';
import { world11 } from './world1-1';

/**
 * Level registry.  Future levels (World 1-2, ...) are added here with their own LevelData and assets; the
 * engine only ever receives a LevelData object.  Only levels flagged `playable` are exposed in the UI.
 */
export interface LevelEntry {
  data: LevelData;
  playable: boolean;
}

export const LEVELS: Record<string, LevelEntry> = {
  '1-1': { data: world11, playable: true },
};

export function getLevel(id: string): LevelData {
  const e = LEVELS[id];
  if (!e || !e.playable) throw new Error(`Level ${id} is not available`);
  return e.data;
}

export function playableLevels(): LevelData[] {
  return Object.values(LEVELS).filter((l) => l.playable).map((l) => l.data);
}
