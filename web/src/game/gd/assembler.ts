/**
 * Layer 4: Onset/Beat/Drop-Driven Level Assembler
 * Zero blind random placement: every obstacle cluster is anchored to a real
 * kick/snare onset or beat timestamp inside its musical section
 * (intro | buildup | drop | breakdown | outro), gated by current vx & physics clearance.
 */
import {
  buildPatternForAnchor,
  getSpeedVx,
} from './builders';
import {
  BeatMap,
  createRng,
  DEFAULT_GENERATOR_CONFIG,
  GameMode,
  GeneratedLevel,
  GeneratorConfig,
  LevelObject,
  minGroundClearanceX,
  PlacedSection,
  PLAYFIELD_HEIGHT,
  SpeedMultiplier,
  SpeedSegment,
  TILE_SIZE,
  timeToWorldX,
} from './contracts';

export interface AssembledLevel {
  level: GeneratedLevel;
  sections: PlacedSection[];
  timeline: SpeedSegment[];
  endX: number;
}

export function flattenSections(
  portals: LevelObject[],
  sections: PlacedSection[],
): LevelObject[] {
  const all: LevelObject[] = [...portals];
  for (const s of sections) {
    for (const o of s.objects) {
      all.push(o);
    }
  }
  all.sort((a, b) => a.x - b.x || a.y - b.y);
  return all;
}

export function assembleLevel(
  seed: string,
  beatMap: BeatMap,
  config: GeneratorConfig = DEFAULT_GENERATOR_CONFIG,
): AssembledLevel {
  const rng = createRng(`${seed}:assemble_v2`);
  const portals: LevelObject[] = [];
  const placedSections: PlacedSection[] = [];
  const checkpointsX: number[] = [];

  // 1) Monotonic piecewise-linear speed timeline from section transitions
  const firstSpeed: SpeedMultiplier = beatMap.sections[0]?.speed ?? 1;
  const timeline: SpeedSegment[] = [
    {
      timeSec: 0,
      x: 0,
      speed: firstSpeed,
      pxPerSec: getSpeedVx(firstSpeed),
    },
  ];

  let curSpeed: SpeedMultiplier = firstSpeed;
  let curMode: GameMode = config.allowModeSwitches ? (beatMap.sections[0]?.mode ?? 'cube') : 'cube';

  for (let i = 1; i < beatMap.sections.length; i++) {
    const sec = beatMap.sections[i];
    const t = sec.startTimeSec;
    const prev = timeline[timeline.length - 1];
    const anchorX = prev.x + (t - prev.timeSec) * prev.pxPerSec;
    const targetMode: GameMode = config.allowModeSwitches ? sec.mode : 'cube';
    const targetSpeed: SpeedMultiplier = sec.speed;

    let portalShift = 0;
    if (targetSpeed !== curSpeed) {
      timeline.push({
        timeSec: t,
        x: anchorX,
        speed: targetSpeed,
        pxPerSec: getSpeedVx(targetSpeed),
      });
      portals.push({
        id: `portal_speed_${sec.index}`,
        x: anchorX,
        y: 0,
        type: 'portal_speed',
        speed: targetSpeed,
      });
      curSpeed = targetSpeed;
      portalShift = TILE_SIZE * 1.4;
    }

    if (targetMode !== curMode) {
      portals.push({
        id: `portal_mode_${sec.index}`,
        x: anchorX + portalShift,
        y: 0,
        type: 'portal_mode',
        mode: targetMode,
      });
      curMode = targetMode;
    }

    if (anchorX > TILE_SIZE * 14) {
      checkpointsX.push(anchorX);
    }
  }

  // 2) Walk REAL onsets (kick/snare) & beats inside each section
  let objGroupCounter = 0;
  for (const sec of beatMap.sections) {
    const secMode: GameMode = config.allowModeSwitches ? sec.mode : 'cube';
    const secSpeed: SpeedMultiplier = sec.speed;
    const vx = getSpeedVx(secSpeed);

    const secStartX = timeToWorldX(sec.startTimeSec, timeline);
    const secEndX = timeToWorldX(sec.endTimeSec, timeline);
    // Landing buffer after every portal (guarantees readable transition!)
    const entryPad = sec.index === 0 ? TILE_SIZE * 8 : Math.max(TILE_SIZE * 5.2, vx * 0.55);
    const exitPad = TILE_SIZE * 3.8;
    let cursorX = secStartX + entryPad;
    const safeEndX = secEndX - exitPad;

    // Collect real kick/snare onsets inside this section window
    const secOnsets = beatMap.onsets.filter(
      (o) => o.timeSec >= sec.startTimeSec && o.timeSec < sec.endTimeSec && o.band !== 'hi',
    );
    const secBeats = beatMap.beats.filter(
      (b) => b.beatIndex >= sec.startBeat && b.beatIndex < sec.endBeat,
    );

    // Combine into ordered musical anchors prioritizing real kick/snare transients
    type Anchor = { timeSec: number; x: number; band: 'kick' | 'snare'; strength: number };
    const anchors: Anchor[] = [];

    if (secOnsets.length >= 2) {
      for (const o of secOnsets) {
        anchors.push({
          timeSec: o.timeSec,
          x: timeToWorldX(o.timeSec, timeline),
          band: o.band === 'snare' ? 'snare' : 'kick',
          strength: o.strength,
        });
      }
    } else {
      for (const b of secBeats) {
        if (sec.kind === 'intro' || sec.kind === 'breakdown' || sec.kind === 'outro') {
          if (b.beatIndex % 2 !== 0) continue;
        }
        anchors.push({
          timeSec: b.timeSec,
          x: timeToWorldX(b.timeSec, timeline),
          band: b.beatIndex % 2 === 0 ? 'kick' : 'snare',
          strength: b.strength,
        });
      }
    }

    const secObjects: LevelObject[] = [];
    const minSpacingX = Math.max(
      minGroundClearanceX(secSpeed, config.minGapArcFactor),
      vx * config.minReactionSec,
    );

    for (const anchor of anchors) {
      if (anchor.x < cursorX) continue;
      if (anchor.x >= safeEndX - TILE_SIZE * 2) break;

      // Section-aware sparseness filter (intro/breakdown/outro breathe naturally!)
      if (
        (sec.kind === 'intro' || sec.kind === 'outro') &&
        anchor.strength < 0.42
      ) {
        continue;
      }
      if (sec.kind === 'breakdown' && anchor.strength < 0.36) {
        continue;
      }

      const built = buildPatternForAnchor({
        idPrefix: `s${sec.index}_p${objGroupCounter++}`,
        anchorX: anchor.x,
        maxEndX: safeEndX,
        speed: secSpeed,
        vx,
        mode: secMode,
        sectionKind: sec.kind,
        band: anchor.band,
        strength: anchor.strength * config.intensityScale,
        config,
        rng,
      });

      // Anti-garbage guard: enforce bounds on every produced object
      for (const o of built.objects) {
        if (o.y < 0) o.y = 0;
        if (o.y > PLAYFIELD_HEIGHT - TILE_SIZE) o.y = PLAYFIELD_HEIGHT - TILE_SIZE;
        secObjects.push(o);
      }

      cursorX = Math.max(built.endX, anchor.x + minSpacingX);
    }

    placedSections.push({
      index: sec.index,
      kind: sec.kind,
      mode: secMode,
      speed: secSpeed,
      startX: secStartX,
      endX: secEndX,
      startTimeSec: sec.startTimeSec,
      endTimeSec: sec.endTimeSec,
      objects: secObjects,
    });
  }

  const endX = timeToWorldX(beatMap.durationSec, timeline);
  const objects = flattenSections(portals, placedSections);

  return {
    level: {
      seed,
      bpm: beatMap.bpm,
      tileSize: TILE_SIZE,
      objects,
      checkpointsX,
    },
    sections: placedSections,
    timeline,
    endX,
  };
}
