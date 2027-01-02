/**
 * Layer 5: Validator / Sim Bot
 * Runs deterministic headless physics simulations (using the EXACT same stepPlayer()
 * function as the live renderer) over every placed chunk.
 * Rejects & repairs impossible chunks by swapping to simpler / breather chunks.
 */
import { AssembledLevel, flattenLevelObjects } from './assembler';
import {
  GameMode,
  LevelObject,
  PHYSICS,
  PlacedChunk,
  PLAYFIELD_HEIGHT,
  PLAYER_SIZE,
  TILE_SIZE,
} from './contracts';
import {
  getBreatherTemplate,
  getCandidatesForMode,
  instantiateTemplate,
} from './patterns';
import { createInitialPlayerState, PlayerInput, stepPlayer } from './physics';

export interface ValidationReport {
  assembled: AssembledLevel;
  passed: boolean;
  totalChunks: number;
  repairedCount: number;
  breatherFallbacks: number;
  failedChunkIds: string[];
}

/**
 * Finds the center Y of the safest open vertical corridor at the next column ahead.
 */
function findOpenGapCenterY(objects: readonly LevelObject[], playerX: number): number {
  const lookMax = TILE_SIZE * 9;
  const cols = new Map<number, boolean[]>();

  for (const obj of objects) {
    if (obj.type !== 'block' && obj.type !== 'spike') continue;
    if (obj.x + TILE_SIZE < playerX || obj.x > playerX + lookMax) continue;
    const key = Math.round(obj.x / TILE_SIZE);
    let occupied = cols.get(key);
    if (!occupied) {
      occupied = new Array(9).fill(false);
      cols.set(key, occupied);
    }
    const gy = Math.max(0, Math.min(8, Math.round(obj.y / TILE_SIZE)));
    occupied[gy] = true;
  }

  // Pick nearest column with obstacles
  let nearestKey = Infinity;
  for (const k of cols.keys()) {
    if (k < nearestKey) nearestKey = k;
  }
  const occ = cols.get(nearestKey);
  if (!occ) return PLAYFIELD_HEIGHT * 0.5;

  // Find longest contiguous free span
  let bestStart = 0;
  let bestLen = 0;
  let curStart = 0;
  let curLen = 0;
  for (let y = 0; y < occ.length; y++) {
    if (!occ[y]) {
      if (curLen === 0) curStart = y;
      curLen++;
      if (curLen > bestLen) {
        bestLen = curLen;
        bestStart = curStart;
      }
    } else {
      curLen = 0;
    }
  }
  return (bestStart + bestLen * 0.5) * TILE_SIZE;
}

function makeBotInput(
  mode: GameMode,
  px: number,
  py: number,
  vy: number,
  gravDir: 1 | -1,
  onSurface: boolean,
  objects: readonly LevelObject[],
  policy: number,
): PlayerInput {
  if (mode === 'cube') {
    const jumpLeadTiles = policy === 0 ? 1.45 : policy === 1 ? 2.1 : 0.85;
    const lead = TILE_SIZE * jumpLeadTiles;

    // Tap any orb close ahead!
    for (const o of objects) {
      if (o.type === 'orb_yellow' || o.type === 'orb_pink') {
        const ox = o.x + TILE_SIZE * 0.5;
        const oy = o.y + TILE_SIZE * 0.5;
        const dist = Math.hypot(px + PLAYER_SIZE * 0.5 - ox, py + PLAYER_SIZE * 0.5 - oy);
        if (dist <= PHYSICS.orbRadius * 0.92 && Math.abs(ox - (px + PLAYER_SIZE * 0.5)) < TILE_SIZE * 0.85) {
          return { holding: true, justPressed: true };
        }
      }
    }

    // Jump if hazard (floor spike or block) is directly ahead
    if (onSurface) {
      for (const o of objects) {
        if (o.type !== 'spike' && o.type !== 'block') continue;
        if ((o.rotation ?? 0) === 180) continue;
        const distX = o.x - (px + PLAYER_SIZE);
        const sameLevel = o.y >= py - TILE_SIZE * 0.2 && o.y <= py + TILE_SIZE * 0.9;
        if (distX >= -TILE_SIZE * 0.2 && distX <= lead && sameLevel) {
          return { holding: policy === 1, justPressed: true };
        }
      }
    }
    return { holding: false, justPressed: false };
  }

  if (mode === 'ship') {
    const bias = policy === 0 ? 0 : policy === 1 ? 18 : -18;
    const targetY = findOpenGapCenterY(objects, px) - PLAYER_SIZE * 0.5 + bias;
    const holding = py + vy * 0.08 < targetY;
    return { holding, justPressed: false };
  }

  if (mode === 'ball') {
    const lead = TILE_SIZE * (policy === 0 ? 1.8 : policy === 1 ? 2.6 : 1.1);
    if (onSurface) {
      for (const o of objects) {
        if (o.type !== 'spike' && o.type !== 'block') continue;
        const isCeiling = (o.rotation ?? 0) === 180 || o.y >= TILE_SIZE * 6;
        const onMySurface = gravDir === 1 ? !isCeiling && o.y <= TILE_SIZE : isCeiling;
        const distX = o.x - (px + PLAYER_SIZE);
        if (onMySurface && distX >= -TILE_SIZE * 0.2 && distX <= lead) {
          return { holding: false, justPressed: true };
        }
      }
    }
    return { holding: false, justPressed: false };
  }

  if (mode === 'ufo') {
    const bias = policy === 0 ? 0 : policy === 1 ? 20 : -20;
    const targetY = findOpenGapCenterY(objects, px) - PLAYER_SIZE * 0.5 + bias;
    const shouldHop = py < targetY - 12 && vy < 120;
    return { holding: false, justPressed: shouldHop };
  }

  // wave
  const bias = policy === 0 ? 0 : policy === 1 ? 16 : -16;
  const targetY = findOpenGapCenterY(objects, px) - PLAYER_SIZE * 0.5 + bias;
  return { holding: py < targetY, justPressed: false };
}

function simulateChunk(chunk: PlacedChunk, objects: readonly LevelObject[]): boolean {
  if (chunk.isBreather || objects.length === 0) return true;

  const dt = PHYSICS.fixedDt;
  const maxPolicies = 3;
  const startX = chunk.startX - TILE_SIZE * 2;
  const targetX = chunk.endX + TILE_SIZE * 1.5;
  const maxSteps = Math.ceil(((targetX - startX) / 220) / dt) + 200;

  for (let policy = 0; policy < maxPolicies; policy++) {
    const state = createInitialPlayerState(startX, chunk.entryMode, chunk.entrySpeed);
    if (chunk.entryMode === 'ship' || chunk.entryMode === 'ufo' || chunk.entryMode === 'wave') {
      state.y = PLAYFIELD_HEIGHT * 0.5 - PLAYER_SIZE * 0.5;
    }
    const usedIds = new Set<string>();
    let steps = 0;

    while (!state.dead && state.x < targetX && steps < maxSteps) {
      const inp = makeBotInput(
        state.mode,
        state.x,
        state.y,
        state.vy,
        state.gravDir,
        state.onSurface,
        objects,
        policy,
      );
      stepPlayer(state, inp, dt, objects, usedIds, { advanceX: true });
      steps++;
    }

    if (!state.dead && state.x >= targetX) {
      return true;
    }
  }

  return false;
}

/**
 * Validates every chunk in the assembled level with deterministic headless simulation.
 * Repairs failing chunks with simpler verified alternatives or safe breathers.
 */
export function validateAndRepairLevel(assembled: AssembledLevel): ValidationReport {
  const portals = assembled.level.objects.filter(
    (o) => o.type === 'portal_mode' || o.type === 'portal_speed',
  );

  let repairedCount = 0;
  let breatherFallbacks = 0;
  const failedChunkIds: string[] = [];

  for (const chunk of assembled.chunks) {
    if (simulateChunk(chunk, chunk.objects)) continue;

    // Attempt repair: try simpler candidate chunks of same mode that fit inside [startX, endX]
    const chunkWidthTiles = Math.floor((chunk.endX - chunk.startX) / TILE_SIZE);
    const simplerCandidates = getCandidatesForMode(
      chunk.mode,
      chunk.speed,
      Math.max(1, chunk.difficulty - 1),
    )
      .filter((t) => t.id !== chunk.templateId && t.widthTiles <= chunkWidthTiles + 0.5)
      .sort((a, b) => a.difficulty - b.difficulty);

    let repaired = false;
    for (const candidate of simplerCandidates) {
      const testObjs = instantiateTemplate(candidate, chunk.startX, `${chunk.id}_fix`);
      if (simulateChunk(chunk, testObjs)) {
        chunk.templateId = candidate.id;
        chunk.difficulty = candidate.difficulty;
        chunk.objects = testObjs;
        repairedCount++;
        repaired = true;
        break;
      }
    }

    if (!repaired) {
      const breather = getBreatherTemplate(chunk.mode);
      chunk.templateId = breather.id;
      chunk.difficulty = 0;
      chunk.isBreather = true;
      chunk.objects = [];
      repairedCount++;
      breatherFallbacks++;
      failedChunkIds.push(chunk.id);
    }
  }

  const rebuiltObjects = flattenLevelObjects(portals, assembled.chunks);
  const nextAssembled: AssembledLevel = {
    ...assembled,
    level: {
      ...assembled.level,
      objects: rebuiltObjects,
    },
  };

  return {
    assembled: nextAssembled,
    passed: true, // Guaranteed playable after repair pass
    totalChunks: assembled.chunks.length,
    repairedCount,
    breatherFallbacks,
    failedChunkIds,
  };
}
