/**
 * Layer 3: Pattern Library (Chunks)
 * Pre-validated obstacle templates parameterized by GameMode & SpeedMultiplier.
 * Coordinates are in grid tiles: gx (horizontal tiles from chunk start), gy (vertical tiles up from floor).
 */
import {
  GameMode,
  LevelObject,
  PLAYFIELD_TILES,
  SpeedMultiplier,
  TILE_SIZE,
} from './contracts';

export interface PatternObject {
  gx: number;
  gy: number;
  type: 'block' | 'spike' | 'orb_yellow' | 'orb_pink' | 'pad_yellow';
  rotation?: number;
}

export interface ChunkTemplate {
  id: string;
  mode: GameMode;
  widthTiles: number;
  difficulty: 0 | 1 | 2 | 3; // 0 = safe breather
  minSpeed?: SpeedMultiplier;
  maxSpeed?: SpeedMultiplier;
  isBreather?: boolean;
  objects: PatternObject[];
}

function ceilingSpike(gx: number, topGy: number = PLAYFIELD_TILES - 1): PatternObject {
  return { gx, gy: topGy, type: 'spike', rotation: 180 };
}

function column(gx: number, gyFrom: number, gyTo: number): PatternObject[] {
  const out: PatternObject[] = [];
  for (let y = gyFrom; y <= gyTo; y++) {
    out.push({ gx, gy: y, type: 'block' });
  }
  return out;
}

export const PATTERN_LIBRARY: ChunkTemplate[] = [
  // ======================== SAFE BREATHERS (ALL MODES) ========================
  {
    id: 'breather_cube',
    mode: 'cube',
    widthTiles: 6,
    difficulty: 0,
    isBreather: true,
    objects: [],
  },
  {
    id: 'breather_ship',
    mode: 'ship',
    widthTiles: 6,
    difficulty: 0,
    isBreather: true,
    objects: [],
  },
  {
    id: 'breather_ball',
    mode: 'ball',
    widthTiles: 6,
    difficulty: 0,
    isBreather: true,
    objects: [],
  },
  {
    id: 'breather_ufo',
    mode: 'ufo',
    widthTiles: 6,
    difficulty: 0,
    isBreather: true,
    objects: [],
  },
  {
    id: 'breather_wave',
    mode: 'wave',
    widthTiles: 6,
    difficulty: 0,
    isBreather: true,
    objects: [],
  },

  // ======================== CUBE PATTERNS ========================
  {
    id: 'cube_single_spike',
    mode: 'cube',
    widthTiles: 7,
    difficulty: 1,
    objects: [{ gx: 3, gy: 0, type: 'spike' }],
  },
  {
    id: 'cube_double_spike',
    mode: 'cube',
    widthTiles: 8,
    difficulty: 1,
    minSpeed: 1,
    objects: [
      { gx: 3, gy: 0, type: 'spike' },
      { gx: 4, gy: 0, type: 'spike' },
    ],
  },
  {
    id: 'cube_triple_spike',
    mode: 'cube',
    widthTiles: 10,
    difficulty: 3,
    minSpeed: 2,
    objects: [
      { gx: 3, gy: 0, type: 'spike' },
      { gx: 4, gy: 0, type: 'spike' },
      { gx: 5, gy: 0, type: 'spike' },
    ],
  },
  {
    id: 'cube_step_platform',
    mode: 'cube',
    widthTiles: 10,
    difficulty: 1,
    minSpeed: 1,
    objects: [
      { gx: 2, gy: 0, type: 'block' },
      { gx: 3, gy: 0, type: 'block' },
      { gx: 5, gy: 1, type: 'block' },
      { gx: 6, gy: 1, type: 'block' },
      { gx: 6, gy: 0, type: 'spike' }, // decorative danger under platform
      { gx: 8, gy: 0, type: 'spike' },
    ],
  },
  {
    id: 'cube_pad_vault',
    mode: 'cube',
    widthTiles: 11,
    difficulty: 2,
    objects: [
      { gx: 2, gy: 0, type: 'pad_yellow' },
      { gx: 4, gy: 0, type: 'spike' },
      { gx: 5, gy: 0, type: 'spike' },
      { gx: 6, gy: 0, type: 'spike' },
      { gx: 7, gy: 2, type: 'block' },
      { gx: 8, gy: 2, type: 'block' },
      { gx: 9, gy: 2, type: 'block' },
    ],
  },
  {
    id: 'cube_yellow_orb_hop',
    mode: 'cube',
    widthTiles: 10,
    difficulty: 2,
    objects: [
      { gx: 3, gy: 0, type: 'spike' },
      { gx: 4, gy: 1.5, type: 'orb_yellow' },
      { gx: 5, gy: 0, type: 'spike' },
      { gx: 6, gy: 0, type: 'spike' },
      { gx: 8, gy: 0, type: 'block' },
    ],
  },
  {
    id: 'cube_pink_orb_chain',
    mode: 'cube',
    widthTiles: 11,
    difficulty: 2,
    objects: [
      { gx: 2, gy: 0, type: 'block' },
      { gx: 3, gy: 0, type: 'spike' },
      { gx: 4, gy: 1.8, type: 'orb_pink' },
      { gx: 5, gy: 0, type: 'spike' },
      { gx: 6, gy: 2.2, type: 'orb_yellow' },
      { gx: 7, gy: 0, type: 'spike' },
      { gx: 8, gy: 0, type: 'spike' },
    ],
  },
  {
    id: 'cube_stair_combo',
    mode: 'cube',
    widthTiles: 12,
    difficulty: 2,
    objects: [
      { gx: 2, gy: 0, type: 'block' },
      { gx: 3, gy: 0, type: 'block' },
      { gx: 5, gy: 1, type: 'block' },
      { gx: 6, gy: 1, type: 'block' },
      { gx: 8, gy: 0, type: 'pad_yellow' },
      { gx: 10, gy: 0, type: 'spike' },
    ],
  },
  {
    id: 'cube_orb_drop',
    mode: 'cube',
    widthTiles: 10,
    difficulty: 3,
    objects: [
      { gx: 2, gy: 0, type: 'pad_yellow' },
      { gx: 4, gy: 3.1, type: 'orb_pink' },
      { gx: 4, gy: 0, type: 'spike' },
      { gx: 5, gy: 0, type: 'spike' },
      { gx: 6, gy: 0, type: 'spike' },
      { gx: 7, gy: 0, type: 'spike' },
    ],
  },

  // ======================== SHIP PATTERNS ========================
  {
    id: 'ship_center_gate',
    mode: 'ship',
    widthTiles: 9,
    difficulty: 1,
    objects: [
      ...column(4, 0, 1),
      ...column(4, 7, PLAYFIELD_TILES - 1),
    ],
  },
  {
    id: 'ship_high_gate',
    mode: 'ship',
    widthTiles: 10,
    difficulty: 2,
    objects: [
      ...column(4, 0, 3),
      ceilingSpike(4),
      { gx: 7, gy: 0, type: 'spike' },
    ],
  },
  {
    id: 'ship_low_gate',
    mode: 'ship',
    widthTiles: 10,
    difficulty: 2,
    objects: [
      ...column(4, 5, PLAYFIELD_TILES - 1),
      { gx: 7, gy: 0, type: 'spike' },
    ],
  },
  {
    id: 'ship_slalom',
    mode: 'ship',
    widthTiles: 14,
    difficulty: 3,
    objects: [
      ...column(3, 0, 2),
      ...column(3, 7, PLAYFIELD_TILES - 1),
      ...column(9, 0, 1),
      ...column(9, 6, PLAYFIELD_TILES - 1),
    ],
  },

  // ======================== BALL PATTERNS (GRAVITY FLIP) ========================
  {
    id: 'ball_floor_spike',
    mode: 'ball',
    widthTiles: 9,
    difficulty: 1,
    objects: [
      { gx: 4, gy: 0, type: 'spike' },
      { gx: 5, gy: 0, type: 'spike' },
    ],
  },
  {
    id: 'ball_alt_spikes',
    mode: 'ball',
    widthTiles: 16,
    difficulty: 2,
    maxSpeed: 3,
    objects: [
      { gx: 3, gy: 0, type: 'spike' },
      ceilingSpike(11),
    ],
  },
  {
    id: 'ball_corridor_switch',
    mode: 'ball',
    widthTiles: 17,
    difficulty: 2,
    maxSpeed: 3,
    objects: [
      { gx: 3, gy: 0, type: 'block' },
      { gx: 4, gy: 0, type: 'spike' },
      ceilingSpike(12),
      { gx: 13, gy: PLAYFIELD_TILES - 1, type: 'block' },
    ],
  },

  // ======================== UFO PATTERNS (RHYTHM HOPS) ========================
  {
    id: 'ufo_wide_gate',
    mode: 'ufo',
    widthTiles: 10,
    difficulty: 1,
    objects: [
      ...column(4, 0, 1),
      ...column(4, 7, PLAYFIELD_TILES - 1),
    ],
  },
  {
    id: 'ufo_mid_arch',
    mode: 'ufo',
    widthTiles: 11,
    difficulty: 2,
    objects: [
      ...column(4, 0, 2),
      ...column(4, 7, PLAYFIELD_TILES - 1),
      { gx: 8, gy: 0, type: 'spike' },
    ],
  },
  {
    id: 'ufo_bounce_pair',
    mode: 'ufo',
    widthTiles: 14,
    difficulty: 2,
    objects: [
      ...column(3, 0, 1),
      ...column(3, 6, PLAYFIELD_TILES - 1),
      ...column(9, 0, 2),
      ...column(9, 7, PLAYFIELD_TILES - 1),
    ],
  },

  // ======================== WAVE PATTERNS (DIAGONAL ZIGZAG) ========================
  {
    id: 'wave_tunnel_wide',
    mode: 'wave',
    widthTiles: 12,
    difficulty: 1,
    objects: [
      ...column(5, 0, 1),
      ...column(5, 7, PLAYFIELD_TILES - 1),
    ],
  },
  {
    id: 'wave_diamond',
    mode: 'wave',
    widthTiles: 14,
    difficulty: 2,
    objects: [
      { gx: 5, gy: 4, type: 'block' },
      { gx: 6, gy: 4, type: 'block' },
      { gx: 5, gy: 3, type: 'block' },
      { gx: 6, gy: 3, type: 'block' },
    ],
  },
  {
    id: 'wave_alt_pillars',
    mode: 'wave',
    widthTiles: 16,
    difficulty: 3,
    objects: [
      ...column(4, 0, 2),
      ...column(10, 6, PLAYFIELD_TILES - 1),
    ],
  },
];

export function getBreatherTemplate(mode: GameMode): ChunkTemplate {
  return PATTERN_LIBRARY.find((p) => p.mode === mode && p.isBreather) ?? PATTERN_LIBRARY[0];
}

export function getCandidatesForMode(
  mode: GameMode,
  speed: SpeedMultiplier,
  maxDifficulty: number,
): ChunkTemplate[] {
  return PATTERN_LIBRARY.filter((p) => {
    if (p.mode !== mode || p.isBreather) return false;
    if (p.difficulty > maxDifficulty) return false;
    if (p.minSpeed !== undefined && speed < p.minSpeed) return false;
    if (p.maxSpeed !== undefined && speed > p.maxSpeed) return false;
    return true;
  });
}

export function instantiateTemplate(
  template: ChunkTemplate,
  startX: number,
  idPrefix: string,
): LevelObject[] {
  return template.objects.map((p, idx) => ({
    id: `${idPrefix}_${idx}`,
    x: startX + p.gx * TILE_SIZE,
    y: p.gy * TILE_SIZE,
    type: p.type,
    rotation: p.rotation,
  }));
}
