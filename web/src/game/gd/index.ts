/**
 * Procedural Geometry Dash Level Generator — 6-Layer Pipeline (v2)
 * Driven by real waveform Drop & Beat Map analysis (gdforge + EditorAI + gmdbuilder).
 */
import { assembleLevel } from './assembler';
import {
  analyzePcmSignal,
  analyzeTrack,
  analyzeTrackProcedural,
  decodeAndAnalyzeTrack,
  estimateBpmFromOnsetFlux,
} from './audioAnalysis';
import {
  BeatMap,
  DEFAULT_GENERATOR_CONFIG,
  GeneratedLevel,
  GeneratorConfig,
  SpeedSegment,
} from './contracts';
import { buildDecorPlan, DecorPlan } from './decor';
import { validateAndRepairLevel, ValidationReport } from './validator';

export * from './contracts';
export * from './physics';
export * from './builders';
export {
  analyzePcmSignal,
  analyzeTrack,
  analyzeTrackProcedural,
  decodeAndAnalyzeTrack,
  estimateBpmFromOnsetFlux,
};
export type { DecorPlan, SectionDecor, CameraShakeTrigger, PulseTrigger } from './decor';
export type { ValidationReport } from './validator';

export interface GeneratedBundle {
  level: GeneratedLevel;
  beatMap: BeatMap;
  timeline: SpeedSegment[];
  endX: number;
  validation: ValidationReport;
  decor: DecorPlan;
}

export function generateLevelFromBeatMap(params: {
  seed: string;
  beatMap: BeatMap;
  ambientColor?: string;
  config?: GeneratorConfig;
}): GeneratedBundle {
  const cfg = params.config ?? DEFAULT_GENERATOR_CONFIG;

  // Layer 2–4: Assemble strictly on beats/onsets/drops
  const assembled = assembleLevel(params.seed, params.beatMap, cfg);

  // Layer 5: Anti-Garbage Gate (schema autoscan + orb floor filter + Sim Bot surgical repair)
  const validation = validateAndRepairLevel(assembled, cfg);

  // Layer 6: Decor & Triggers synced to real kicks/snares/drops (strictly post-validation)
  const decor = buildDecorPlan(params.beatMap, params.ambientColor);

  return {
    level: validation.assembled.level,
    beatMap: params.beatMap,
    timeline: validation.assembled.timeline,
    endX: validation.assembled.endX,
    validation,
    decor,
  };
}

export function generateLevelForTrack(params: {
  seed: string;
  durationSec: number;
  bpm: number;
  ambientColor?: string;
  config?: GeneratorConfig;
}): GeneratedBundle {
  const beatMap = analyzeTrackProcedural(params.seed, params.durationSec, params.bpm);
  return generateLevelFromBeatMap({
    seed: params.seed,
    beatMap,
    ambientColor: params.ambientColor,
    config: params.config,
  });
}
