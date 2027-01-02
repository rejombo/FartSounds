/**
 * Layer 2: Physics & Grid Contract + Exact Data Contracts
 * Single source of truth for world geometry, speeds, jump arcs, hitboxes,
 * and all data structures passed between generator layers.
 */

export type GameMode = 'cube' | 'ship' | 'ball' | 'ufo' | 'wave';
export type SpeedMultiplier = 0.5 | 1 | 2 | 3 | 4;

export interface BeatEvent {
  timeSec: number;
  beatIndex: number;
  strength: number; // 0..1 (kick/snare/drop intensity)
  isDrop?: boolean;
  isSectionStart?: boolean;
}

export interface AudioAnalysis {
  durationSec: number;
  bpm: number;
  events: BeatEvent[];
}

export interface LevelObject {
  id: string;
  x: number; // world units (grid * tileSize)
  y: number; // world units measured UP from floor (0 = floor)
  type:
    | 'block'
    | 'spike'
    | 'orb_yellow'
    | 'orb_pink'
    | 'pad_yellow'
    | 'portal_mode'
    | 'portal_speed';
  mode?: GameMode;
  speed?: SpeedMultiplier;
  rotation?: number; // degrees (180 = inverted ceiling spike)
}

export interface GeneratedLevel {
  seed: string;
  bpm: number;
  tileSize: number;
  objects: LevelObject[];
  checkpointsX: number[];
}

// --- Extended Internal Layer Contracts (do not break required interfaces above) ---

export type SectionKind = 'intro' | 'verse' | 'buildup' | 'drop' | 'bridge' | 'outro';

export interface EnergySection {
  index: number;
  kind: SectionKind;
  startBeat: number;
  endBeat: number;
  startTimeSec: number;
  endTimeSec: number;
  avgEnergy: number; // 0..1
  mode: GameMode;
  speed: SpeedMultiplier;
}

export interface BeatMap extends AudioAnalysis {
  timeSignature: [number, number];
  beats: BeatEvent[];
  energyCurve: number[]; // sampled per beat, 0..1
  sections: EnergySection[];
}

export interface SpeedSegment {
  timeSec: number;
  x: number;
  speed: SpeedMultiplier;
  pxPerSec: number;
}

export interface PlacedChunk {
  id: string;
  templateId: string;
  mode: GameMode;
  speed: SpeedMultiplier;
  startX: number;
  endX: number;
  startTimeSec: number;
  endTimeSec: number;
  difficulty: number; // 0 = breather, 1 = easy, 2 = medium, 3 = hard
  isBreather: boolean;
  entryMode: GameMode;
  entrySpeed: SpeedMultiplier;
  objects: LevelObject[];
}

export interface AABB {
  left: number;
  right: number;
  bottom: number; // world y (0 = floor)
  top: number; // world y
}

// --- Single Source of Truth Physics & Grid Constants ---

export const TILE_SIZE = 44;
export const PLAYFIELD_TILES = 9;
export const PLAYFIELD_HEIGHT = TILE_SIZE * PLAYFIELD_TILES; // 396 wu
export const PLAYER_SIZE = TILE_SIZE * 0.86; // 37.84 wu

export const SPEED_PX_PER_SEC: Record<SpeedMultiplier, number> = {
  0.5: 264, // 6.0 tiles/s
  1: 352,   // 8.0 tiles/s
  2: 440,   // 10.0 tiles/s
  3: 528,   // 12.0 tiles/s
  4: 616,   // 14.0 tiles/s
};

export const PHYSICS = {
  fixedDt: 1 / 120,
  tileSize: TILE_SIZE,
  playfieldHeight: PLAYFIELD_HEIGHT,
  playerSize: PLAYER_SIZE,

  // Cube
  cubeGravity: 2850,
  cubeJumpVel: 765,
  coyoteTime: 0.095,
  jumpBufferTime: 0.16,
  cubeMaxFallSpeed: 1050,

  // Orbs & Pads
  orbYellowVel: 765,
  orbPinkVel: 590,
  orbRadius: TILE_SIZE * 1.18,
  padYellowVel: 1015,

  // Ship
  shipThrustAccel: 2150,
  shipGravityAccel: 1750,
  shipMaxVy: 460,

  // Ball (gravity flipper)
  ballGravity: 2700,
  ballFlipKick: 140,

  // UFO (mid-air flappy hop)
  ufoGravity: 2050,
  ufoJumpVel: 540,
  ufoMaxFallSpeed: 640,

  // Wave (strict diagonal slope)
  waveSlopeRatio: 0.78, // vy = ±speed * ratio

  // Hitboxes (forgiving GD-style insets)
  playerSolidInset: 5,
  playerHazardInset: 8,
  spikeInsetX: 12,
  spikeHeightRatio: 0.74,
} as const;

/** Exact theoretical cube jump peak height (world units). */
export function maxJumpHeight(vel: number = PHYSICS.cubeJumpVel, gravity: number = PHYSICS.cubeGravity): number {
  return (vel * vel) / (2 * gravity);
}

/** Exact horizontal jump distance on flat ground at given speed (world units). */
export function jumpDistanceWorld(speed: SpeedMultiplier, vel: number = PHYSICS.cubeJumpVel): number {
  const airTime = (2 * vel) / PHYSICS.cubeGravity;
  return airTime * SPEED_PX_PER_SEC[speed];
}

export function getPlayerSolidBox(x: number, y: number): AABB {
  const s = PHYSICS.playerSize;
  const ins = PHYSICS.playerSolidInset;
  return { left: x + ins, right: x + s - ins, bottom: y + 1, top: y + s - ins };
}

export function getPlayerHazardBox(x: number, y: number): AABB {
  const s = PHYSICS.playerSize;
  const ins = PHYSICS.playerHazardInset;
  return { left: x + ins, right: x + s - ins, bottom: y + ins, top: y + s - ins };
}

export function getBlockBox(obj: LevelObject): AABB {
  return {
    left: obj.x,
    right: obj.x + TILE_SIZE,
    bottom: obj.y,
    top: obj.y + TILE_SIZE,
  };
}

export function getSpikeKillbox(obj: LevelObject): AABB {
  const inverted = (obj.rotation ?? 0) === 180;
  const h = TILE_SIZE * PHYSICS.spikeHeightRatio;
  if (inverted) {
    return {
      left: obj.x + PHYSICS.spikeInsetX,
      right: obj.x + TILE_SIZE - PHYSICS.spikeInsetX,
      bottom: obj.y + TILE_SIZE - h,
      top: obj.y + TILE_SIZE,
    };
  }
  return {
    left: obj.x + PHYSICS.spikeInsetX,
    right: obj.x + TILE_SIZE - PHYSICS.spikeInsetX,
    bottom: obj.y,
    top: obj.y + h,
  };
}

export function getPadBox(obj: LevelObject): AABB {
  return {
    left: obj.x + 2,
    right: obj.x + TILE_SIZE - 2,
    bottom: obj.y,
    top: obj.y + TILE_SIZE * 0.42,
  };
}

export function aabbOverlap(a: AABB, b: AABB): boolean {
  return a.left < b.right && a.right > b.left && a.bottom < b.top && a.top > b.bottom;
}

// --- Timeline mapping (100% rhythm-locked across speed changes) ---

export function timeToWorldX(timeSec: number, timeline: SpeedSegment[]): number {
  if (timeline.length === 0) return timeSec * SPEED_PX_PER_SEC[1];
  let seg = timeline[0];
  for (let i = 1; i < timeline.length; i++) {
    if (timeline[i].timeSec <= timeSec) seg = timeline[i];
    else break;
  }
  return seg.x + (timeSec - seg.timeSec) * seg.pxPerSec;
}

export function worldXToTime(x: number, timeline: SpeedSegment[]): number {
  if (timeline.length === 0) return x / SPEED_PX_PER_SEC[1];
  let seg = timeline[0];
  for (let i = 1; i < timeline.length; i++) {
    if (timeline[i].x <= x) seg = timeline[i];
    else break;
  }
  return seg.timeSec + (x - seg.x) / seg.pxPerSec;
}

export function speedAtWorldX(x: number, timeline: SpeedSegment[]): SpeedMultiplier {
  if (timeline.length === 0) return 1;
  let seg = timeline[0];
  for (let i = 1; i < timeline.length; i++) {
    if (timeline[i].x <= x) seg = timeline[i];
    else break;
  }
  return seg.speed;
}

// --- Deterministic Seeded PRNG ---

export function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed: string | number): () => number {
  let s = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
  if (s === 0) s = 0x9e3779b9;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
