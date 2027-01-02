/**
 * Layer 1: Audio Analysis Layer
 * Outputs BeatMap (BPM, timeSignature, beats[], energyCurve[], sections[]).
 * Strictly separated from level assembly, physics, validation, and decor.
 */
import {
  BeatEvent,
  BeatMap,
  createRng,
  EnergySection,
  GameMode,
  SectionKind,
  SpeedMultiplier,
} from './contracts';

const MODE_ROTATION: GameMode[] = ['cube', 'ship', 'ball', 'ufo', 'wave'];

function pickSpeedForSection(kind: SectionKind, avgEnergy: number, index: number): SpeedMultiplier {
  if (kind === 'intro') return 1;
  if (kind === 'outro') return 0.5;
  if (kind === 'bridge') return avgEnergy < 0.45 ? 0.5 : 1;
  if (kind === 'drop') return avgEnergy > 0.9 && index % 2 === 1 ? 4 : 3;
  if (kind === 'buildup') return 2;
  return avgEnergy > 0.62 ? 2 : 1;
}

/**
 * Optional real waveform energy extractor when a CORS-accessible AudioBuffer is available.
 * Returns normalized per-beat energy samples (0..1).
 */
export function extractEnergyFromAudioBuffer(buffer: AudioBuffer, bpm: number): number[] {
  const safeBpm = Math.max(60, Math.min(220, bpm || 128));
  const beatDur = 60 / safeBpm;
  const totalBeats = Math.max(8, Math.ceil(buffer.duration / beatDur));
  const channel = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const raw: number[] = [];

  for (let b = 0; b < totalBeats; b++) {
    const start = Math.floor(b * beatDur * sampleRate);
    const end = Math.min(channel.length, Math.floor((b + 1) * beatDur * sampleRate));
    if (end <= start) {
      raw.push(0);
      continue;
    }
    let sumSq = 0;
    const step = Math.max(1, Math.floor((end - start) / 512));
    let count = 0;
    for (let i = start; i < end; i += step) {
      const v = channel[i];
      sumSq += v * v;
      count++;
    }
    raw.push(Math.sqrt(sumSq / Math.max(1, count)));
  }

  const maxVal = raw.reduce((m, v) => Math.max(m, v), 0.0001);
  return raw.map((v) => Math.max(0.08, Math.min(1, v / maxVal)));
}

/**
 * Builds a deterministic BeatMap from track seed, duration, and BPM.
 * If real per-beat energy samples are provided, they drive drops & sections directly.
 */
export function analyzeTrack(
  seed: string,
  durationSec: number,
  bpm: number,
  externalEnergyCurve?: number[],
): BeatMap {
  const safeBpm = Math.max(60, Math.min(220, Math.round(bpm || 128)));
  const safeDur = Math.max(30, durationSec || 180);
  const timeSignature: [number, number] = [4, 4];
  const beatDur = 60 / safeBpm;
  const totalBeats = Math.max(32, Math.floor(safeDur / beatDur));
  const rng = createRng(`${seed}:audio`);

  // Determine structural song sections (in 8- or 16-beat musical phrases)
  const barLen = 16;
  const sectionSpecs: Array<{ kind: SectionKind; startBeat: number; endBeat: number }> = [];
  const rawCount = Math.max(3, Math.ceil(totalBeats / barLen));

  for (let i = 0; i < rawCount; i++) {
    const startBeat = i * barLen;
    const endBeat = Math.min(totalBeats, (i + 1) * barLen);
    if (endBeat - startBeat < 4 && sectionSpecs.length > 0) {
      sectionSpecs[sectionSpecs.length - 1].endBeat = endBeat;
      continue;
    }
    const progress = i / Math.max(1, rawCount - 1);
    let kind: SectionKind;
    if (i === 0) kind = 'intro';
    else if (i === rawCount - 1) kind = 'outro';
    else if (progress >= 0.25 && progress < 0.44) kind = 'drop';
    else if (progress >= 0.44 && progress < 0.56) kind = 'bridge';
    else if (progress >= 0.56 && progress < 0.72) kind = 'buildup';
    else if (progress >= 0.72 && progress < 0.9) kind = 'drop';
    else kind = 'verse';
    sectionSpecs.push({ kind, startBeat, endBeat });
  }

  // Synthesize or adopt per-beat energyCurve
  const energyCurve: number[] = new Array(totalBeats);
  for (let b = 0; b < totalBeats; b++) {
    if (externalEnergyCurve && externalEnergyCurve[b] !== undefined) {
      energyCurve[b] = Math.max(0.08, Math.min(1, externalEnergyCurve[b]));
      continue;
    }
    const sec = sectionSpecs.find((s) => b >= s.startBeat && b < s.endBeat) ?? sectionSpecs[0];
    const localT = (b - sec.startBeat) / Math.max(1, sec.endBeat - sec.startBeat);
    let base = 0.5;
    switch (sec.kind) {
      case 'intro':
        base = 0.24 + localT * 0.22;
        break;
      case 'verse':
        base = 0.5 + 0.08 * Math.sin(localT * Math.PI * 2);
        break;
      case 'buildup':
        base = 0.45 + localT * 0.42;
        break;
      case 'drop':
        base = 0.8 + 0.14 * Math.sin(localT * Math.PI);
        break;
      case 'bridge':
        base = 0.38 + 0.1 * Math.cos(localT * Math.PI * 2);
        break;
      case 'outro':
        base = 0.42 - localT * 0.24;
        break;
    }
    const downbeatBoost = b % 4 === 0 ? 0.12 : b % 2 === 0 ? 0.04 : -0.04;
    const jitter = (rng() - 0.5) * 0.08;
    energyCurve[b] = Math.max(0.08, Math.min(1, base + downbeatBoost + jitter));
  }

  // Assign modes & speeds across sections so every song tours ALL 5 modes
  const sections: EnergySection[] = sectionSpecs.map((spec, idx) => {
    let sum = 0;
    let cnt = 0;
    for (let b = spec.startBeat; b < spec.endBeat; b++) {
      sum += energyCurve[b];
      cnt++;
    }
    const avgEnergy = sum / Math.max(1, cnt);
    let mode: GameMode;
    if (idx === 0) {
      mode = 'cube';
    } else if (spec.kind === 'outro') {
      mode = 'cube';
    } else {
      // Tour cube -> ship -> ball -> ufo -> wave with deterministic rotation
      const offset = Math.floor(rng() * MODE_ROTATION.length);
      mode = MODE_ROTATION[(idx + offset) % MODE_ROTATION.length];
      // Guarantee all 5 modes appear on standard-length tracks
      if (sectionSpecs.length >= 6 && idx >= 1 && idx <= 4) {
        mode = MODE_ROTATION[idx];
      }
    }
    return {
      index: idx,
      kind: spec.kind,
      startBeat: spec.startBeat,
      endBeat: spec.endBeat,
      startTimeSec: spec.startBeat * beatDur,
      endTimeSec: spec.endBeat * beatDur,
      avgEnergy,
      mode,
      speed: pickSpeedForSection(spec.kind, avgEnergy, idx),
    };
  });

  // Build BeatEvent[]
  const sectionStarts = new Set(sections.map((s) => s.startBeat));
  const dropStarts = new Set(sections.filter((s) => s.kind === 'drop').map((s) => s.startBeat));
  const beats: BeatEvent[] = [];

  for (let b = 0; b < totalBeats; b++) {
    const strength = energyCurve[b];
    const isSectionStart = sectionStarts.has(b);
    const isDrop = dropStarts.has(b) || (strength >= 0.88 && b % 4 === 0 && !isSectionStart);
    beats.push({
      timeSec: b * beatDur,
      beatIndex: b,
      strength,
      isDrop: isDrop || undefined,
      isSectionStart: isSectionStart || undefined,
    });
  }

  return {
    durationSec: safeDur,
    bpm: safeBpm,
    timeSignature,
    events: beats,
    beats,
    energyCurve,
    sections,
  };
}
