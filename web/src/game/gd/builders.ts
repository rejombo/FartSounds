/**
 * Layer 3: Configurable Physics-Bound Pattern Builders
 * Replaces random object placement with deterministic builders parameterized by:
 *   - current vx (SPEED_PX_PER_SEC[speed])
 *   - jump arc physics (jumpDistanceWorld, maxJumpHeight, ballFlipDistanceX)
 *   - section role (intro | breakdown | buildup | drop | outro)
 *   - real onset band (kick | snare | hi) and strength (0..1)
 *
 * Includes gdforge-style orb ground filter & wave diagonal corridor math.
 */
import {
  ballFlipDistanceX,
  GameMode,
  GeneratorConfig,
  jumpDistanceWorld,
  LevelObject,
  maxJumpHeight,
  OnsetBand,
  PLAYFIELD_HEIGHT,
  PLAYFIELD_TILES,
  SectionKind,
  SPEED_PX_PER_SEC,
  SpeedMultiplier,
  TILE_SIZE,
} from './contracts';

export interface BuildContext {
  idPrefix: string;
  anchorX: number;
  maxEndX: number;
  speed: SpeedMultiplier;
  vx: number;
  mode: GameMode;
  sectionKind: SectionKind;
  band: OnsetBand;
  strength: number; // 0..1
  config: GeneratorConfig;
  rng: () => number;
}

export interface BuiltPattern {
  name: string;
  objects: LevelObject[];
  endX: number; // guaranteed safe exit X (already includes landing recovery!)
}

function makeObj(
  idPrefix: string,
  idx: number,
  x: number,
  y: number,
  type: LevelObject['type'],
  extra?: Partial<LevelObject>,
): LevelObject {
  return {
    id: `${idPrefix}_${idx}`,
    x: Math.round(x),
    y: Math.max(0, Math.min(PLAYFIELD_HEIGHT - TILE_SIZE, Math.round(y))),
    type,
    ...extra,
  };
}

function buildGateColumn(
  idPrefix: string,
  startIdx: number,
  x: number,
  gapCenterTile: number,
  gapHeightTiles: number,
): { objects: LevelObject[]; nextIdx: number } {
  const objects: LevelObject[] = [];
  let idx = startIdx;
  const lo = Math.max(0, Math.round(gapCenterTile - gapHeightTiles * 0.5));
  const hi = Math.min(PLAYFIELD_TILES, Math.round(gapCenterTile + gapHeightTiles * 0.5));
  for (let gy = 0; gy < PLAYFIELD_TILES; gy++) {
    if (gy < lo || gy >= hi) {
      objects.push(makeObj(idPrefix, idx++, x, gy * TILE_SIZE, 'block'));
    }
  }
  return { objects, nextIdx: idx };
}

// ========================= CUBE BUILDERS =========================

export function buildReadableSingleJump(ctx: BuildContext): BuiltPattern {
  const arc = jumpDistanceWorld(ctx.speed);
  const recovery = Math.max(TILE_SIZE * 2.2, arc * 0.72);
  return {
    name: 'cube_single_jump',
    objects: [makeObj(ctx.idPrefix, 0, ctx.anchorX, 0, 'spike')],
    endX: ctx.anchorX + TILE_SIZE + recovery,
  };
}

export function buildSoftSteps(ctx: BuildContext): BuiltPattern {
  const arc = jumpDistanceWorld(ctx.speed);
  const stepGap = Math.max(TILE_SIZE * 2.2, Math.min(TILE_SIZE * 3.2, arc * 0.68));
  const x1 = ctx.anchorX;
  const x2 = x1 + stepGap;
  const objects = [
    makeObj(ctx.idPrefix, 0, x1, 0, 'block'),
    makeObj(ctx.idPrefix, 1, x1 + TILE_SIZE, 0, 'block'),
    makeObj(ctx.idPrefix, 2, x2, TILE_SIZE, 'block'),
    makeObj(ctx.idPrefix, 3, x2 + TILE_SIZE, TILE_SIZE, 'block'),
  ];
  return {
    name: 'cube_soft_steps',
    objects,
    endX: x2 + TILE_SIZE * 2 + arc * 0.75,
  };
}

export function buildGentlePadChain(ctx: BuildContext): BuiltPattern {
  const padArc = jumpDistanceWorld(ctx.speed, 1015); // exact pad arc!
  const x0 = ctx.anchorX;
  const objects = [
    makeObj(ctx.idPrefix, 0, x0, 0, 'pad_yellow'),
    makeObj(ctx.idPrefix, 1, x0 + TILE_SIZE * 2.1, 0, 'spike'),
  ];
  if (padArc > TILE_SIZE * 4.5) {
    objects.push(makeObj(ctx.idPrefix, 2, x0 + TILE_SIZE * 3.1, 0, 'spike'));
  }
  return {
    name: 'cube_gentle_pad',
    objects,
    endX: x0 + Math.max(TILE_SIZE * 5.2, padArc * 0.92),
  };
}

export function buildKickSnareCombo(ctx: BuildContext): BuiltPattern {
  const arc = jumpDistanceWorld(ctx.speed);
  const x0 = ctx.anchorX;
  // Triple spike only when physics arc strictly clears it (vx high enough!)
  const maxSafeSpikes = arc >= TILE_SIZE * 4.9 ? 3 : arc >= TILE_SIZE * 3.5 ? 2 : 1;
  const count =
    ctx.band === 'kick' && ctx.strength > 0.72
      ? maxSafeSpikes
      : Math.min(2, maxSafeSpikes);
  const objects: LevelObject[] = [];
  for (let i = 0; i < count; i++) {
    objects.push(makeObj(ctx.idPrefix, i, x0 + i * TILE_SIZE, 0, 'spike'));
  }
  return {
    name: count === 3 ? 'cube_triple_kick' : count === 2 ? 'cube_double_snare' : 'cube_single_jump',
    objects,
    endX: x0 + count * TILE_SIZE + Math.max(TILE_SIZE * 2.2, arc * 0.8),
  };
}

export function buildAscendingPlatformClimb(ctx: BuildContext): BuiltPattern {
  const arc = jumpDistanceWorld(ctx.speed);
  const hMax = maxJumpHeight();
  const safeRiseTiles = Math.max(1, Math.floor((hMax * 0.78) / TILE_SIZE));
  const stepGap = Math.max(TILE_SIZE * 2.0, arc * 0.56);

  const x0 = ctx.anchorX;
  const x1 = x0 + stepGap;
  const x2 = x1 + stepGap;
  const y1 = Math.min(safeRiseTiles, 1) * TILE_SIZE;
  const y2 = Math.min(safeRiseTiles * 2, 2) * TILE_SIZE;

  const objects: LevelObject[] = [
    makeObj(ctx.idPrefix, 0, x0, 0, 'block'),
    makeObj(ctx.idPrefix, 1, x0 + TILE_SIZE, 0, 'block'),
    makeObj(ctx.idPrefix, 2, x1, y1, 'block'),
    makeObj(ctx.idPrefix, 3, x1 + TILE_SIZE, y1, 'block'),
    makeObj(ctx.idPrefix, 4, x2, y2, 'block'),
    makeObj(ctx.idPrefix, 5, x2 + TILE_SIZE, y2, 'block'),
  ];
  // Decorative floor danger safely under the elevated tier
  if (y2 >= TILE_SIZE * 2) {
    objects.push(makeObj(ctx.idPrefix, 6, x2, 0, 'spike'));
  }
  return {
    name: 'cube_buildup_climb',
    objects,
    endX: x2 + TILE_SIZE * 2 + arc * 0.82,
  };
}

export function buildMidAirOrbChain(ctx: BuildContext): BuiltPattern {
  const arc = jumpDistanceWorld(ctx.speed);
  const orbY = Math.max(ctx.config.orbFloorSafeMinY + TILE_SIZE, TILE_SIZE * 1.55);
  const x0 = ctx.anchorX;
  const objects: LevelObject[] = [
    makeObj(ctx.idPrefix, 0, x0, 0, 'spike'),
    makeObj(
      ctx.idPrefix,
      1,
      x0 + Math.min(TILE_SIZE * 1.55, arc * 0.36),
      orbY,
      ctx.band === 'snare' ? 'orb_pink' : 'orb_yellow',
    ),
    makeObj(ctx.idPrefix, 2, x0 + TILE_SIZE * 2.2, 0, 'spike'),
  ];

  // Double orb extension on high-energy drops if room allows
  const chainEnd = x0 + TILE_SIZE * 4.4;
  if (ctx.sectionKind === 'drop' && ctx.strength > 0.78 && chainEnd + arc * 0.9 < ctx.maxEndX) {
    objects.push(makeObj(ctx.idPrefix, 3, x0 + TILE_SIZE * 3.2, 0, 'spike'));
    objects.push(makeObj(ctx.idPrefix, 4, x0 + TILE_SIZE * 3.6, TILE_SIZE * 2.1, 'orb_yellow'));
    objects.push(makeObj(ctx.idPrefix, 5, x0 + TILE_SIZE * 4.6, 0, 'spike'));
    return {
      name: 'cube_drop_orb_chain',
      objects,
      endX: x0 + TILE_SIZE * 5.6 + arc * 0.8,
    };
  }

  return {
    name: 'cube_orb_hop',
    objects,
    endX: x0 + TILE_SIZE * 3.2 + arc * 0.8,
  };
}

export function buildPadTierTransition(ctx: BuildContext): BuiltPattern {
  const padArc = jumpDistanceWorld(ctx.speed, 1015);
  const x0 = ctx.anchorX;
  const platX = x0 + Math.max(TILE_SIZE * 3.8, padArc * 0.62);
  const platY = TILE_SIZE * 2; // safe reachable upper tier from yellow pad!
  const objects: LevelObject[] = [
    makeObj(ctx.idPrefix, 0, x0, 0, 'pad_yellow'),
    makeObj(ctx.idPrefix, 1, x0 + TILE_SIZE * 1.9, 0, 'spike'),
    makeObj(ctx.idPrefix, 2, x0 + TILE_SIZE * 2.9, 0, 'spike'),
    makeObj(ctx.idPrefix, 3, platX, platY, 'block'),
    makeObj(ctx.idPrefix, 4, platX + TILE_SIZE, platY, 'block'),
    makeObj(ctx.idPrefix, 5, platX + TILE_SIZE * 2, platY, 'block'),
  ];
  return {
    name: 'cube_pad_upper_tier',
    objects,
    endX: platX + TILE_SIZE * 3 + jumpDistanceWorld(ctx.speed) * 0.85,
  };
}

// ========================= SHIP BUILDERS =========================

export function buildShipCorridorGate(ctx: BuildContext): BuiltPattern {
  const gapTiles = ctx.sectionKind === 'drop' ? 4 : 5;
  const centerTile = 3 + Math.round(ctx.rng() * 3); // 3..6
  const { objects } = buildGateColumn(ctx.idPrefix, 0, ctx.anchorX, centerTile, gapTiles);
  const minGapX = Math.max(TILE_SIZE * 5.5, ctx.vx * 0.72);
  return {
    name: 'ship_corridor_gate',
    objects,
    endX: ctx.anchorX + minGapX,
  };
}

export function buildShipSlalomCorridor(ctx: BuildContext): BuiltPattern {
  const spacing = Math.max(TILE_SIZE * 5.8, ctx.vx * 0.68);
  const c1 = 3.2;
  const c2 = 6.0;
  const gapTiles = ctx.strength > 0.78 ? 4 : 5;
  const g1 = buildGateColumn(ctx.idPrefix, 0, ctx.anchorX, c1, gapTiles);
  const g2 = buildGateColumn(ctx.idPrefix, g1.nextIdx, ctx.anchorX + spacing, c2, gapTiles);
  return {
    name: 'ship_slalom',
    objects: [...g1.objects, ...g2.objects],
    endX: ctx.anchorX + spacing + Math.max(TILE_SIZE * 5.5, ctx.vx * 0.65),
  };
}

// ========================= WAVE BUILDERS (gdforge-style corridor) =========================

export function buildWaveZigzagCorridor(ctx: BuildContext): BuiltPattern {
  // Diagonal wave vy/vx = 0.78 => moving 3 tiles vertically takes 3/0.78 ≈ 3.85 tiles horizontally
  const gapTiles = ctx.sectionKind === 'drop' ? 4 : 5;
  const spacing = Math.max(TILE_SIZE * 6.0, (2.6 / 0.78) * TILE_SIZE + ctx.vx * 0.28);
  const centerA = ctx.rng() < 0.5 ? 3.2 : 5.8;
  const centerB = centerA < 4.5 ? 5.8 : 3.2;

  const g1 = buildGateColumn(ctx.idPrefix, 0, ctx.anchorX, centerA, gapTiles);
  if (ctx.anchorX + spacing + TILE_SIZE * 4 < ctx.maxEndX && ctx.sectionKind === 'drop') {
    const g2 = buildGateColumn(ctx.idPrefix, g1.nextIdx, ctx.anchorX + spacing, centerB, gapTiles);
    return {
      name: 'wave_zigzag',
      objects: [...g1.objects, ...g2.objects],
      endX: ctx.anchorX + spacing + Math.max(TILE_SIZE * 5.2, spacing * 0.8),
    };
  }
  return {
    name: 'wave_gate',
    objects: g1.objects,
    endX: ctx.anchorX + Math.max(TILE_SIZE * 5.5, spacing * 0.85),
  };
}

// ========================= BALL BUILDERS (gravity flip safety) =========================

export function buildBallSwitchCorridor(ctx: BuildContext): BuiltPattern {
  const flipX = ballFlipDistanceX(ctx.speed);
  // Guarantee player can physically flip from floor to ceiling & clear the next spike!
  const safeGap = Math.max(TILE_SIZE * 6.2, flipX * 1.18);
  const x0 = ctx.anchorX;
  const objects: LevelObject[] = [makeObj(ctx.idPrefix, 0, x0, 0, 'spike')];
  if (x0 + safeGap + TILE_SIZE * 4 < ctx.maxEndX) {
    objects.push(
      makeObj(ctx.idPrefix, 1, x0 + safeGap, (PLAYFIELD_TILES - 1) * TILE_SIZE, 'spike', {
        rotation: 180,
      }),
    );
    return {
      name: 'ball_gravity_switch',
      objects,
      endX: x0 + safeGap + Math.max(TILE_SIZE * 5.5, flipX * 1.05),
    };
  }
  return {
    name: 'ball_floor_spike',
    objects,
    endX: x0 + safeGap,
  };
}

// ========================= UFO BUILDERS =========================

export function buildUfoStepGate(ctx: BuildContext): BuiltPattern {
  const gapTiles = ctx.sectionKind === 'drop' ? 4 : 5;
  const center = 3.5 + Math.round(ctx.rng() * 2.5);
  const { objects } = buildGateColumn(ctx.idPrefix, 0, ctx.anchorX, center, gapTiles);
  const spacing = Math.max(TILE_SIZE * 5.6, ctx.vx * 0.68);
  return {
    name: 'ufo_rhythm_gate',
    objects,
    endX: ctx.anchorX + spacing,
  };
}

// ========================= DISPATCHER =========================

export function buildPatternForAnchor(ctx: BuildContext): BuiltPattern {
  if (ctx.mode === 'ship') {
    return ctx.sectionKind === 'drop' && ctx.strength > 0.72 && ctx.maxEndX - ctx.anchorX > TILE_SIZE * 14
      ? buildShipSlalomCorridor(ctx)
      : buildShipCorridorGate(ctx);
  }
  if (ctx.mode === 'wave') {
    return buildWaveZigzagCorridor(ctx);
  }
  if (ctx.mode === 'ball') {
    return buildBallSwitchCorridor(ctx);
  }
  if (ctx.mode === 'ufo') {
    return buildUfoStepGate(ctx);
  }

  // CUBE: strictly bound to sectionKind + onset band!
  if (ctx.sectionKind === 'intro' || ctx.sectionKind === 'outro' || ctx.sectionKind === 'breakdown') {
    const r = ctx.rng();
    if (r < 0.45) return buildReadableSingleJump(ctx);
    if (r < 0.78) return buildSoftSteps(ctx);
    return buildGentlePadChain(ctx);
  }

  if (ctx.sectionKind === 'buildup') {
    const r = ctx.rng();
    if (r < 0.42) return buildAscendingPlatformClimb(ctx);
    if (r < 0.72) return buildKickSnareCombo(ctx);
    return buildMidAirOrbChain(ctx);
  }

  // DROP: dense kick/snare combos, mid-air orbs, pads transitioning to upper tier!
  if (ctx.band === 'snare') {
    return ctx.rng() < 0.65 ? buildMidAirOrbChain(ctx) : buildKickSnareCombo(ctx);
  }
  const r = ctx.rng();
  if (r < 0.42) return buildKickSnareCombo(ctx);
  if (r < 0.72) return buildPadTierTransition(ctx);
  return buildMidAirOrbChain(ctx);
}

/** Convenience helper to verify vx is always bound cleanly to SpeedMultiplier. */
export function getSpeedVx(speed: SpeedMultiplier): number {
  return SPEED_PX_PER_SEC[speed];
}
