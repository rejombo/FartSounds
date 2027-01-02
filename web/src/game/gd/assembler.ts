/**
 * Layer 4: Assembler & Rhythm Mapper
 * Places mode/speed portals strictly on section/drop beat anchors,
 * snaps chunks onto BeatEvent anchors, inserts safe breathers between hard segments,
 * and computes checkpointsX[] + monotonic speed timeline.
 */
import {
  BeatMap,
  createRng,
  GameMode,
  GeneratedLevel,
  LevelObject,
  PlacedChunk,
  PLAYFIELD_HEIGHT,
  SPEED_PX_PER_SEC,
  SpeedMultiplier,
  SpeedSegment,
  TILE_SIZE,
  timeToWorldX,
} from './contracts';
import {
  getBreatherTemplate,
  getCandidatesForMode,
  instantiateTemplate,
} from './patterns';

export interface AssembledLevel {
  level: GeneratedLevel;
  chunks: PlacedChunk[];
  timeline: SpeedSegment[];
  endX: number;
}

export function flattenLevelObjects(
  portals: LevelObject[],
  chunks: PlacedChunk[],
): LevelObject[] {
  const all: LevelObject[] = [...portals];
  for (const ch of chunks) {
    for (const o of ch.objects) {
      all.push(o);
    }
  }
  all.sort((a, b) => a.x - b.x || a.y - b.y);
  return all;
}

export function assembleLevel(seed: string, beatMap: BeatMap): AssembledLevel {
  const rng = createRng(`${seed}:assemble`);
  const chunks: PlacedChunk[] = [];
  const portals: LevelObject[] = [];
  const checkpointsX: number[] = [];

  // 1) Build exact monotonic speed timeline from section anchors
  const timeline: SpeedSegment[] = [
    {
      timeSec: 0,
      x: 0,
      speed: beatMap.sections[0]?.speed ?? 1,
      pxPerSec: SPEED_PX_PER_SEC[beatMap.sections[0]?.speed ?? 1],
    },
  ];

  let curSpeed: SpeedMultiplier = timeline[0].speed;
  let curMode: GameMode = 'cube';

  for (let i = 1; i < beatMap.sections.length; i++) {
    const sec = beatMap.sections[i];
    const t = sec.startTimeSec;
    const prev = timeline[timeline.length - 1];
    const anchorX = prev.x + (t - prev.timeSec) * prev.pxPerSec;

    if (sec.speed !== curSpeed) {
      timeline.push({
        timeSec: t,
        x: anchorX,
        speed: sec.speed,
        pxPerSec: SPEED_PX_PER_SEC[sec.speed],
      });
      portals.push({
        id: `portal_speed_${sec.index}`,
        x: anchorX,
        y: 0,
        type: 'portal_speed',
        speed: sec.speed,
      });
      curSpeed = sec.speed;
    }

    if (sec.mode !== curMode) {
      portals.push({
        id: `portal_mode_${sec.index}`,
        x: anchorX + (sec.speed !== prev.speed ? TILE_SIZE * 1.4 : 0),
        y: 0,
        type: 'portal_mode',
        mode: sec.mode,
      });
      curMode = sec.mode;
    }

    // Place a checkpoint on every section transition (safe breather follows!)
    if (anchorX > TILE_SIZE * 12) {
      checkpointsX.push(anchorX);
    }
  }

  // 2) Assemble rhythm-locked chunks inside each section
  let chunkCounter = 0;
  let prevWasHard = false;

  for (const sec of beatMap.sections) {
    const secStartX = timeToWorldX(sec.startTimeSec, timeline);
    const secEndX = timeToWorldX(sec.endTimeSec, timeline);
    const portalClearance = sec.index === 0 ? TILE_SIZE * 7 : TILE_SIZE * 4.5;
    let cursorX = secStartX + portalClearance;
    const safeEndX = secEndX - TILE_SIZE * 4;

    // Start each section with a brief breathing room if it switches mode or is intro
    if (sec.index > 0 || sec.kind === 'intro') {
      const breather = getBreatherTemplate(sec.mode);
      const bWidth = Math.min(breather.widthTiles * TILE_SIZE, Math.max(0, safeEndX - cursorX));
      if (bWidth >= TILE_SIZE * 3) {
        const bId = `chunk_${chunkCounter++}`;
        chunks.push({
          id: bId,
          templateId: breather.id,
          mode: sec.mode,
          speed: sec.speed,
          startX: cursorX,
          endX: cursorX + bWidth,
          startTimeSec: sec.startTimeSec,
          endTimeSec: sec.endTimeSec,
          difficulty: 0,
          isBreather: true,
          entryMode: sec.mode,
          entrySpeed: sec.speed,
          objects: [],
        });
        cursorX += bWidth;
      }
      prevWasHard = false;
    }

    // Collect BeatEvent anchors inside this section to snap chunk starts
    const secBeats = beatMap.beats.filter(
      (b) => b.beatIndex >= sec.startBeat && b.beatIndex < sec.endBeat,
    );

    while (cursorX < safeEndX - TILE_SIZE * 7) {
      // Snap cursorX forward to nearest upcoming beat anchor (within 3 tiles)
      const anchor = secBeats.find((b) => {
        const bx = timeToWorldX(b.timeSec, timeline);
        return bx >= cursorX && bx <= cursorX + TILE_SIZE * 3.5;
      });
      const snappedX = anchor ? timeToWorldX(anchor.timeSec, timeline) : cursorX;
      const energy = anchor?.strength ?? sec.avgEnergy;

      // Insert breather after hard segment or during low-energy outro
      if (prevWasHard || (sec.kind === 'outro' && rng() < 0.45)) {
        const br = getBreatherTemplate(sec.mode);
        const brEnd = snappedX + br.widthTiles * TILE_SIZE;
        if (brEnd <= safeEndX + TILE_SIZE) {
          const id = `chunk_${chunkCounter++}`;
          chunks.push({
            id,
            templateId: br.id,
            mode: sec.mode,
            speed: sec.speed,
            startX: snappedX,
            endX: brEnd,
            startTimeSec: anchor?.timeSec ?? sec.startTimeSec,
            endTimeSec: sec.endTimeSec,
            difficulty: 0,
            isBreather: true,
            entryMode: sec.mode,
            entrySpeed: sec.speed,
            objects: [],
          });
          cursorX = brEnd;
          prevWasHard = false;
          continue;
        }
      }

      const maxDiff =
        sec.kind === 'intro' || sec.kind === 'outro'
          ? 1
          : energy > 0.78 || sec.kind === 'drop'
          ? 3
          : energy > 0.48
          ? 2
          : 1;

      const remainingTiles = (safeEndX - snappedX) / TILE_SIZE;
      const candidates = getCandidatesForMode(sec.mode, sec.speed, maxDiff).filter(
        (t) => t.widthTiles <= remainingTiles + 1,
      );

      if (candidates.length === 0) {
        break;
      }

      // Bias toward stronger/harder patterns on strong beats & drops
      const pool =
        anchor?.isDrop || energy > 0.75
          ? candidates.filter((c) => c.difficulty >= Math.min(2, maxDiff))
          : candidates;
      const pickPool = pool.length > 0 ? pool : candidates;
      const chosen = pickPool[Math.floor(rng() * pickPool.length)];

      const chunkId = `chunk_${chunkCounter++}`;
      const objs = instantiateTemplate(chosen, snappedX, chunkId);

      // Clamp any object strictly inside playfield
      for (const o of objs) {
        if (o.y < 0) o.y = 0;
        if (o.y > PLAYFIELD_HEIGHT - TILE_SIZE) o.y = PLAYFIELD_HEIGHT - TILE_SIZE;
      }

      const chunkEndX = snappedX + chosen.widthTiles * TILE_SIZE;
      chunks.push({
        id: chunkId,
        templateId: chosen.id,
        mode: sec.mode,
        speed: sec.speed,
        startX: snappedX,
        endX: chunkEndX,
        startTimeSec: anchor?.timeSec ?? sec.startTimeSec,
        endTimeSec: sec.endTimeSec,
        difficulty: chosen.difficulty,
        isBreather: false,
        entryMode: sec.mode,
        entrySpeed: sec.speed,
        objects: objs,
      });

      prevWasHard = chosen.difficulty >= 3;
      cursorX = chunkEndX;
    }
  }

  const endX = timeToWorldX(beatMap.durationSec, timeline);
  const objects = flattenLevelObjects(portals, chunks);

  return {
    level: {
      seed,
      bpm: beatMap.bpm,
      tileSize: TILE_SIZE,
      objects,
      checkpointsX,
    },
    chunks,
    timeline,
    endX,
  };
}
