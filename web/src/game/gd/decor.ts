/**
 * Layer 6: Decor & Triggers Layer
 * Runs STRICTLY AFTER validation/playability passes!
 * Produces section palettes, beat pulse schedules, camera shake triggers, and motif metadata.
 */
import { BeatMap, GameMode, SectionKind } from './contracts';

export interface SectionDecor {
  sectionIndex: number;
  startTimeSec: number;
  endTimeSec: number;
  kind: SectionKind;
  mode: GameMode;
  bgTop: string;
  bgBottom: string;
  accent: string;
  motif: 'grid' | 'stars' | 'diamonds' | 'rings' | 'waves';
}

export interface CameraShakeTrigger {
  timeSec: number;
  intensity: number; // 0..1
  durationSec: number;
}

export interface DecorPlan {
  sections: SectionDecor[];
  shakeTriggers: CameraShakeTrigger[];
  accentForMode: Record<GameMode, string>;
}

const MODE_ACCENT: Record<GameMode, string> = {
  cube: '#1ED760',
  ship: '#38bdf8',
  ball: '#c084fc',
  ufo: '#fbbf24',
  wave: '#f43f5e',
};

const MODE_BG_TOP: Record<GameMode, string> = {
  cube: '#112f1d',
  ship: '#0c2740',
  ball: '#261438',
  ufo: '#33240d',
  wave: '#33111c',
};

const MODE_MOTIF: Record<GameMode, SectionDecor['motif']> = {
  cube: 'grid',
  ship: 'stars',
  ball: 'rings',
  ufo: 'diamonds',
  wave: 'waves',
};

export function buildDecorPlan(beatMap: BeatMap, ambientColor?: string): DecorPlan {
  const accentForMode: Record<GameMode, string> = { ...MODE_ACCENT };
  const sections: SectionDecor[] = beatMap.sections.map((sec) => ({
    sectionIndex: sec.index,
    startTimeSec: sec.startTimeSec,
    endTimeSec: sec.endTimeSec,
    kind: sec.kind,
    mode: sec.mode,
    bgTop: sec.index === 0 && ambientColor ? ambientColor : MODE_BG_TOP[sec.mode],
    bgBottom: '#0b0b0c',
    accent: MODE_ACCENT[sec.mode],
    motif: MODE_MOTIF[sec.mode],
  }));

  // Subtle camera shake strictly on drops & major section transitions
  const shakeTriggers: CameraShakeTrigger[] = [];
  for (const beat of beatMap.beats) {
    if (beat.isDrop) {
      shakeTriggers.push({
        timeSec: beat.timeSec,
        intensity: 0.75,
        durationSec: 0.22,
      });
    } else if (beat.isSectionStart && beat.beatIndex > 0) {
      shakeTriggers.push({
        timeSec: beat.timeSec,
        intensity: 0.4,
        durationSec: 0.16,
      });
    }
  }

  return {
    sections,
    shakeTriggers,
    accentForMode,
  };
}
