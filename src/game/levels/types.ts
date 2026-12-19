export type RewardType = 'ticket' | 'reel' | 'heart' | 'chai' | 'life' | 'mass' | 'gift';
export type PlatformKind =
  | 'wood_small' | 'wood_med' | 'wood_long'
  | 'grass_small' | 'grass_med' | 'grass_long'
  | 'roof_med' | 'roof_long' | 'ornate';

export interface GroundSeg { x: number; w: number }
/** `y` is the walkable top surface. `x` is the centre. */
export interface PlatformData { id: string; kind: PlatformKind; x: number; y: number }
export interface MoverData { id: string; kind: PlatformKind; x1: number; x2: number; y: number; speed: number }
/** Boxes and clay blocks are positioned by their centre. */
export interface BoxData { id: string; x: number; y: number; reward: RewardType; hidden?: boolean }
export interface ClayData { id: string; x: number; y: number; reveal?: RewardType }
export interface TicketData { id: string; x: number; y: number }
export interface ChickenData { id: string; x: number; minX: number; maxX: number; speed?: number }
export interface CoconutData { id: string; triggerX: number; spawnX: number; speed: number }
export interface DrumData { id: string; x: number }
export interface PickupData { id: string; type: Exclude<RewardType, 'ticket' | 'gift'>; x: number; y: number }
export interface SignData { x: number; text: string; wide?: boolean }
export interface SectionData { id: string; name: string; from: number; to: number }

export interface BonusRoomData {
  originX: number;
  width: number;
  tickets: TicketData[];
  pickups: PickupData[];
  platforms: PlatformData[];
  exitX: number;
  spawnX: number;
}

export interface LevelData {
  id: string;
  name: string;
  subtitle: string;
  width: number;
  groundY: number;
  spawn: { x: number };
  sections: SectionData[];
  ground: GroundSeg[];
  platforms: PlatformData[];
  movers: MoverData[];
  boxes: BoxData[];
  clay: ClayData[];
  tickets: TicketData[];
  chickens: ChickenData[];
  coconuts: CoconutData[];
  drums: DrumData[];
  pickups: PickupData[];
  signs: SignData[];
  tunnel: { id: string; x: number };
  checkpoint: { x: number };
  goal: { x: number };
  bonus: BonusRoomData;
  /** beneficial-only pool for mystery gifts (never harmful) */
  giftPool: Array<'reel' | 'chai' | 'heart' | 'tickets'>;
  seed: number;
}
