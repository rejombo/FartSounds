/**
 * Procedural Geometry Dash Level Generator — 6-Layer Pipeline
 * 1. Audio Analysis Layer (audioAnalysis.ts)
 * 2. Physics & Grid Contract (contracts.ts + physics.ts)
 * 3. Pattern Library / Chunks (patterns.ts)
 * 4. Assembler & Rhythm Mapper (assembler.ts)
 * 5. Validator / Sim Bot (validator.ts)
 * 6. Decor & Triggers Layer (decor.ts) — strictly AFTER validation passes
 */
import { assembleLevel } from './assembler';
import { analyzeTrack, extractEnergyFromAudioBuffer } from './audioAnalysis';
import { BeatMap, GeneratedLevel, SpeedSegment } from './contracts';
import { buildDecorPlan, DecorPlan } from './decor';
import { validateAndRepairLevel, ValidationReport } from './validator';

export * from './contracts';
export * from './physics';
export { extractEnergyFromAudioBuffer };
export type { DecorPlan, SectionDecor, CameraShakeTrigger } from './decor';
export type { ValidationReport } from './validator';

export interface GeneratedBundle {
  level: GeneratedLevel;
  beatMap: BeatMap;
  timeline: SpeedSegment[];
  endX: number;
  validation: ValidationReport;
  decor: DecorPlan;
}

export function generateLevelForTrack(params: {
  seed: string;
  durationSec: number;
  bpm: number;
  ambientColor?: string;
  externalEnergyCurve?: number[];
}): GeneratedBundle {
  // Layer 1: Audio Analysis
  const beatMap = analyzeTrack(
    params.seed,
    params.durationSec,
    params.bpm,
    params.externalEnergyCurve,
  );

  // Layer 2–4: Assemble rhythm-synced chunks on beat anchors
  const assembled = assembleLevel(params.seed, beatMap);

  // Layer 5: Deterministic Sim Bot Validator & Repair
  const validation = validateAndRepairLevel(assembled);

  // Layer 6: Decor & Triggers (strictly AFTER playability passes)
  const decor = buildDecorPlan(beatMap, params.ambientColor);

  return {
    level: validation.assembled.level,
    beatMap,
    timeline: validation.assembled.timeline,
    endX: validation.assembled.endX,
    validation,
    decor,
  };
}
