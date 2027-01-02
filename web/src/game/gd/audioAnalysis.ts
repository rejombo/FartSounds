/**
 * Layer 1: Real Drop & Beat Map Audio Analyzer
 * Inspired by hannesgook/gdforge (onset/RMS envelope peak picking)
 * and entity12208/EditorAI (onset autocorrelation BPM verification).
 *
 * Extracts REAL multi-band transients (kick / snare / hi), sliding RMS energy windows (0.5–2s),
 * drop markers (sharp energy + transient density jump after dip),
 * and splits the track into: intro | buildup | drop | breakdown | outro.
 */
import {
  BeatEvent,
  BeatMap,
  createRng,
  DropMarker,
  EnergySection,
  EnergyWindow,
  GameMode,
  OnsetBand,
  OnsetEvent,
  SectionKind,
  SpeedMultiplier,
} from './contracts';

const ANALYSIS_CACHE_PREFIX = 'fs_gd_beatmap_v2_';
const memCache = new Map<string, BeatMap>();

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * (sorted.length - 1))));
  return sorted[idx];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Peak picker adapted from gdforge's detect_peaks_from_env:
 * dynamic percentile threshold + min separation debounce.
 */
function pickEnvelopePeaks(
  env: Float32Array,
  frameDtSec: number,
  pct: number,
  minAbs: number,
  minSepSec: number,
): Array<{ timeSec: number; value: number }> {
  const arr = Array.from(env);
  const thr = Math.max(minAbs, percentile(arr, pct));
  const minFrames = Math.max(1, Math.round(minSepSec / frameDtSec));
  const peaks: Array<{ timeSec: number; value: number }> = [];
  let lastIdx = -minFrames;

  for (let i = 1; i < env.length - 1; i++) {
    const v = env[i];
    if (v >= thr && v >= env[i - 1] && v > env[i + 1]) {
      if (i - lastIdx >= minFrames) {
        peaks.push({ timeSec: i * frameDtSec, value: v });
        lastIdx = i;
      } else if (peaks.length > 0 && v > peaks[peaks.length - 1].value) {
        peaks[peaks.length - 1] = { timeSec: i * frameDtSec, value: v };
        lastIdx = i;
      }
    }
  }
  return peaks;
}

/**
 * Autocorrelation tempo estimator adapted from EditorAI's signal_analysis.hpp.
 * Estimates BPM in [70..185] from normalized onset flux.
 */
export function estimateBpmFromOnsetFlux(flux: Float32Array, frameDtSec: number, hintBpm?: number): number {
  const minLag = Math.max(2, Math.floor(60 / 185 / frameDtSec));
  const maxLag = Math.min(flux.length - 2, Math.ceil(60 / 70 / frameDtSec));
  if (maxLag <= minLag) return hintBpm && hintBpm >= 60 && hintBpm <= 210 ? Math.round(hintBpm) : 128;

  let bestLag = minLag;
  let bestScore = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    const n = flux.length - lag;
    for (let i = 0; i < n; i++) {
      sum += flux[i] * flux[i + lag];
    }
    let score = sum / Math.max(1, n);
    // Gentle prior toward hint BPM (Deezer metadata) to avoid half/double-time errors
    const candBpm = 60 / (lag * frameDtSec);
    if (hintBpm && hintBpm >= 60 && hintBpm <= 210) {
      const dist = Math.abs(Math.log2(candBpm / hintBpm));
      score *= Math.exp(-dist * dist * 6.5);
    }
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  const est = 60 / (bestLag * frameDtSec);
  if (hintBpm && hintBpm >= 60 && hintBpm <= 210 && Math.abs(est - hintBpm) > hintBpm * 0.28) {
    return Math.round(hintBpm);
  }
  return Math.max(70, Math.min(185, Math.round(est)));
}

function chooseSpeedForSection(kind: SectionKind, avgEnergy: number, idx: number): SpeedMultiplier {
  if (kind === 'intro') return 1;
  if (kind === 'outro') return 0.5;
  if (kind === 'breakdown') return avgEnergy < 0.35 ? 0.5 : 1;
  if (kind === 'buildup') return avgEnergy > 0.6 ? 2 : 1;
  // drop
  if (avgEnergy > 0.85 && idx % 2 === 1) return 4;
  return avgEnergy > 0.66 ? 3 : 2;
}

function chooseModeForSection(kind: SectionKind, index: number, prevMode: GameMode, rng: () => number): GameMode {
  if (index === 0 || kind === 'intro' || kind === 'outro') return 'cube';
  if (kind === 'breakdown') {
    const pool: GameMode[] = ['cube', 'ball', 'ship'];
    const filtered = pool.filter((m) => m !== prevMode);
    return filtered[Math.floor(rng() * filtered.length)] ?? 'cube';
  }
  if (kind === 'buildup') {
    const pool: GameMode[] = ['cube', 'ufo', 'ship'];
    const filtered = pool.filter((m) => m !== prevMode);
    return filtered[Math.floor(rng() * filtered.length)] ?? 'cube';
  }
  // drop: high-adrenaline modes including wave corridors!
  const dropPool: GameMode[] = ['wave', 'cube', 'ship', 'ball', 'ufo'];
  const filtered = dropPool.filter((m) => m !== prevMode);
  return filtered[Math.floor(rng() * filtered.length)] ?? 'wave';
}

/**
 * Pure PCM analyzer (works identically in browser AND Node unit tests!).
 * Uses fast 1-pole crossover filters to split PCM into low (kick), mid (snare), high (hi) bands,
 * computes sliding RMS energy windows (1.0s window / 0.5s hop) & transient density,
 * detects real drops, and builds the complete BeatMap.
 */
export function analyzePcmSignal(
  seed: string,
  pcm: Float32Array,
  sampleRate: number,
  hintBpm?: number,
): BeatMap {
  const durationSec = Math.max(10, pcm.length / Math.max(1, sampleRate));
  const frameHop = Math.max(128, Math.floor(sampleRate * 0.02)); // 20ms analysis hop (50 Hz)
  const frameDtSec = frameHop / sampleRate;
  const numFrames = Math.max(8, Math.floor(pcm.length / frameHop));

  // Fast 1-pole low-pass & mid-pass crossover coefficients
  const alphaLow = 1 - Math.exp((-2 * Math.PI * 165) / sampleRate);
  const alphaMid = 1 - Math.exp((-2 * Math.PI * 2200) / sampleRate);

  const lowEnv = new Float32Array(numFrames);
  const midEnv = new Float32Array(numFrames);
  const hiEnv = new Float32Array(numFrames);
  const rmsEnv = new Float32Array(numFrames);

  let lpLow = 0;
  let lpMid = 0;

  for (let f = 0; f < numFrames; f++) {
    const start = f * frameHop;
    const end = Math.min(pcm.length, start + frameHop);
    let eLow = 0;
    let eMid = 0;
    let eHi = 0;
    let eTot = 0;
    const n = Math.max(1, end - start);

    for (let i = start; i < end; i++) {
      const s = pcm[i];
      lpLow += alphaLow * (s - lpLow);
      lpMid += alphaMid * (s - lpMid);
      const low = lpLow;
      const mid = lpMid - lpLow;
      const hi = s - lpMid;
      eLow += low * low;
      eMid += mid * mid;
      eHi += hi * hi;
      eTot += s * s;
    }

    lowEnv[f] = Math.sqrt(eLow / n);
    midEnv[f] = Math.sqrt(eMid / n);
    hiEnv[f] = Math.sqrt(eHi / n);
    rmsEnv[f] = Math.sqrt(eTot / n);
  }

  // Positive half-wave rectified spectral flux per band
  const fluxLow = new Float32Array(numFrames);
  const fluxMid = new Float32Array(numFrames);
  const fluxHi = new Float32Array(numFrames);
  const fluxAll = new Float32Array(numFrames);

  for (let f = 1; f < numFrames; f++) {
    const dL = Math.max(0, lowEnv[f] - lowEnv[f - 1]);
    const dM = Math.max(0, midEnv[f] - midEnv[f - 1]);
    const dH = Math.max(0, hiEnv[f] - hiEnv[f - 1]);
    fluxLow[f] = dL;
    fluxMid[f] = dM;
    fluxHi[f] = dH;
    fluxAll[f] = dL * 1.45 + dM * 1.0 + dH * 0.6;
  }

  // Peak picking per band (gdforge-style dynamic percentile + min separation)
  const kickPeaks = pickEnvelopePeaks(fluxLow, frameDtSec, 82, 0.015, 0.2);
  const snarePeaks = pickEnvelopePeaks(fluxMid, frameDtSec, 84, 0.012, 0.22);
  const hiPeaks = pickEnvelopePeaks(fluxHi, frameDtSec, 86, 0.01, 0.14);

  const normMax = (arr: Array<{ timeSec: number; value: number }>) =>
    arr.reduce((m, p) => Math.max(m, p.value), 0.0001);
  const maxK = normMax(kickPeaks);
  const maxS = normMax(snarePeaks);
  const maxH = normMax(hiPeaks);

  const onsets: OnsetEvent[] = [];
  for (const p of kickPeaks) onsets.push({ timeSec: p.timeSec, strength: clamp01(p.value / maxK), band: 'kick' });
  for (const p of snarePeaks) onsets.push({ timeSec: p.timeSec, strength: clamp01(p.value / maxS), band: 'snare' });
  for (const p of hiPeaks) onsets.push({ timeSec: p.timeSec, strength: clamp01(p.value / maxH), band: 'hi' });
  onsets.sort((a, b) => a.timeSec - b.timeSec);

  // Deduplicate simultaneous multi-band onsets within 45ms keeping strongest priority kick > snare > hi
  const dedupOnsets: OnsetEvent[] = [];
  const bandRank: Record<OnsetBand, number> = { kick: 3, snare: 2, hi: 1 };
  for (const o of onsets) {
    const last = dedupOnsets[dedupOnsets.length - 1];
    if (last && o.timeSec - last.timeSec < 0.045) {
      if (bandRank[o.band] > bandRank[last.band] || (o.band === last.band && o.strength > last.strength)) {
        dedupOnsets[dedupOnsets.length - 1] = o;
      }
    } else {
      dedupOnsets.push(o);
    }
  }

  // Sliding RMS energy windows (1.0s window, 0.5s hop) + transient density
  const winSec = 1.0;
  const hopSec = 0.5;
  const rawWindows: EnergyWindow[] = [];
  let maxWinRms = 0.0001;
  let maxWinDens = 0.0001;

  for (let t = 0; t < durationSec; t += hopSec) {
    const tEnd = Math.min(durationSec, t + winSec);
    const f0 = Math.floor(t / frameDtSec);
    const f1 = Math.min(numFrames, Math.ceil(tEnd / frameDtSec));
    let sumSq = 0;
    let cnt = 0;
    for (let f = f0; f < f1; f++) {
      sumSq += rmsEnv[f] * rmsEnv[f];
      cnt++;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, cnt));
    const onCount = dedupOnsets.filter((o) => o.timeSec >= t && o.timeSec < tEnd && o.band !== 'hi').length;
    const dens = onCount / Math.max(0.25, tEnd - t);
    if (rms > maxWinRms) maxWinRms = rms;
    if (dens > maxWinDens) maxWinDens = dens;
    rawWindows.push({ startSec: t, endSec: tEnd, rms, transientDensity: dens });
  }

  const rmsWindows: EnergyWindow[] = rawWindows.map((w) => ({
    startSec: w.startSec,
    endSec: w.endSec,
    rms: clamp01(w.rms / maxWinRms),
    transientDensity: clamp01(w.transientDensity / maxWinDens),
  }));

  // Drop detection: sharp macro energy jump + transient density spike after a dip
  const drops: DropMarker[] = [];
  const minDropGapSec = 10;
  for (let i = 6; i < rmsWindows.length - 4; i++) {
    // Compare 2s AFTER vs 4s BEFORE
    const afterRms =
      (rmsWindows[i].rms + rmsWindows[i + 1].rms + rmsWindows[i + 2].rms + rmsWindows[i + 3].rms) / 4;
    const beforeRms =
      (rmsWindows[i - 6].rms +
        rmsWindows[i - 5].rms +
        rmsWindows[i - 4].rms +
        rmsWindows[i - 3].rms +
        rmsWindows[i - 2].rms +
        rmsWindows[i - 1].rms) /
      6;
    const afterDens = (rmsWindows[i].transientDensity + rmsWindows[i + 1].transientDensity) / 2;
    const beforeDens =
      (rmsWindows[i - 4].transientDensity + rmsWindows[i - 3].transientDensity + rmsWindows[i - 2].transientDensity) /
      3;

    const eJump = afterRms - beforeRms;
    const dJump = afterDens - beforeDens;
    const lastDrop = drops[drops.length - 1];

    if (
      eJump >= 0.19 &&
      afterRms >= 0.62 &&
      dJump >= -0.05 &&
      (!lastDrop || rmsWindows[i].startSec - lastDrop.timeSec >= minDropGapSec)
    ) {
      drops.push({
        timeSec: rmsWindows[i].startSec,
        energyJump: eJump,
        densityJump: dJump,
        strength: clamp01(eJump * 2.2 + afterRms * 0.45),
      });
    }
  }

  // Fallback: if track has uniform mastering compression (loudness war), pick top energy peaks as drops
  if (drops.length === 0 && durationSec >= 45) {
    const peakCandidates = rmsWindows
      .filter((w) => w.startSec >= 12 && w.startSec <= durationSec - 12)
      .sort((a, b) => b.rms + b.transientDensity * 0.5 - (a.rms + a.transientDensity * 0.5));
    for (const c of peakCandidates) {
      if (drops.length >= 2) break;
      if (!drops.some((d) => Math.abs(d.timeSec - c.startSec) < 22)) {
        drops.push({
          timeSec: c.startSec,
          energyJump: 0.22,
          densityJump: 0.12,
          strength: clamp01(c.rms),
        });
      }
    }
    drops.sort((a, b) => a.timeSec - b.timeSec);
  }

  // BPM via onset flux autocorrelation (EditorAI approach)
  const bpm = estimateBpmFromOnsetFlux(fluxAll, frameDtSec, hintBpm);
  const beatDur = 60 / bpm;
  const totalBeats = Math.max(24, Math.floor(durationSec / beatDur));

  // Build per-beat energyCurve & BeatEvent[] from real RMS + nearby onset
  const energyCurve: number[] = new Array(totalBeats);
  for (let b = 0; b < totalBeats; b++) {
    const t = b * beatDur;
    const wIdx = Math.min(rmsWindows.length - 1, Math.floor(t / hopSec));
    const win = rmsWindows[wIdx];
    const nearKick = dedupOnsets.find((o) => o.band === 'kick' && Math.abs(o.timeSec - t) < beatDur * 0.35);
    const val = win.rms * 0.72 + (nearKick ? nearKick.strength * 0.28 : 0);
    energyCurve[b] = clamp01(Math.max(0.08, val));
  }

  // Partition into musical sections: intro, buildup, drop, breakdown, outro
  const barBeats = 16;
  const sectionCount = Math.max(4, Math.ceil(totalBeats / barBeats));
  const rawKinds: SectionKind[] = new Array(sectionCount);
  const secAvgEnergy: number[] = new Array(sectionCount);
  const secAvgDens: number[] = new Array(sectionCount);

  for (let i = 0; i < sectionCount; i++) {
    const sBeat = i * barBeats;
    const eBeat = Math.min(totalBeats, (i + 1) * barBeats);
    const t0 = sBeat * beatDur;
    const t1 = eBeat * beatDur;
    const wins = rmsWindows.filter((w) => w.startSec >= t0 && w.startSec < t1);
    secAvgEnergy[i] =
      wins.length > 0 ? wins.reduce((sum, w) => sum + w.rms, 0) / wins.length : 0.5;
    secAvgDens[i] =
      wins.length > 0 ? wins.reduce((sum, w) => sum + w.transientDensity, 0) / wins.length : 0.5;
  }

  const medianE = percentile(secAvgEnergy, 55);
  for (let i = 0; i < sectionCount; i++) {
    const t0 = i * barBeats * beatDur;
    const t1 = Math.min(durationSec, (i + 1) * barBeats * beatDur);
    const hasDrop = drops.some((d) => d.timeSec >= t0 - beatDur * 2 && d.timeSec < t1 - beatDur * 2);

    if (i === 0) rawKinds[i] = 'intro';
    else if (i === sectionCount - 1) rawKinds[i] = 'outro';
    else if (hasDrop || secAvgEnergy[i] >= Math.max(0.68, medianE + 0.14)) rawKinds[i] = 'drop';
    else if (secAvgEnergy[i] < Math.min(0.45, medianE - 0.08)) rawKinds[i] = 'breakdown';
    else rawKinds[i] = 'buildup';
  }

  // Ensure buildup immediately precedes drop where musically natural
  for (let i = 1; i < sectionCount - 1; i++) {
    if (rawKinds[i] === 'drop' && rawKinds[i - 1] === 'breakdown' && i >= 2) {
      // keep breakdown->drop contrast crisp!
    } else if (rawKinds[i] === 'drop' && rawKinds[i - 1] === 'intro' && sectionCount >= 5) {
      rawKinds[i] = 'buildup';
    }
  }

  const rng = createRng(`${seed}:sections`);
  let prevMode: GameMode = 'cube';
  const sections: EnergySection[] = [];
  for (let i = 0; i < sectionCount; i++) {
    const startBeat = i * barBeats;
    const endBeat = Math.min(totalBeats, (i + 1) * barBeats);
    const kind = rawKinds[i];
    const mode = chooseModeForSection(kind, i, prevMode, rng);
    prevMode = mode;
    sections.push({
      index: i,
      kind,
      startBeat,
      endBeat,
      startTimeSec: startBeat * beatDur,
      endTimeSec: endBeat * beatDur,
      avgEnergy: secAvgEnergy[i],
      transientDensity: secAvgDens[i],
      mode,
      speed: chooseSpeedForSection(kind, secAvgEnergy[i], i),
    });
  }

  const sectionStarts = new Set(sections.map((s) => s.startBeat));
  const dropBeatSet = new Set(drops.map((d) => Math.round(d.timeSec / beatDur)));
  const beats: BeatEvent[] = [];
  for (let b = 0; b < totalBeats; b++) {
    const t = b * beatDur;
    const isDrop = dropBeatSet.has(b);
    const isSectionStart = sectionStarts.has(b);
    beats.push({
      timeSec: t,
      beatIndex: b,
      strength: energyCurve[b],
      isDrop: isDrop || undefined,
      isSectionStart: isSectionStart || undefined,
    });
  }

  return {
    analysisSource: 'waveform',
    durationSec,
    bpm,
    timeSignature: [4, 4],
    events: beats,
    beats,
    energyCurve,
    rmsWindows,
    onsets: dedupOnsets,
    drops,
    sections,
  };
}

/**
 * Fast deterministic procedural fallback BeatMap (used immediately before real audio decodes,
 * or if audio decode is unavailable). Follows the EXACT same section/onset/drop contract.
 */
export function analyzeTrackProcedural(seed: string, durationSec: number, bpm: number): BeatMap {
  const safeBpm = Math.max(70, Math.min(185, Math.round(bpm || 128)));
  const safeDur = Math.max(30, durationSec || 180);
  const beatDur = 60 / safeBpm;
  const totalBeats = Math.max(32, Math.floor(safeDur / beatDur));
  const rng = createRng(`${seed}:proc_v2`);

  const barBeats = 16;
  const sectionCount = Math.max(4, Math.ceil(totalBeats / barBeats));
  const rawKinds: SectionKind[] = [];
  for (let i = 0; i < sectionCount; i++) {
    const p = i / Math.max(1, sectionCount - 1);
    if (i === 0) rawKinds.push('intro');
    else if (i === sectionCount - 1) rawKinds.push('outro');
    else if (p < 0.22) rawKinds.push('buildup');
    else if (p < 0.44) rawKinds.push('drop');
    else if (p < 0.58) rawKinds.push('breakdown');
    else if (p < 0.72) rawKinds.push('buildup');
    else rawKinds.push('drop');
  }

  const sections: EnergySection[] = [];
  let prevMode: GameMode = 'cube';
  const energyCurve: number[] = new Array(totalBeats);
  const rmsWindows: EnergyWindow[] = [];
  const onsets: OnsetEvent[] = [];
  const drops: DropMarker[] = [];

  for (let i = 0; i < sectionCount; i++) {
    const startBeat = i * barBeats;
    const endBeat = Math.min(totalBeats, (i + 1) * barBeats);
    const kind = rawKinds[i];
    const mode = chooseModeForSection(kind, i, prevMode, rng);
    prevMode = mode;

    const baseE =
      kind === 'intro' ? 0.3 : kind === 'breakdown' ? 0.34 : kind === 'buildup' ? 0.58 : kind === 'drop' ? 0.84 : 0.28;
    const dens =
      kind === 'drop' ? 0.88 : kind === 'buildup' ? 0.65 : kind === 'breakdown' ? 0.35 : 0.3;

    if (kind === 'drop' && (i === 0 || rawKinds[i - 1] !== 'drop')) {
      drops.push({
        timeSec: startBeat * beatDur,
        energyJump: 0.3,
        densityJump: 0.25,
        strength: 0.88,
      });
    }

    for (let b = startBeat; b < endBeat; b++) {
      const localT = (b - startBeat) / Math.max(1, endBeat - startBeat);
      const slope = kind === 'buildup' ? localT * 0.26 : kind === 'outro' ? -localT * 0.14 : 0;
      const e = clamp01(baseE + slope + (b % 4 === 0 ? 0.08 : -0.04) + (rng() - 0.5) * 0.06);
      energyCurve[b] = e;

      const t = b * beatDur;
      if (kind === 'drop') {
        onsets.push({ timeSec: t, strength: e, band: b % 2 === 0 ? 'kick' : 'snare' });
        if (b % 4 === 3) {
          onsets.push({ timeSec: t + beatDur * 0.5, strength: 0.65, band: 'snare' });
        }
      } else if (kind === 'buildup') {
        onsets.push({ timeSec: t, strength: e, band: b % 2 === 0 ? 'kick' : 'snare' });
      } else if (b % 2 === 0) {
        onsets.push({ timeSec: t, strength: e, band: 'kick' });
      }
    }

    sections.push({
      index: i,
      kind,
      startBeat,
      endBeat,
      startTimeSec: startBeat * beatDur,
      endTimeSec: endBeat * beatDur,
      avgEnergy: baseE,
      transientDensity: dens,
      mode,
      speed: chooseSpeedForSection(kind, baseE, i),
    });
  }

  for (let t = 0; t < safeDur; t += 0.5) {
    const b = Math.min(totalBeats - 1, Math.floor(t / beatDur));
    rmsWindows.push({
      startSec: t,
      endSec: Math.min(safeDur, t + 1),
      rms: energyCurve[b],
      transientDensity: energyCurve[b] * 0.9,
    });
  }

  const sectionStarts = new Set(sections.map((s) => s.startBeat));
  const dropBeatSet = new Set(drops.map((d) => Math.round(d.timeSec / beatDur)));
  const beats: BeatEvent[] = [];
  for (let b = 0; b < totalBeats; b++) {
    beats.push({
      timeSec: b * beatDur,
      beatIndex: b,
      strength: energyCurve[b],
      isDrop: dropBeatSet.has(b) || undefined,
      isSectionStart: sectionStarts.has(b) || undefined,
    });
  }

  return {
    analysisSource: 'procedural',
    durationSec: safeDur,
    bpm: safeBpm,
    timeSignature: [4, 4],
    events: beats,
    beats,
    energyCurve,
    rmsWindows,
    onsets,
    drops,
    sections,
  };
}

/**
 * Browser helper: decodes the REAL audio track (from IndexedDB offline Blob or same-origin stream)
 * using Web Audio API `decodeAudioData` and caches the resulting BeatMap for instant reuse.
 */
export async function decodeAndAnalyzeTrack(params: {
  trackId: string;
  streamUrl?: string;
  offlineBlob?: Blob | null;
  hintBpm?: number;
  signal?: AbortSignal;
}): Promise<BeatMap | null> {
  const { trackId, streamUrl, offlineBlob, hintBpm, signal } = params;

  // 1) Instant memory cache
  const mem = memCache.get(trackId);
  if (mem) return mem;

  // 2) Instant localStorage cache
  try {
    const raw = localStorage.getItem(ANALYSIS_CACHE_PREFIX + trackId);
    if (raw) {
      const parsed = JSON.parse(raw) as BeatMap;
      if (parsed && parsed.analysisSource === 'waveform' && Array.isArray(parsed.sections) && parsed.sections.length > 0) {
        memCache.set(trackId, parsed);
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }

  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  let arrayBuf: ArrayBuffer | null = null;
  try {
    if (offlineBlob) {
      arrayBuf = await offlineBlob.arrayBuffer();
    } else if (streamUrl) {
      const resp = await fetch(streamUrl, { signal, cache: 'force-cache' });
      if (!resp.ok) return null;
      // Guard against gigantic lossless files blowing mobile memory
      const len = Number(resp.headers.get('content-length') || 0);
      if (len > 22 * 1024 * 1024) return null;
      arrayBuf = await resp.arrayBuffer();
    }
  } catch {
    return null;
  }

  if (!arrayBuf || arrayBuf.byteLength < 1024) return null;

  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
    // Downmix to mono Float32Array
    const ch0 = decoded.getChannelData(0);
    let mono: Float32Array;
    if (decoded.numberOfChannels > 1) {
      const ch1 = decoded.getChannelData(1);
      mono = new Float32Array(ch0.length);
      for (let i = 0; i < ch0.length; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;
    } else {
      mono = ch0;
    }

    const beatMap = analyzePcmSignal(trackId, mono, decoded.sampleRate, hintBpm);
    memCache.set(trackId, beatMap);
    try {
      // Keep localStorage payload compact by capping onsets stored if huge
      const compact: BeatMap = {
        ...beatMap,
        onsets: beatMap.onsets.slice(0, 600),
      };
      localStorage.setItem(ANALYSIS_CACHE_PREFIX + trackId, JSON.stringify(compact));
    } catch {
      // ignore quota error
    }
    return beatMap;
  } catch {
    return null;
  } finally {
    ctx.close().catch(() => {});
  }
}

export function analyzeTrack(
  seed: string,
  durationSec: number,
  bpm: number,
  _unused?: number[],
): BeatMap {
  return analyzeTrackProcedural(seed, durationSec, bpm);
}
