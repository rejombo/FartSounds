/**
 * Layer 6: Decor & Triggers Layer (runs STRICTLY AFTER validation passes!)
 * Syncs background palettes, pulse triggers, and camera shake triggers directly
 * to real detected drops, kicks, snares, and section transitions.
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

export interface PulseTrigger {
  timeSec: number;
  strength: number; // 0..1
  band: 'kick' | 'snare' | 'drop';
}

export interface DecorPlan {
  sections: SectionDecor[];
  shakeTriggers: CameraShakeTrigger[];
  pulseTriggers: PulseTrigger[];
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

  const shakeTriggers: CameraShakeTrigger[] = [];
  for (const drop of beatMap.drops) {
    shakeTriggers.push({
      timeSec: drop.timeSec,
      intensity: Math.max(0.65, drop.strength),
      durationSec: 0.28,
    });
  }
  for (const beat of beatMap.beats) {
    if (beat.isSectionStart && beat.beatIndex > 0) {
      shakeTriggers.push({
        timeSec: beat.timeSec,
        intensity: 0.38,
        durationSec: 0.16,
      });
    }
  }
  shakeTriggers.sort((a, b) => a.timeSec - b.timeSec);

  // Real kick/snare/drop pulse triggers synced to audio transients!
  const pulseTriggers: PulseTrigger[] = [];
  for (const d of beatMap.drops) {
    pulseTriggers.push({ timeSec: d.timeSec, strength: 1, band: 'drop' });
  }
  for (const o of beatMap.onsets) {
    if (o.band === 'hi') continue;
    pulseTriggers.push({
      timeSec: o.timeSec,
      strength: o.strength,
      band: o.band,
    });
  }
  pulseTriggers.sort((a, b) => a.timeSec - b.timeSec);

  return {
    sections,
    shakeTriggers,
    pulseTriggers,
    accentForMode,
  };
}
