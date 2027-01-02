import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Flag, Pause, Play, RotateCcw, X } from 'lucide-react';
import { api, buildStreamUrl } from '../lib/api';
import { getOfflineTrackBlob } from '../lib/offlineCache';
import { getLiveAudioTime, usePlayerStore } from '../store/playerStore';
import {
  BeatMap,
  createInitialPlayerState,
  decodeAndAnalyzeTrack,
  GeneratedBundle,
  generateLevelForTrack,
  generateLevelFromBeatMap,
  GameMode,
  LevelObject,
  PHYSICS,
  PLAYFIELD_HEIGHT,
  PLAYER_SIZE,
  PlayerSimState,
  SectionKind,
  SpeedMultiplier,
  stepPlayer,
  TILE_SIZE,
  timeToWorldX,
  worldXToTime,
} from '../game/gd';

interface GeometryDashModalProps {
  open: boolean;
  bpm: number;
  onClose: () => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface TrailPoint {
  x: number;
  y: number;
}

const MODE_LABEL: Record<GameMode, string> = {
  cube: 'CUBE',
  ship: 'SHIP',
  ball: 'BALL',
  ufo: 'UFO',
  wave: 'WAVE',
};

const MODE_HINT: Record<GameMode, string> = {
  cube: 'Тап / Пробел — прыжок и сферы',
  ship: 'Зажми — набор высоты, отпусти — снижение',
  ball: 'Тап — смена гравитации пол / потолок',
  ufo: 'Тап — короткий рывок вверх в воздухе',
  wave: 'Зажми — вверх по диагонали, отпусти — вниз',
};

function resolveStateAtWorldX(
  objects: readonly LevelObject[],
  targetX: number,
): { mode: GameMode; speed: SpeedMultiplier } {
  let mode: GameMode = 'cube';
  let speed: SpeedMultiplier = 1;
  for (const obj of objects) {
    if (obj.x > targetX) break;
    if (obj.type === 'portal_mode' && obj.mode) mode = obj.mode;
    if (obj.type === 'portal_speed' && obj.speed) speed = obj.speed;
  }
  return { mode, speed };
}

export const GeometryDashModal: React.FC<GeometryDashModalProps> = ({ open, bpm, onClose }) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const ambientColor = usePlayerStore((s) => s.ambientColor);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const seekTo = usePlayerStore((s) => s.seekTo);

  const [resolvedBpm, setResolvedBpm] = useState(bpm >= 60 && bpm <= 210 ? bpm : 128);
  const [hasRealBpm, setHasRealBpm] = useState(bpm >= 60 && bpm <= 210);
  const [decodedBeatMap, setDecodedBeatMap] = useState<BeatMap | null>(null);

  // Zero-lag direct DOM HUD refs (never call setState inside requestAnimationFrame!)
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const pctTextRef = useRef<HTMLSpanElement | null>(null);
  const attemptRef = useRef<HTMLSpanElement | null>(null);
  const bestRef = useRef<HTMLSpanElement | null>(null);
  const modeRef = useRef<HTMLSpanElement | null>(null);
  const speedRef = useRef<HTMLSpanElement | null>(null);
  const sectionRef = useRef<HTMLSpanElement | null>(null);
  const hintRef = useRef<HTMLDivElement | null>(null);
  const validatorRef = useRef<HTMLSpanElement | null>(null);

  const inputRef = useRef({
    holding: false,
    justPressed: false,
  });

  const bundleRef = useRef<GeneratedBundle | null>(null);
  const simRef = useRef<{
    player: PlayerSimState;
    usedIds: Set<string>;
    smoothTime: number;
    accumulator: number;
    invulnTimer: number;
    crashTimer: number;
    flashAlpha: number;
    attempt: number;
    bestPct: number;
    lastCheckpointX: number;
    particles: Particle[];
    waveTrail: TrailPoint[];
    lastDisplayedPct: number;
    lastDisplayedMode: string;
    lastDisplayedSpeed: string;
    lastDisplayedSection: string;
  }>({
    player: createInitialPlayerState(0, 'cube', 1),
    usedIds: new Set<string>(),
    smoothTime: 0,
    accumulator: 0,
    invulnTimer: 0,
    crashTimer: 0,
    flashAlpha: 0,
    attempt: 1,
    bestPct: 0,
    lastCheckpointX: 0,
    particles: [],
    waveTrail: [],
    lastDisplayedPct: -1,
    lastDisplayedMode: '',
    lastDisplayedSpeed: '',
    lastDisplayedSection: '',
  });

  useEffect(() => {
    if (!open || !currentTrack) return;
    if (bpm >= 60 && bpm <= 210) {
      setResolvedBpm(bpm);
      setHasRealBpm(true);
      return;
    }
    let cancelled = false;
    setResolvedBpm(128);
    setHasRealBpm(false);
    api
      .getTrackMetadata(currentTrack.id)
      .then((m) => {
        if (cancelled) return;
        if (m.bpm && m.bpm >= 60 && m.bpm <= 210) {
          setResolvedBpm(m.bpm);
          setHasRealBpm(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, currentTrack?.id, bpm]);

  const handlePressStart = () => {
    inputRef.current.holding = true;
    inputRef.current.justPressed = true;
    if (!usePlayerStore.getState().isPlaying) {
      togglePlay(true);
    }
  };

  const handlePressEnd = () => {
    inputRef.current.holding = false;
  };

  const respawnAt = (targetX: number, resetAttemptCount = false) => {
    const bundle = bundleRef.current;
    if (!bundle) return;
    const sim = simRef.current;
    const { mode, speed } = resolveStateAtWorldX(bundle.level.objects, targetX);
    const t = Math.max(0, worldXToTime(targetX, bundle.timeline));
    seekTo(t);
    sim.smoothTime = t;
    sim.accumulator = 0;
    sim.player = createInitialPlayerState(targetX, mode, speed);
    if (mode === 'ship' || mode === 'ufo' || mode === 'wave') {
      sim.player.y = PLAYFIELD_HEIGHT * 0.5 - PLAYER_SIZE * 0.5;
    }
    sim.usedIds = new Set<string>();
    for (const o of bundle.level.objects) {
      if ((o.type === 'portal_mode' || o.type === 'portal_speed') && o.x < targetX) {
        sim.usedIds.add(o.id);
      }
    }
    sim.crashTimer = 0;
    sim.invulnTimer = 0.8;
    sim.waveTrail = [];
    sim.lastDisplayedMode = '';
    sim.lastDisplayedSpeed = '';
    if (resetAttemptCount) {
      sim.attempt = 1;
      sim.lastCheckpointX = 0;
      if (attemptRef.current) attemptRef.current.textContent = '1';
    }
    togglePlay(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (!e.repeat) handlePressStart();
      } else if (e.code === 'KeyR') {
        respawnAt(simRef.current.lastCheckpointX, false);
      } else if (e.code === 'Escape') {
        onClose();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        handlePressEnd();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [open]);

  // Real waveform Drop & Beat Map decoding in background (IndexedDB offline blob or same-origin stream)
  useEffect(() => {
    if (!open || !currentTrack) {
      setDecodedBeatMap(null);
      return;
    }
    const isPreview = usePlayerStore.getState().isPreview;
    if (isPreview) {
      setDecodedBeatMap(null);
      return;
    }
    let cancelled = false;
    const ac = new AbortController();
    setDecodedBeatMap(null);

    (async () => {
      try {
        const offlineBlob = await getOfflineTrackBlob(currentTrack.id).catch(() => null);
        if (cancelled) return;
        const bm = await decodeAndAnalyzeTrack({
          trackId: currentTrack.id,
          offlineBlob,
          streamUrl: offlineBlob ? undefined : buildStreamUrl(currentTrack.id),
          hintBpm: resolvedBpm,
          signal: ac.signal,
        });
        if (!cancelled && bm && bm.analysisSource === 'waveform') {
          setDecodedBeatMap(bm);
          setResolvedBpm(bm.bpm);
          setHasRealBpm(true);
        }
      } catch {
        // Keep clean procedural fallback
      }
    })();

    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [open, currentTrack?.id]);

  // Main silky-smooth 60/120fps phase-locked loop driven by the 6-layer generator
  useEffect(() => {
    if (!open || !currentTrack) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const bestKey = `fs_gd_best_${currentTrack.id}`;
    let savedBest = 0;
    try {
      savedBest = Number(localStorage.getItem(bestKey) || 0) || 0;
    } catch {
      savedBest = 0;
    }

    const durInit = usePlayerStore.getState().duration || currentTrack.duration_sec || 180;
    const bundle = decodedBeatMap
      ? generateLevelFromBeatMap({
          seed: currentTrack.id,
          beatMap: decodedBeatMap,
          ambientColor: ambientColor || undefined,
        })
      : generateLevelForTrack({
          seed: currentTrack.id,
          durationSec: durInit,
          bpm: resolvedBpm,
          ambientColor: ambientColor || undefined,
        });
    bundleRef.current = bundle;

    const initTime = getLiveAudioTime();
    const initX = timeToWorldX(initTime, bundle.timeline);
    const { mode: initMode, speed: initSpeed } = resolveStateAtWorldX(bundle.level.objects, initX);

    const sim = simRef.current;
    sim.player = createInitialPlayerState(initX, initMode, initSpeed);
    sim.usedIds = new Set<string>();
    for (const o of bundle.level.objects) {
      if ((o.type === 'portal_mode' || o.type === 'portal_speed') && o.x < initX) {
        sim.usedIds.add(o.id);
      }
    }
    sim.smoothTime = initTime;
    sim.accumulator = 0;
    sim.invulnTimer = 0.7;
    sim.crashTimer = 0;
    sim.flashAlpha = 0;
    sim.attempt = 1;
    sim.bestPct = savedBest;
    sim.lastCheckpointX = 0;
    sim.particles = [];
    sim.waveTrail = [];
    sim.lastDisplayedPct = -1;
    sim.lastDisplayedMode = '';
    sim.lastDisplayedSpeed = '';
    sim.lastDisplayedSection = '';

    if (attemptRef.current) attemptRef.current.textContent = '1';
    if (bestRef.current) bestRef.current.textContent = `${savedBest}%`;
    if (validatorRef.current) {
      const { repairedCount, totalSections } = bundle.validation;
      const srcTag =
        bundle.beatMap.analysisSource === 'waveform'
          ? `WAV · ${bundle.beatMap.drops.length} др.`
          : 'АВТО';
      validatorRef.current.textContent =
        repairedCount > 0
          ? `${srcTag} · секций ${totalSections} · фикс ${repairedCount}`
          : `${srcTag} · секций ${totalSections}`;
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const objects = bundle.level.objects;
    const checkpoints = bundle.level.checkpointsX;
    const decorSections = bundle.decor.sections;
    const shakeTriggers = bundle.decor.shakeTriggers;
    const pulseTriggers = bundle.decor.pulseTriggers;
    const accents = bundle.decor.accentForMode;
    const SECTION_COLORS: Record<SectionKind, string> = {
      intro: '#A1A1A6',
      breakdown: '#38bdf8',
      buildup: '#fbbf24',
      drop: '#f43f5e',
      outro: '#A1A1A6',
    };

    let raf = 0;
    let lastTs = performance.now();

    const frame = (ts: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.032, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const W = window.innerWidth;
      const H = window.innerHeight;
      const groundY = Math.floor(H * 0.78);
      const ceilingMarginTop = Math.floor(H * 0.16);
      const availableH = Math.max(200, groundY - ceilingMarginTop);
      const scale = Math.min(availableH / PLAYFIELD_HEIGHT, Math.max(0.68, W / 420));
      const ceilingY = groundY - PLAYFIELD_HEIGHT * scale;
      const playerScreenX = Math.floor(W * 0.22);

      const state = usePlayerStore.getState();
      const hwTime = getLiveAudioTime();
      const rate = state.playbackRate || 1;
      const dur = Math.max(1, state.duration || currentTrack.duration_sec || 180);

      // Silky PLL clock locked to real hardware audioEl.currentTime
      if (state.isPlaying) {
        sim.smoothTime += dt * rate;
        const drift = hwTime - sim.smoothTime;
        if (Math.abs(drift) > 0.22) {
          sim.smoothTime = hwTime;
          // Hard seek detected — resync world x & active portals cleanly
          const snapX = timeToWorldX(hwTime, bundle.timeline);
          const resolved = resolveStateAtWorldX(objects, snapX);
          sim.player.x = snapX;
          sim.player.mode = resolved.mode;
          sim.player.speed = resolved.speed;
          sim.waveTrail = [];
          sim.usedIds.clear();
          for (const o of objects) {
            if ((o.type === 'portal_mode' || o.type === 'portal_speed') && o.x < snapX) {
              sim.usedIds.add(o.id);
            }
          }
        } else {
          sim.smoothTime += drift * Math.min(1, dt * 6);
        }
      } else {
        sim.smoothTime = hwTime;
      }

      const curTime = sim.smoothTime;
      const curBeat = curTime * (resolvedBpm / 60);
      const beatFrac = curBeat - Math.floor(curBeat);
      let pulse = Math.pow(1 - beatFrac, 3) * 0.45;
      // Layer 6 real kick/snare/drop pulse triggers
      for (const ptr of pulseTriggers) {
        const dtP = curTime - ptr.timeSec;
        if (dtP >= 0 && dtP <= 0.22) {
          const boost = Math.pow(1 - dtP / 0.22, 2) * ptr.strength * (ptr.band === 'drop' ? 1.1 : 0.78);
          if (boost > pulse) pulse = boost;
        }
        if (ptr.timeSec > curTime + 0.05) break;
      }
      pulse = Math.min(1, pulse);
      const worldX = timeToWorldX(curTime, bundle.timeline);

      // Update latest passed checkpoint
      for (let i = checkpoints.length - 1; i >= 0; i--) {
        if (worldX >= checkpoints[i]) {
          sim.lastCheckpointX = checkpoints[i];
          break;
        }
      }

      // Active section decor (Layer 6 — strictly cosmetic)
      let activeDecor = decorSections[0];
      for (let i = 1; i < decorSections.length; i++) {
        if (curTime >= decorSections[i].startTimeSec) activeDecor = decorSections[i];
        else break;
      }
      const modeAccent = accents[sim.player.mode] || activeDecor?.accent || '#1ED760';

      // Camera shake from Layer 6 triggers
      let shakeX = 0;
      let shakeY = 0;
      for (const tr of shakeTriggers) {
        const dtTr = curTime - tr.timeSec;
        if (dtTr >= 0 && dtTr <= tr.durationSec) {
          const amp = (1 - dtTr / tr.durationSec) * tr.intensity * 7;
          shakeX += Math.sin(ts * 0.09) * amp;
          shakeY += Math.cos(ts * 0.11) * amp;
        }
      }

      const worldToScreenX = (wx: number) => playerScreenX + (wx - worldX) * scale;
      const worldToScreenY = (wy: number) => groundY - wy * scale;

      const spawnBurst = (c1: string, c2: string, n: number, wx: number, wy: number) => {
        const sx = worldToScreenX(wx);
        const sy = worldToScreenY(wy);
        for (let i = 0; i < n; i++) {
          const ang = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.35;
          const spd = 95 + Math.random() * 260;
          sim.particles.push({
            x: sx,
            y: sy,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 30,
            life: 0.36 + Math.random() * 0.25,
            maxLife: 0.61,
            size: 3 + Math.random() * 4,
            color: i % 2 === 0 ? c1 : c2,
          });
        }
      };

      if (sim.flashAlpha > 0) sim.flashAlpha = Math.max(0, sim.flashAlpha - dt * 1.6);
      if (sim.invulnTimer > 0) sim.invulnTimer = Math.max(0, sim.invulnTimer - dt);

      // Fixed-timestep simulation using shared stepPlayer() (identical to Validator!)
      if (state.isPlaying && sim.crashTimer <= 0) {
        // Keep player X locked directly to rhythm timeline
        sim.player.x = worldX;
        sim.accumulator = Math.min(0.05, sim.accumulator + dt);

        let inpJustPressed = inputRef.current.justPressed;
        inputRef.current.justPressed = false;

        while (sim.accumulator >= PHYSICS.fixedDt) {
          sim.accumulator -= PHYSICS.fixedDt;
          const events = stepPlayer(
            sim.player,
            { holding: inputRef.current.holding, justPressed: inpJustPressed },
            PHYSICS.fixedDt,
            objects,
            sim.usedIds,
            {
              advanceX: false, // horizontal position locked to audio timeline
              ignoreHazards: sim.invulnTimer > 0,
            },
          );
          inpJustPressed = false;

          for (const ev of events) {
            if (ev.type === 'jump') {
              spawnBurst(modeAccent, '#FFFFFF', 5, sim.player.x + PLAYER_SIZE * 0.5, sim.player.y);
            } else if (ev.type === 'pad') {
              spawnBurst(ev.color, '#FFFFFF', 10, ev.x, ev.y);
            } else if (ev.type === 'orb') {
              spawnBurst(ev.color, '#FFFFFF', 12, ev.x, ev.y);
            } else if (ev.type === 'portal_mode') {
              spawnBurst(accents[ev.mode], '#FFFFFF', 16, ev.x, ev.y);
              sim.waveTrail = [];
            } else if (ev.type === 'portal_speed') {
              spawnBurst('#FFFFFF', modeAccent, 12, ev.x, ev.y);
            } else if (ev.type === 'crash') {
              sim.crashTimer = 0.42;
              sim.flashAlpha = 0.34;
              sim.attempt += 1;
              sim.player.dead = false;
              sim.waveTrail = [];
              if (attemptRef.current) attemptRef.current.textContent = String(sim.attempt);
              if (hintRef.current) {
                hintRef.current.textContent = `Столкновение — попытка ${sim.attempt}`;
              }
              spawnBurst(
                modeAccent,
                '#FFFFFF',
                22,
                sim.player.x + PLAYER_SIZE * 0.5,
                sim.player.y + PLAYER_SIZE * 0.5,
              );
              break;
            }
          }
          if (sim.crashTimer > 0) break;
        }

        // Record wave ribbon trail
        if (sim.player.mode === 'wave') {
          sim.waveTrail.push({
            x: sim.player.x + PLAYER_SIZE * 0.35,
            y: sim.player.y + PLAYER_SIZE * 0.5,
          });
          if (sim.waveTrail.length > 52) sim.waveTrail.shift();
        } else if (sim.waveTrail.length > 0) {
          sim.waveTrail.length = 0;
        }
      } else if (sim.crashTimer > 0) {
        sim.crashTimer -= dt;
        sim.player.x = worldX;
        if (sim.crashTimer <= 0) {
          const resolved = resolveStateAtWorldX(objects, worldX);
          sim.player.mode = resolved.mode;
          sim.player.speed = resolved.speed;
          sim.player.vy = 0;
          sim.player.angle = 0;
          sim.player.gravDir = 1;
          sim.player.y =
            resolved.mode === 'ship' || resolved.mode === 'ufo' || resolved.mode === 'wave'
              ? PLAYFIELD_HEIGHT * 0.5 - PLAYER_SIZE * 0.5
              : 0;
          sim.player.onSurface = sim.player.y === 0;
          sim.invulnTimer = 1.25; // fair ghost recovery while music keeps playing
        }
      }

      // Direct DOM HUD updates (ZERO React re-render!)
      const curPct = Math.min(100, Math.round((curTime / dur) * 100));
      if (curPct !== sim.lastDisplayedPct) {
        sim.lastDisplayedPct = curPct;
        if (progressBarRef.current) progressBarRef.current.style.width = `${curPct}%`;
        if (pctTextRef.current) pctTextRef.current.textContent = `${curPct}%`;
        if (curPct > sim.bestPct) {
          sim.bestPct = curPct;
          if (bestRef.current) bestRef.current.textContent = `${curPct}%`;
          try {
            localStorage.setItem(bestKey, String(curPct));
          } catch {
            // ignore
          }
        }
      }

      const modeLbl = MODE_LABEL[sim.player.mode];
      if (modeLbl !== sim.lastDisplayedMode) {
        sim.lastDisplayedMode = modeLbl;
        if (modeRef.current) {
          modeRef.current.textContent = modeLbl;
          modeRef.current.style.color = modeAccent;
          modeRef.current.style.borderColor = `${modeAccent}66`;
        }
        if (hintRef.current && sim.crashTimer <= 0) {
          hintRef.current.textContent = MODE_HINT[sim.player.mode];
        }
      }

      const spdLbl = `${sim.player.speed}×`;
      if (spdLbl !== sim.lastDisplayedSpeed) {
        sim.lastDisplayedSpeed = spdLbl;
        if (speedRef.current) speedRef.current.textContent = spdLbl;
      }

      const secKind = activeDecor?.kind || 'intro';
      if (secKind !== sim.lastDisplayedSection) {
        sim.lastDisplayedSection = secKind;
        if (sectionRef.current) {
          sectionRef.current.textContent = secKind.toUpperCase();
          sectionRef.current.style.color = SECTION_COLORS[secKind];
        }
      }

      // --- RENDER ---
      ctx.save();
      ctx.translate(shakeX, shakeY);

      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, activeDecor?.bgTop || ambientColor || '#112f1d');
      bg.addColorStop(0.75, '#121212');
      bg.addColorStop(1, activeDecor?.bgBottom || '#09090b');
      ctx.fillStyle = bg;
      ctx.fillRect(-16, -16, W + 32, H + 32);

      // Subtle beat pulse wash
      if (pulse > 0.04) {
        ctx.fillStyle = `${modeAccent}${Math.floor(pulse * 22)
          .toString(16)
          .padStart(2, '0')}`;
        ctx.fillRect(0, 0, W, H);
      }

      // Parallax background motif (Layer 6 decor per section)
      const motif = activeDecor?.motif || 'grid';
      const bgStep = 64;
      const bgOff = (worldX * 0.22 * scale) % bgStep;
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      if (motif === 'grid' || motif === 'waves') {
        for (let gx = -bgOff; gx < W; gx += bgStep) {
          ctx.beginPath();
          ctx.moveTo(gx, ceilingY);
          ctx.lineTo(gx, groundY);
          ctx.stroke();
        }
        for (let gy = ceilingY; gy <= groundY; gy += bgStep) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(W, gy);
          ctx.stroke();
        }
      } else if (motif === 'diamonds') {
        for (let gx = -bgOff; gx < W + bgStep; gx += bgStep * 1.4) {
          for (let gy = ceilingY + 32; gy < groundY; gy += bgStep * 1.4) {
            const r = 14 + pulse * 5;
            ctx.beginPath();
            ctx.moveTo(gx, gy - r);
            ctx.lineTo(gx + r, gy);
            ctx.lineTo(gx, gy + r);
            ctx.lineTo(gx - r, gy);
            ctx.closePath();
            ctx.stroke();
          }
        }
      } else if (motif === 'rings') {
        for (let gx = -bgOff; gx < W + bgStep; gx += bgStep * 1.8) {
          ctx.beginPath();
          ctx.arc(gx, (ceilingY + groundY) * 0.5, 42 + pulse * 14, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        // stars
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        for (let i = 0; i < 26; i++) {
          const sx = ((i * 173 - worldX * 0.14 * scale) % (W + 40) + (W + 40)) % (W + 40) - 20;
          const sy = ceilingY + ((i * 97) % Math.max(40, groundY - ceilingY - 20));
          ctx.fillRect(sx, sy, 2, 2);
        }
      }

      // Beat-synced equalizer skyline behind ground
      const barCount = 18;
      const barW = W / barCount;
      ctx.fillStyle = `${modeAccent}22`;
      for (let i = 0; i < barCount; i++) {
        const wave = 0.3 + 0.7 * Math.abs(Math.sin(curBeat * 0.8 + i * 0.52));
        const bh = 10 + wave * 34 * (0.4 + pulse * 0.6);
        ctx.fillRect(i * barW + 2, groundY - bh, barW - 4, bh);
      }

      // Ceiling rail
      ctx.fillStyle = '#0e0e10';
      ctx.fillRect(0, 0, W, ceilingY);
      ctx.fillStyle = modeAccent;
      ctx.globalAlpha = 0.75;
      ctx.fillRect(0, ceilingY - 2, W, 2 + pulse * 1.5);
      ctx.globalAlpha = 1;

      // Floor
      ctx.fillStyle = '#0e0e10';
      ctx.fillRect(0, groundY, W, H - groundY);
      const floorStep = TILE_SIZE * 2 * scale;
      const floorOff = (worldX * scale) % floorStep;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      for (let fx = -floorOff; fx < W; fx += floorStep) {
        ctx.beginPath();
        ctx.moveTo(fx, groundY);
        ctx.lineTo(fx, H);
        ctx.stroke();
      }
      ctx.fillStyle = modeAccent;
      ctx.fillRect(0, groundY - 2, W, 2 + pulse * 2.5);

      // Draw Checkpoint Flags
      for (const cpX of checkpoints) {
        const sx = worldToScreenX(cpX);
        if (sx < -40 || sx > W + 40) continue;
        const active = cpX <= sim.lastCheckpointX;
        ctx.save();
        ctx.translate(sx, groundY - 12 * scale);
        ctx.rotate(Math.PI / 4);
        const fs = 8 * scale;
        ctx.fillStyle = active ? '#1ED760' : 'rgba(255,255,255,0.35)';
        ctx.fillRect(-fs / 2, -fs / 2, fs, fs);
        ctx.restore();
      }

      // Draw LevelObjects from GeneratedLevel
      const tilePx = TILE_SIZE * scale;
      for (const obj of objects) {
        const ox = worldToScreenX(obj.x);
        if (ox < -tilePx * 2 || ox > W + tilePx * 2) continue;

        if (obj.type === 'block') {
          const oy = worldToScreenY(obj.y + TILE_SIZE);
          ctx.fillStyle = '#161618';
          ctx.fillRect(ox, oy, tilePx, tilePx);
          ctx.strokeStyle = modeAccent;
          ctx.lineWidth = 2;
          ctx.strokeRect(ox + 1, oy + 1, tilePx - 2, tilePx - 2);
          ctx.fillStyle = 'rgba(255,255,255,0.04)';
          ctx.fillRect(ox + 4, oy + 4, tilePx - 8, tilePx - 8);
        } else if (obj.type === 'spike') {
          const inverted = (obj.rotation ?? 0) === 180;
          const oyBottom = worldToScreenY(obj.y);
          const oyTop = worldToScreenY(obj.y + TILE_SIZE);
          ctx.beginPath();
          if (inverted) {
            ctx.moveTo(ox + 2, oyTop);
            ctx.lineTo(ox + tilePx * 0.5, oyBottom - 2);
            ctx.lineTo(ox + tilePx - 2, oyTop);
          } else {
            ctx.moveTo(ox + 2, oyBottom);
            ctx.lineTo(ox + tilePx * 0.5, oyTop + 2);
            ctx.lineTo(ox + tilePx - 2, oyBottom);
          }
          ctx.closePath();
          ctx.fillStyle = '#0d0d0f';
          ctx.fill();
          ctx.strokeStyle = '#EDEDED';
          ctx.lineWidth = 2;
          ctx.stroke();
        } else if (obj.type === 'pad_yellow') {
          const oyBottom = worldToScreenY(obj.y);
          ctx.fillStyle = '#facc15';
          ctx.fillRect(ox + 2, oyBottom - 7 * scale, tilePx - 4, 7 * scale);
          ctx.globalAlpha = 0.35 + pulse * 0.35;
          ctx.fillRect(ox, oyBottom - (14 + pulse * 5) * scale, tilePx, 6 * scale);
          ctx.globalAlpha = 1;
        } else if (obj.type === 'orb_yellow' || obj.type === 'orb_pink') {
          const cx = ox + tilePx * 0.5;
          const cy = worldToScreenY(obj.y + TILE_SIZE * 0.5);
          const col = obj.type === 'orb_pink' ? '#f472b6' : '#facc15';
          const r = (13 + pulse * 3) * scale;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.strokeStyle = col;
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
        } else if (obj.type === 'portal_mode' && obj.mode) {
          const col = accents[obj.mode];
          ctx.fillStyle = col;
          ctx.globalAlpha = 0.2;
          ctx.fillRect(ox, ceilingY, tilePx * 0.65, groundY - ceilingY);
          ctx.globalAlpha = 1;
          ctx.strokeStyle = col;
          ctx.lineWidth = 3;
          ctx.strokeRect(ox + tilePx * 0.12, ceilingY + 2, tilePx * 0.4, groundY - ceilingY - 4);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 ${Math.max(10, Math.round(11 * scale))}px Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(MODE_LABEL[obj.mode], ox + tilePx * 0.32, ceilingY + 18);
        } else if (obj.type === 'portal_speed' && obj.speed) {
          const col = '#FFFFFF';
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.5;
          ctx.globalAlpha = 0.85;
          ctx.strokeRect(ox + tilePx * 0.16, ceilingY + 4, tilePx * 0.32, groundY - ceilingY - 8);
          ctx.globalAlpha = 1;
          ctx.fillStyle = '#facc15';
          ctx.font = `700 ${Math.max(10, Math.round(12 * scale))}px Inter, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(`${obj.speed}×`, ox + tilePx * 0.32, ceilingY + 34);
        }
      }

      // Wave diagonal ribbon trail
      if (sim.waveTrail.length > 1) {
        ctx.beginPath();
        for (let i = 0; i < sim.waveTrail.length; i++) {
          const tp = sim.waveTrail[i];
          const tx = worldToScreenX(tp.x);
          const ty = worldToScreenY(tp.y);
          if (i === 0) ctx.moveTo(tx, ty);
          else ctx.lineTo(tx, ty);
        }
        ctx.strokeStyle = accents.wave;
        ctx.lineWidth = Math.max(3, 5 * scale);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      // Particles
      for (let i = sim.particles.length - 1; i >= 0; i--) {
        const pt = sim.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          sim.particles.splice(i, 1);
          continue;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 420 * dt;
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
      }
      ctx.globalAlpha = 1;

      // Player Avatar (all 5 modes!)
      if (sim.crashTimer <= 0) {
        const pSizePx = PLAYER_SIZE * scale;
        const cx = playerScreenX + pSizePx * 0.5;
        const cy = worldToScreenY(sim.player.y + PLAYER_SIZE * 0.5);
        const blink = sim.invulnTimer > 0 && Math.floor(sim.invulnTimer * 18) % 2 === 0;
        ctx.save();
        ctx.globalAlpha = blink ? 0.55 : 1;
        ctx.translate(cx, cy);
        ctx.rotate(sim.player.angle);

        if (sim.player.mode === 'ship') {
          ctx.beginPath();
          ctx.moveTo(pSizePx * 0.65, 0);
          ctx.lineTo(-pSizePx * 0.52, -pSizePx * 0.42);
          ctx.lineTo(-pSizePx * 0.25, 0);
          ctx.lineTo(-pSizePx * 0.52, pSizePx * 0.42);
          ctx.closePath();
          ctx.fillStyle = accents.ship;
          ctx.fill();
          ctx.strokeStyle = '#121212';
          ctx.lineWidth = 2;
          ctx.stroke();
        } else if (sim.player.mode === 'ball') {
          ctx.beginPath();
          ctx.arc(0, 0, pSizePx * 0.48, 0, Math.PI * 2);
          ctx.fillStyle = accents.ball;
          ctx.fill();
          ctx.strokeStyle = '#121212';
          ctx.lineWidth = 2.5;
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(-pSizePx * 0.35, 0);
          ctx.lineTo(pSizePx * 0.35, 0);
          ctx.moveTo(0, -pSizePx * 0.35);
          ctx.lineTo(0, pSizePx * 0.35);
          ctx.stroke();
        } else if (sim.player.mode === 'ufo') {
          ctx.fillStyle = accents.ufo;
          ctx.beginPath();
          ctx.ellipse(0, pSizePx * 0.14, pSizePx * 0.56, pSizePx * 0.24, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#121212';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, -pSizePx * 0.04, pSizePx * 0.28, Math.PI, 0);
          ctx.fillStyle = '#FFFFFF';
          ctx.fill();
          ctx.stroke();
        } else if (sim.player.mode === 'wave') {
          ctx.beginPath();
          ctx.moveTo(pSizePx * 0.58, 0);
          ctx.lineTo(-pSizePx * 0.42, -pSizePx * 0.38);
          ctx.lineTo(-pSizePx * 0.2, 0);
          ctx.lineTo(-pSizePx * 0.42, pSizePx * 0.38);
          ctx.closePath();
          ctx.fillStyle = accents.wave;
          ctx.fill();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.stroke();
        } else {
          // Cube
          ctx.fillStyle = sim.player.gravDir === -1 ? '#c084fc' : accents.cube;
          ctx.fillRect(-pSizePx / 2, -pSizePx / 2, pSizePx, pSizePx);
          ctx.strokeStyle = '#121212';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(-pSizePx / 2 + 1, -pSizePx / 2 + 1, pSizePx - 2, pSizePx - 2);
          ctx.fillStyle = '#121212';
          const eye = pSizePx * 0.18;
          ctx.fillRect(-pSizePx * 0.24, -pSizePx * 0.2, eye, eye);
          ctx.fillRect(pSizePx * 0.08, -pSizePx * 0.2, eye, eye);
          ctx.fillRect(-pSizePx * 0.26, pSizePx * 0.1, pSizePx * 0.52, pSizePx * 0.14);
        }

        ctx.restore();
      }

      if (sim.flashAlpha > 0) {
        ctx.fillStyle = `rgba(255,255,255,${sim.flashAlpha})`;
        ctx.fillRect(-16, -16, W + 32, H + 32);
      }

      ctx.restore();
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [open, currentTrack?.id, resolvedBpm, ambientColor, decodedBeatMap]);

  return (
    <AnimatePresence>
      {open && currentTrack && (
        <motion.div
          key="geometry-dash-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[110] bg-[#121212] no-select overflow-hidden touch-none"
          onPointerDown={handlePressStart}
          onPointerUp={handlePressEnd}
          onPointerCancel={handlePressEnd}
          onPointerLeave={handlePressEnd}
        >
          <canvas ref={canvasRef} className="block w-full h-full touch-none" />

          {/* Top HUD */}
          <div
            className="fixed top-0 left-0 right-0 px-4 flex items-center justify-between gap-2 pointer-events-none"
            style={{ paddingTop: 'calc(var(--safe-top) + 12px)' }}
          >
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-white truncate flex items-center gap-1.5">
                <span className="truncate">{currentTrack.title}</span>
                <span
                  ref={modeRef}
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-black/50 border border-white/15 text-[#1ED760] shrink-0"
                >
                  CUBE
                </span>
                <span
                  ref={speedRef}
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-black/50 border border-white/15 text-[#facc15] shrink-0 tabular-nums"
                >
                  1×
                </span>
                <span
                  ref={sectionRef}
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-black/50 border border-white/15 text-white/75 shrink-0"
                >
                  INTRO
                </span>
              </div>
              <div className="text-[11px] text-white/75 tabular-nums flex items-center gap-1.5 flex-wrap">
                <span>
                  {resolvedBpm} BPM{hasRealBpm ? '' : ' (авто)'}
                </span>
                <span>·</span>
                <span>
                  Попытка <span ref={attemptRef}>1</span>
                </span>
                <span>·</span>
                <span>
                  Рекорд <span ref={bestRef}>0%</span>
                </span>
                <span>·</span>
                <span ref={validatorRef} className="text-white/55" />
              </div>
            </div>

            <div
              className="flex items-center gap-1.5 pointer-events-auto shrink-0"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => respawnAt(simRef.current.lastCheckpointX, false)}
                aria-label="К чекпоинту"
                title="К чекпоинту (R)"
                className="w-9 h-9 rounded bg-black/45 border border-white/15 flex items-center justify-center text-[#1ED760] active:bg-black/65"
              >
                <Flag className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => respawnAt(0, true)}
                aria-label="С начала"
                className="w-9 h-9 rounded bg-black/45 border border-white/15 flex items-center justify-center text-white active:bg-black/65"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => togglePlay()}
                aria-label={isPlaying ? 'Пауза' : 'Играть'}
                className="w-9 h-9 rounded bg-black/45 border border-white/15 flex items-center justify-center text-white active:bg-black/65"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-white" />
                ) : (
                  <Play className="w-4 h-4 fill-white ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="w-9 h-9 rounded bg-black/45 border border-white/15 flex items-center justify-center text-white active:bg-black/65"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div
            className="fixed left-5 right-5 pointer-events-none flex items-center gap-3"
            style={{ top: 'calc(var(--safe-top) + 64px)' }}
          >
            <div className="flex-1 h-1.5 rounded-full bg-black/45 overflow-hidden border border-white/10">
              <div ref={progressBarRef} className="h-full bg-[#1ED760]" style={{ width: '0%' }} />
            </div>
            <span
              ref={pctTextRef}
              className="text-[12px] font-medium text-white tabular-nums w-9 text-right"
            >
              0%
            </span>
          </div>

          <div
            ref={hintRef}
            className="fixed bottom-0 left-0 right-0 text-center text-[12px] text-white/65 pointer-events-none"
            style={{ paddingBottom: 'calc(var(--safe-bottom) + 18px)' }}
          >
            {MODE_HINT.cube}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
