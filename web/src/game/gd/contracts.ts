/**
 * Layer 2: Physics & Grid Contract + Exact Data Contracts + gmdbuilder-style Schemas
 * Single source of truth for world geometry, speeds, jump arcs, hitboxes,
 * real audio Drop & Beat Map types, and immediate schema autoscan validation.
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

// --- Real Drop & Beat Map Extensions ---

export type SectionKind = 'intro' | 'buildup' | 'drop' | 'breakdown' | 'outro';
export type OnsetBand = 'kick' | 'snare' | 'hi';

export interface OnsetEvent {
  timeSec: number;
  strength: number; // 0..1 normalized
  band: OnsetBand;
}

export interface EnergyWindow {
  startSec: number;
  endSec: number;
  rms: number; // 0..1 normalized
  transientDensity: number; // onsets/sec normalized 0..1
}

export interface DropMarker {
  timeSec: number;
  energyJump: number; // positive delta before -> after
  densityJump: number;
  strength: number; // 0..1
}

export interface EnergySection {
  index: number;
  kind: SectionKind;
  startBeat: number;
  endBeat: number;
  startTimeSec: number;
  endTimeSec: number;
  avgEnergy: number; // 0..1
  transientDensity: number; // 0..1
  mode: GameMode;
  speed: SpeedMultiplier;
}

export interface BeatMap extends AudioAnalysis {
  analysisSource: 'waveform' | 'procedural';
  timeSignature: [number, number];
  beats: BeatEvent[];
  energyCurve: number[]; // sampled per beat, 0..1
  rmsWindows: EnergyWindow[]; // 0.5–2s sliding energy windows
  onsets: OnsetEvent[]; // kick / snare / hi transients
  drops: DropMarker[]; // detected sharp energy + transient jumps
  sections: EnergySection[];
}

export interface SpeedSegment {
  timeSec: number;
  x: number;
  speed: SpeedMultiplier;
  pxPerSec: number;
}

export interface PlacedSection {
  index: number;
  kind: SectionKind;
  mode: GameMode;
  speed: SpeedMultiplier;
  startX: number;
  endX: number;
  startTimeSec: number;
  endTimeSec: number;
  objects: LevelObject[];
}

export interface AABB {
  left: number;
  right: number;
  bottom: number; // world y (0 = floor)
  top: number; // world y
}

// --- Configurable Generator Parameters ---

export interface GeneratorConfig {
  /** Minimum fraction of a jump arc clearance required between ground hazards. */
  minGapArcFactor: number;
  /** Minimum time (s) between consecutive user inputs per mode. */
  minReactionSec: number;
  /** Enable wave/ship/ball/ufo mode switches on buildup/drop/breakdown. */
  allowModeSwitches: boolean;
  /** Max difficulty multiplier (0.7..1.25). */
  intensityScale: number;
  /** Floor safety threshold (gdforge-style orb ground filter, world units). */
  orbFloorSafeMinY: number;
}

export const DEFAULT_GENERATOR_CONFIG: GeneratorConfig = {
  minGapArcFactor: 0.78,
  minReactionSec: 0.24,
  allowModeSwitches: true,
  intensityScale: 1.0,
  orbFloorSafeMinY: 28,
};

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

export const VALID_MODES: readonly GameMode[] = ['cube', 'ship', 'ball', 'ufo', 'wave'];
export const VALID_SPEEDS: readonly SpeedMultiplier[] = [0.5, 1, 2, 3, 4];
export const VALID_OBJECT_TYPES: readonly LevelObject['type'][] = [
  'block',
  'spike',
  'orb_yellow',
  'orb_pink',
  'pad_yellow',
  'portal_mode',
  'portal_speed',
];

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

// --- gmdbuilder-inspired Strict Object Schema Validation ---

export interface SchemaIssue {
  objectId: string;
  reason: string;
}

export function isValidObject(obj: LevelObject): SchemaIssue | null {
  if (!obj.id || typeof obj.id !== 'string') {
    return { objectId: String(obj.id), reason: 'missing_id' };
  }
  if (!Number.isFinite(obj.x) || obj.x < -TILE_SIZE) {
    return { objectId: obj.id, reason: 'invalid_x' };
  }
  if (!Number.isFinite(obj.y) || obj.y < 0 || obj.y > PLAYFIELD_HEIGHT - TILE_SIZE * 0.5) {
    return { objectId: obj.id, reason: 'y_out_of_bounds' };
  }
  if (!VALID_OBJECT_TYPES.includes(obj.type)) {
    return { objectId: obj.id, reason: 'unknown_type' };
  }
  if (obj.type === 'portal_mode' && (!obj.mode || !VALID_MODES.includes(obj.mode))) {
    return { objectId: obj.id, reason: 'invalid_portal_mode' };
  }
  if (obj.type === 'portal_speed' && (!obj.speed || !VALID_SPEEDS.includes(obj.speed))) {
    return { objectId: obj.id, reason: 'invalid_portal_speed' };
  }
  if (obj.rotation !== undefined && (!Number.isFinite(obj.rotation) || (obj.rotation !== 0 && obj.rotation !== 180))) {
    return { objectId: obj.id, reason: 'invalid_rotation' };
  }
  return null;
}

// --- Physics Envelope Helpers ---

/** Exact theoretical cube jump peak height (world units). */
export function maxJumpHeight(vel: number = PHYSICS.cubeJumpVel, gravity: number = PHYSICS.cubeGravity): number {
  return (vel * vel) / (2 * gravity);
}

/** Exact horizontal jump distance on flat ground at given speed (world units). */
export function jumpDistanceWorld(speed: SpeedMultiplier, vel: number = PHYSICS.cubeJumpVel): number {
  const airTime = (2 * vel) / PHYSICS.cubeGravity;
  return airTime * SPEED_PX_PER_SEC[speed];
}

/** Exact minimum spacing between separate ground hazards based on vx and jump arc. */
export function minGroundClearanceX(speed: SpeedMultiplier, arcFactor = 0.78): number {
  return Math.max(TILE_SIZE * 2.2, jumpDistanceWorld(speed) * arcFactor);
}

/** Exact ball vertical flip travel distance at current speed (world units). */
export function ballFlipDistanceX(speed: SpeedMultiplier): number {
  const travelY = PLAYFIELD_HEIGHT - PLAYER_SIZE;
  const flipTime = Math.sqrt((2 * travelY) / PHYSICS.ballGravity);
  return flipTime * SPEED_PX_PER_SEC[speed];
}

/** Exact parabolic time until hitting floor y=0 (from gdforge floor_collision_time). */
export function floorCollisionTime(y0: number, v0: number, gravity: number = PHYSICS.cubeGravity): number | null {
  const a = 0.5 * gravity;
  const b = -v0;
  const c = -y0;
  const disc = b * b - 4 * a * c;
  if (disc < 0 || Math.abs(a) < 1e-12) return null;
  const r = Math.sqrt(disc);
  const t1 = (-b - r) / (2 * a);
  const t2 = (-b + r) / (2 * a);
  const pos = [t1, t2].filter((t) => t > 1e-6);
  return pos.length > 0 ? Math.min(...pos) : null;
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
