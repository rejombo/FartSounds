import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import { api } from '../lib/api';
import { getLiveAudioTime, usePlayerStore } from '../store/playerStore';

interface GeometryDashModalProps {
  open: boolean;
  bpm: number;
  onClose: () => void;
}

type ObstacleKind =
  | 'spike'
  | 'double'
  | 'triple'
  | 'ceilingSpike'
  | 'block'
  | 'pillar'
  | 'yellowPad'
  | 'pinkPad'
  | 'redPad'
  | 'yellowOrb'
  | 'greenOrb'
  | 'redOrb'
  | 'gravityPortal'
  | 'shipPortal'
  | 'cubePortal'
  | 'gate';

interface Obstacle {
  beat: number;
  kind: ObstacleKind;
  elev?: number; // elevation in playerSize units above active floor
  gapY?: number; // 0..1 fraction for ship gates
  gapH?: number; // fraction of playable height
  used?: boolean;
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

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRand(seed: number): () => number {
  let s = seed || 1;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates an authentic, varied, challenging Geometry Dash level synced to the song's beats:
 *  - Pads: Yellow (high), Pink (quick hop), Red (mega blast!)
 *  - Orbs: Yellow (mid-air jump), Green (gravity flip!), Red (super mid-air blast!)
 *  - Structures: Single/double/triple spikes, ceiling spikes, stepping blocks, pillars
 *  - Portals: Ship portal, Cube portal, Gravity flip portal
 */
function buildLevelForTrack(trackId: string, durationSec: number, bpm: number): Obstacle[] {
  const rand = seededRand(hashSeed(trackId));
  const totalBeats = Math.max(60, Math.ceil((durationSec || 180) * (bpm / 60)));
  const obs: Obstacle[] = [];

  const shipStart = Math.floor(totalBeats * 0.34);
  const shipEnd = Math.floor(totalBeats * 0.56);
  const gravStart = Math.floor(totalBeats * 0.68);
  const gravEnd = Math.floor(totalBeats * 0.84);

  // Phase 1: Cube Intro (varied pads, orbs, staircases, spikes)
  let b = 6;
  while (b < shipStart - 4) {
    const r = rand();
    if (r < 0.2) {
      obs.push({ beat: b, kind: 'spike' });
      b += rand() < 0.4 ? 3 : 4;
    } else if (r < 0.36) {
      obs.push({ beat: b, kind: 'double' });
      b += 4.5;
    } else if (r < 0.5) {
      // Yellow jump pad launching over double/triple spike!
      obs.push({ beat: b, kind: 'yellowPad' });
      obs.push({ beat: b + 1.4, kind: 'double' });
      obs.push({ beat: b + 2.8, kind: 'block', elev: 0.9 });
      b += 6;
    } else if (r < 0.64) {
      // Red mega pad launching over triple spike + pillar!
      obs.push({ beat: b, kind: 'redPad' });
      obs.push({ beat: b + 1.4, kind: 'triple' });
      obs.push({ beat: b + 3.2, kind: 'pillar', elev: 1.5 });
      b += 6.5;
    } else if (r < 0.78) {
      // Mid-air Yellow Orb jump over spikes
      obs.push({ beat: b, kind: 'spike' });
      obs.push({ beat: b + 1.3, kind: 'yellowOrb', elev: 1.6 });
      obs.push({ beat: b + 2.2, kind: 'double' });
      b += 5.5;
    } else if (r < 0.9) {
      // Staircase climb
      obs.push({ beat: b, kind: 'block', elev: 0 });
      obs.push({ beat: b + 2, kind: 'pillar', elev: 0 });
      obs.push({ beat: b + 4, kind: 'pinkPad' });
      b += 6.5;
    } else {
      // Red Orb burst over triple spike
      obs.push({ beat: b, kind: 'redOrb', elev: 1.4 });
      obs.push({ beat: b + 1.2, kind: 'triple' });
      b += 5;
    }
  }

  // Phase 2: Ship Portal & Flying Gate Corridor
  obs.push({ beat: shipStart, kind: 'shipPortal' });
  let sb = shipStart + 5;
  let lastGap = 0.48;
  while (sb < shipEnd - 4) {
    const nextGap = Math.max(0.24, Math.min(0.72, lastGap + (rand() - 0.5) * 0.34));
    obs.push({ beat: sb, kind: 'gate', gapY: nextGap, gapH: 0.31 });
    lastGap = nextGap;
    sb += 4.5;
  }
  obs.push({ beat: shipEnd, kind: 'cubePortal' });

  // Phase 3: Cube + Green Gravity Orbs
  let gb = shipEnd + 5;
  while (gb < gravStart - 3) {
    const r = rand();
    if (r < 0.35) {
      obs.push({ beat: gb, kind: 'double' });
      gb += 4;
    } else if (r < 0.65) {
      obs.push({ beat: gb, kind: 'pinkPad' });
      obs.push({ beat: gb + 1.4, kind: 'spike' });
      obs.push({ beat: gb + 2.8, kind: 'yellowOrb', elev: 1.7 });
      obs.push({ beat: gb + 3.8, kind: 'double' });
      gb += 7;
    } else {
      obs.push({ beat: gb, kind: 'redPad' });
      obs.push({ beat: gb + 1.5, kind: 'triple' });
      gb += 5.5;
    }
  }

  // Phase 4: Gravity-Flip Tunnel (inverted spikes + green orbs!)
  obs.push({ beat: gravStart, kind: 'gravityPortal' });
  let fb = gravStart + 4;
  while (fb < gravEnd - 3) {
    obs.push({ beat: fb, kind: 'ceilingSpike' });
    if (rand() < 0.45) {
      obs.push({ beat: fb + 2.2, kind: 'greenOrb', elev: 1.7 });
      obs.push({ beat: fb + 3.6, kind: 'spike' });
      fb += 6.5;
    } else {
      fb += 3.8;
    }
  }
  obs.push({ beat: gravEnd, kind: 'gravityPortal' });

  // Phase 5: Intense Finale Drop
  let eb = gravEnd + 4;
  while (eb < totalBeats - 4) {
    const r = rand();
    if (r < 0.35) {
      obs.push({ beat: eb, kind: 'triple' });
      eb += 4.5;
    } else if (r < 0.68) {
      obs.push({ beat: eb, kind: 'redOrb', elev: 1.5 });
      obs.push({ beat: eb + 1.3, kind: 'double' });
      obs.push({ beat: eb + 2.9, kind: 'yellowPad' });
      obs.push({ beat: eb + 4.1, kind: 'triple' });
      eb += 7;
    } else {
      obs.push({ beat: eb, kind: 'pillar', elev: 0 });
      obs.push({ beat: eb + 2.2, kind: 'double' });
      eb += 5;
    }
  }

  return obs;
}

export const GeometryDashModal: React.FC<GeometryDashModalProps> = ({ open, bpm, onClose }) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const ambientColor = usePlayerStore((s) => s.ambientColor);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const seekTo = usePlayerStore((s) => s.seekTo);

  const [resolvedBpm, setResolvedBpm] = useState(bpm >= 60 && bpm <= 210 ? bpm : 128);
  const [hasRealBpm, setHasRealBpm] = useState(bpm >= 60 && bpm <= 210);

  // Refs for ZERO-LAG direct DOM HUD updates (never call setState in rAF!)
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const pctTextRef = useRef<HTMLSpanElement | null>(null);
  const attemptRef = useRef<HTMLSpanElement | null>(null);
  const bestRef = useRef<HTMLSpanElement | null>(null);
  const modeRef = useRef<HTMLSpanElement | null>(null);
  const hintRef = useRef<HTMLDivElement | null>(null);

  const inputRef = useRef({
    holding: false,
    justPressed: false,
    jumpBufferTimer: 0,
    coyoteTimer: 0,
  });

  const gameRef = useRef({
    y: 0, // 0 = floor, playH - size = ceiling
    vy: 0,
    angle: 0,
    onSurface: true,
    gravDir: 1, // 1 = normal (down), -1 = inverted (up)
    isShip: false,
    smoothTime: 0,
    crashTimer: 0,
    flashAlpha: 0,
    attempt: 1,
    bestPct: 0,
    particles: [] as Particle[],
    lastDisplayedPct: -1,
    lastDisplayedMode: '',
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
    const inp = inputRef.current;
    inp.holding = true;
    inp.justPressed = true;
    inp.jumpBufferTimer = 0.16;
    if (!usePlayerStore.getState().isPlaying) {
      togglePlay(true);
    }
  };

  const handlePressEnd = () => {
    inputRef.current.holding = false;
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        if (!e.repeat) handlePressStart();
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

  // Main silky-smooth 60/120fps phase-locked loop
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

    const g = gameRef.current;
    g.y = 0;
    g.vy = 0;
    g.angle = 0;
    g.onSurface = true;
    g.gravDir = 1;
    g.isShip = false;
    g.smoothTime = getLiveAudioTime();
    g.crashTimer = 0;
    g.flashAlpha = 0;
    g.attempt = 1;
    g.bestPct = savedBest;
    g.particles = [];
    g.lastDisplayedPct = -1;
    g.lastDisplayedMode = '';

    if (attemptRef.current) attemptRef.current.textContent = '1';
    if (bestRef.current) bestRef.current.textContent = `${savedBest}%`;

    const durInit = usePlayerStore.getState().duration || currentTrack.duration_sec || 180;
    const obstacles = buildLevelForTrack(currentTrack.id, durInit, resolvedBpm);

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

    let raf = 0;
    let lastTs = performance.now();

    // Open-source tuned Geometry Dash physics constants
    const GRAVITY = 2950;
    const JUMP_VEL = 880;
    const YELLOW_PAD_VEL = 1180;
    const PINK_PAD_VEL = 730;
    const RED_PAD_VEL = 1380;
    const RED_ORB_VEL = 1220;
    const SHIP_THRUST = 2600;
    const SHIP_GRAV = 1850;
    const SHIP_MAX_VY = 560;

    const frame = (ts: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.032, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const W = window.innerWidth;
      const H = window.innerHeight;
      const groundY = Math.floor(H * 0.76);
      const ceilingY = Math.floor(H * 0.17);
      const playH = groundY - ceilingY;
      const playerSize = Math.max(28, Math.min(36, Math.floor(W * 0.085)));
      const playerX = Math.floor(W * 0.24);
      const pixelsPerBeat = Math.max(132, Math.min(188, W * 0.39));

      const state = usePlayerStore.getState();
      const hwTime = getLiveAudioTime();
      const rate = state.playbackRate || 1;
      const dur = Math.max(1, state.duration || currentTrack.duration_sec || 180);

      // Smooth phase-locked clock (eliminates the choppy 250ms HTMLAudio timeupdate staircase!)
      if (state.isPlaying) {
        g.smoothTime += dt * rate;
        const drift = hwTime - g.smoothTime;
        if (Math.abs(drift) > 0.22) {
          g.smoothTime = hwTime; // hard seek snap
        } else {
          g.smoothTime += drift * Math.min(1, dt * 6); // silky PLL nudge
        }
      } else {
        g.smoothTime = hwTime;
      }

      const curTime = g.smoothTime;
      const curBeat = curTime * (resolvedBpm / 60);
      const beatFrac = curBeat - Math.floor(curBeat);
      const pulse = Math.pow(1 - beatFrac, 3);
      const inp = inputRef.current;

      const spawnBurst = (c1: string, c2: string, n: number, atY?: number) => {
        const py = atY !== undefined ? atY : groundY - g.y - playerSize / 2;
        for (let i = 0; i < n; i++) {
          const ang = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.3;
          const spd = 110 + Math.random() * 290;
          g.particles.push({
            x: playerX + playerSize / 2,
            y: py,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 40,
            life: 0.4 + Math.random() * 0.25,
            maxLife: 0.65,
            size: 3 + Math.random() * 4,
            color: i % 2 === 0 ? c1 : c2,
          });
        }
      };

      const triggerCrash = () => {
        if (g.crashTimer > 0) return;
        g.crashTimer = 0.5;
        g.flashAlpha = 0.36;
        g.attempt += 1;
        if (attemptRef.current) attemptRef.current.textContent = String(g.attempt);
        if (hintRef.current) hintRef.current.textContent = 'Столкновение — попытка ' + g.attempt;
        spawnBurst('#1ED760', '#FFFFFF', 22);
      };

      if (g.flashAlpha > 0) g.flashAlpha = Math.max(0, g.flashAlpha - dt * 1.5);
      if (inp.jumpBufferTimer > 0) inp.jumpBufferTimer = Math.max(0, inp.jumpBufferTimer - dt);

      if (state.isPlaying && g.crashTimer <= 0) {
        // Portal triggers
        for (const ob of obstacles) {
          if (ob.used) continue;
          const ox = playerX + (ob.beat - curBeat) * pixelsPerBeat;
          if (Math.abs(ox - playerX) < playerSize * 0.7) {
            if (ob.kind === 'shipPortal') {
              ob.used = true;
              g.isShip = true;
              g.gravDir = 1;
              spawnBurst('#38bdf8', '#FFFFFF', 14);
            } else if (ob.kind === 'cubePortal') {
              ob.used = true;
              g.isShip = false;
              g.gravDir = 1;
              spawnBurst('#1ED760', '#FFFFFF', 14);
            } else if (ob.kind === 'gravityPortal') {
              ob.used = true;
              g.gravDir = g.gravDir === 1 ? -1 : 1;
              g.vy = g.gravDir * 120;
              g.onSurface = false;
              spawnBurst('#facc15', '#38bdf8', 12);
            }
          }
        }

        if (g.isShip) {
          g.vy += (inp.holding ? SHIP_THRUST : -SHIP_GRAV) * dt;
          g.vy = Math.max(-SHIP_MAX_VY, Math.min(SHIP_MAX_VY, g.vy));
          g.y += g.vy * dt;
          if (g.y < 0) {
            g.y = 0;
            g.vy = 0;
          }
          if (g.y > playH - playerSize) {
            g.y = playH - playerSize;
            g.vy = 0;
          }
          const tilt = Math.max(-0.5, Math.min(0.5, -g.vy / 850));
          g.angle += (tilt - g.angle) * Math.min(1, dt * 15);
          g.onSurface = false;
        } else {
          // Cube physics with Gravity Dir + Coyote Time + Jump Buffer
          if (g.onSurface) inp.coyoteTimer = 0.09;
          else inp.coyoteTimer = Math.max(0, inp.coyoteTimer - dt);

          if ((inp.jumpBufferTimer > 0 || inp.holding) && inp.coyoteTimer > 0) {
            g.vy = JUMP_VEL * g.gravDir;
            g.onSurface = false;
            inp.jumpBufferTimer = 0;
            inp.coyoteTimer = 0;
            spawnBurst('#1ED760', '#FFFFFF', 6);
          }

          g.vy -= GRAVITY * g.gravDir * dt;
          g.y += g.vy * dt;

          // Floor & ceiling bounds
          if (g.y <= 0) {
            g.y = 0;
            g.vy = 0;
            if (g.gravDir === 1) {
              g.onSurface = true;
              const snap = Math.round(g.angle / (Math.PI / 2)) * (Math.PI / 2);
              g.angle += (snap - g.angle) * Math.min(1, dt * 22);
            }
          } else if (g.y >= playH - playerSize) {
            g.y = playH - playerSize;
            g.vy = 0;
            if (g.gravDir === -1) {
              g.onSurface = true;
              const snap = Math.round(g.angle / (Math.PI / 2)) * (Math.PI / 2);
              g.angle += (snap - g.angle) * Math.min(1, dt * 22);
            }
          } else {
            g.onSurface = false;
            g.angle += dt * 8.2 * g.gravDir;
          }
        }

        // Obstacle interactions & collisions
        const pLeft = playerX + 6;
        const pRight = playerX + playerSize - 6;
        const pBottom = groundY - g.y;
        const pTop = pBottom - playerSize + 6;
        const pMidX = playerX + playerSize / 2;
        const pMidY = pBottom - playerSize / 2;

        for (const ob of obstacles) {
          const ox = playerX + (ob.beat - curBeat) * pixelsPerBeat;
          if (ox < -140 || ox > W + 140) continue;

          if (ob.kind === 'yellowPad' || ob.kind === 'pinkPad' || ob.kind === 'redPad') {
            const pw = playerSize * 0.95;
            if (!ob.used && pRight > ox && pLeft < ox + pw && pBottom >= groundY - 14) {
              ob.used = true;
              const v =
                ob.kind === 'redPad'
                  ? RED_PAD_VEL
                  : ob.kind === 'pinkPad'
                  ? PINK_PAD_VEL
                  : YELLOW_PAD_VEL;
              g.vy = v * g.gravDir;
              g.onSurface = false;
              inp.coyoteTimer = 0;
              spawnBurst(ob.kind === 'redPad' ? '#ef4444' : ob.kind === 'pinkPad' ? '#ec4899' : '#facc15', '#FFFFFF', 10);
            }
          } else if (ob.kind === 'yellowOrb' || ob.kind === 'greenOrb' || ob.kind === 'redOrb') {
            const orbY = groundY - (ob.elev || 1.6) * playerSize;
            const dist = Math.hypot(pMidX - ox, pMidY - orbY);
            if (!ob.used && dist < playerSize * 1.15 && (inp.justPressed || inp.jumpBufferTimer > 0)) {
              ob.used = true;
              inp.jumpBufferTimer = 0;
              inp.justPressed = false;
              if (ob.kind === 'greenOrb') {
                g.gravDir = g.gravDir === 1 ? -1 : 1;
                g.vy = 540 * g.gravDir;
                spawnBurst('#22c55e', '#FFFFFF', 12, orbY);
              } else if (ob.kind === 'redOrb') {
                g.vy = RED_ORB_VEL * g.gravDir;
                spawnBurst('#ef4444', '#facc15', 14, orbY);
              } else {
                g.vy = JUMP_VEL * g.gravDir;
                spawnBurst('#facc15', '#FFFFFF', 10, orbY);
              }
            }
          } else if (ob.kind === 'block' || ob.kind === 'pillar') {
            const bw = playerSize * 1.2;
            const bh = playerSize * (ob.kind === 'pillar' ? 1.55 : 0.95);
            const bBottom = groundY - (ob.elev || 0) * playerSize;
            const bTop = bBottom - bh;
            if (pRight > ox && pLeft < ox + bw) {
              if (g.gravDir === 1 && pBottom <= bTop + 22 && g.vy <= 0) {
                g.y = groundY - bTop;
                g.vy = 0;
                g.onSurface = true;
                const snap = Math.round(g.angle / (Math.PI / 2)) * (Math.PI / 2);
                g.angle += (snap - g.angle) * Math.min(1, dt * 22);
              } else if (pBottom > bTop + 20 && pTop < bBottom - 6) {
                triggerCrash();
              }
            }
          } else if (ob.kind === 'gate') {
            const gw = 26;
            const gapH = (ob.gapH || 0.31) * playH;
            const gapCenterY = ceilingY + (ob.gapY || 0.45) * playH;
            if (pRight > ox && pLeft < ox + gw) {
              if (pTop < gapCenterY - gapH / 2 || pBottom > gapCenterY + gapH / 2) {
                triggerCrash();
              }
            }
          } else if (ob.kind === 'ceilingSpike') {
            const spikeW = playerSize * 0.72;
            const spikeH = playerSize * 0.85;
            if (pRight > ox + spikeW * 0.28 && pLeft < ox + spikeW * 0.72 && pTop < ceilingY + spikeH * 0.72) {
              triggerCrash();
            }
          } else if (ob.kind === 'spike' || ob.kind === 'double' || ob.kind === 'triple') {
            const spikeW = playerSize * 0.7;
            const spikeH = playerSize * 0.84;
            const count = ob.kind === 'triple' ? 3 : ob.kind === 'double' ? 2 : 1;
            for (let k = 0; k < count; k++) {
              const sx = ox + k * (spikeW * 0.9);
              if (pRight > sx + spikeW * 0.28 && pLeft < sx + spikeW * 0.72 && pBottom > groundY - spikeH * 0.68) {
                triggerCrash();
              }
            }
          }
        }
      } else if (g.crashTimer > 0) {
        g.crashTimer -= dt;
        if (g.crashTimer <= 0) {
          g.y = g.gravDir === 1 ? 0 : playH - playerSize;
          g.vy = 0;
          g.angle = 0;
          g.onSurface = true;
          // Clear nearby obstacle flags so respawn is fair
          for (const ob of obstacles) {
            if (ob.beat >= curBeat - 2 && ob.beat <= curBeat + 1) {
              ob.used = true;
            }
          }
        }
      }

      inp.justPressed = false;

      // Direct DOM HUD updates (ZERO React re-render!)
      const curPct = Math.min(100, Math.round((curTime / dur) * 100));
      if (curPct !== g.lastDisplayedPct) {
        g.lastDisplayedPct = curPct;
        if (progressBarRef.current) progressBarRef.current.style.width = `${curPct}%`;
        if (pctTextRef.current) pctTextRef.current.textContent = `${curPct}%`;
        if (curPct > g.bestPct) {
          g.bestPct = curPct;
          if (bestRef.current) bestRef.current.textContent = `${curPct}%`;
          try {
            localStorage.setItem(bestKey, String(curPct));
          } catch {
            // ignore
          }
        }
      }
      const modeLabel = g.isShip ? 'SHIP' : g.gravDir === -1 ? 'FLIP' : 'CUBE';
      if (modeLabel !== g.lastDisplayedMode) {
        g.lastDisplayedMode = modeLabel;
        if (modeRef.current) modeRef.current.textContent = modeLabel;
      }

      // --- DRAW ---
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, g.isShip ? '#0c2940' : g.gravDir === -1 ? '#2a183b' : ambientColor || '#144024');
      bg.addColorStop(0.76, '#121212');
      bg.addColorStop(1, '#09090b');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      if (pulse > 0.04) {
        ctx.fillStyle = g.isShip
          ? `rgba(56,189,248,${pulse * 0.09})`
          : g.gravDir === -1
          ? `rgba(192,132,252,${pulse * 0.09})`
          : `rgba(30,215,96,${pulse * 0.08})`;
        ctx.fillRect(0, 0, W, H);
      }

      // Parallax background grid
      const gridStep = 64;
      const bgOff = (curBeat * pixelsPerBeat * 0.28) % gridStep;
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      for (let gx = -bgOff; gx < W; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, groundY);
        ctx.stroke();
      }

      // Equalizer skyline bars synced to beat
      const barCount = 18;
      const barW = W / barCount;
      ctx.fillStyle = g.isShip ? 'rgba(56,189,248,0.14)' : 'rgba(30,215,96,0.14)';
      for (let i = 0; i < barCount; i++) {
        const wave = 0.35 + 0.65 * Math.abs(Math.sin(curBeat * 0.85 + i * 0.55));
        const bh = 10 + wave * 38 * (0.4 + pulse * 0.6);
        ctx.fillRect(i * barW + 2, groundY - bh, barW - 4, bh);
      }

      // Ceiling rail during ship or inverted gravity
      if (g.isShip || g.gravDir === -1) {
        ctx.fillStyle = g.isShip ? '#38bdf8' : '#c084fc';
        ctx.fillRect(0, ceilingY - 2, W, 3);
      }

      // Floor
      ctx.fillStyle = '#0e0e10';
      ctx.fillRect(0, groundY, W, H - groundY);
      const floorStep = pixelsPerBeat * 0.5;
      const floorOff = (curBeat * pixelsPerBeat) % floorStep;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      for (let fx = -floorOff; fx < W; fx += floorStep) {
        ctx.beginPath();
        ctx.moveTo(fx, groundY);
        ctx.lineTo(fx, H);
        ctx.stroke();
      }
      ctx.fillStyle = g.isShip ? '#38bdf8' : g.gravDir === -1 ? '#c084fc' : '#1ED760';
      ctx.fillRect(0, groundY - 2, W, 2 + pulse * 2.5);

      // Draw Obstacles
      for (const ob of obstacles) {
        const ox = playerX + (ob.beat - curBeat) * pixelsPerBeat;
        if (ox < -120 || ox > W + 120) continue;

        if (ob.kind === 'yellowPad' || ob.kind === 'pinkPad' || ob.kind === 'redPad') {
          const pw = playerSize * 0.95;
          const col = ob.kind === 'redPad' ? '#ef4444' : ob.kind === 'pinkPad' ? '#ec4899' : '#facc15';
          ctx.fillStyle = col;
          ctx.fillRect(ox, groundY - 8, pw, 8);
          ctx.globalAlpha = 0.35 + pulse * 0.3;
          ctx.fillRect(ox - 2, groundY - 15 - pulse * 5, pw + 4, 7);
          ctx.globalAlpha = 1;
        } else if (ob.kind === 'yellowOrb' || ob.kind === 'greenOrb' || ob.kind === 'redOrb') {
          const oy = groundY - (ob.elev || 1.6) * playerSize;
          const col = ob.kind === 'greenOrb' ? '#22c55e' : ob.kind === 'redOrb' ? '#ef4444' : '#facc15';
          const r = 13 + pulse * 3;
          ctx.beginPath();
          ctx.arc(ox, oy, r, 0, Math.PI * 2);
          ctx.strokeStyle = col;
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(ox, oy, r * 0.52, 0, Math.PI * 2);
          ctx.fillStyle = col;
          ctx.fill();
        } else if (ob.kind === 'shipPortal' || ob.kind === 'cubePortal' || ob.kind === 'gravityPortal') {
          const col =
            ob.kind === 'shipPortal' ? '#38bdf8' : ob.kind === 'gravityPortal' ? '#c084fc' : '#1ED760';
          ctx.fillStyle = col;
          ctx.globalAlpha = 0.25;
          ctx.fillRect(ox - 10, ceilingY, 20, playH);
          ctx.globalAlpha = 1;
          ctx.strokeStyle = col;
          ctx.lineWidth = 3;
          ctx.strokeRect(ox - 6, ceilingY, 12, playH);
        } else if (ob.kind === 'block' || ob.kind === 'pillar') {
          const bw = playerSize * 1.2;
          const bh = playerSize * (ob.kind === 'pillar' ? 1.55 : 0.95);
          const bBottom = groundY - (ob.elev || 0) * playerSize;
          const by = bBottom - bh;
          ctx.fillStyle = '#181818';
          ctx.fillRect(ox, by, bw, bh);
          ctx.strokeStyle = '#1ED760';
          ctx.lineWidth = 2;
          ctx.strokeRect(ox + 1, by + 1, bw - 2, bh - 2);
        } else if (ob.kind === 'gate') {
          const gw = 26;
          const gapH = (ob.gapH || 0.31) * playH;
          const gapCenterY = ceilingY + (ob.gapY || 0.45) * playH;
          const gapTop = gapCenterY - gapH / 2;
          const gapBot = gapCenterY + gapH / 2;
          ctx.fillStyle = '#181818';
          ctx.fillRect(ox, ceilingY, gw, Math.max(0, gapTop - ceilingY));
          ctx.fillRect(ox, gapBot, gw, Math.max(0, groundY - gapBot));
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.strokeRect(ox + 1, ceilingY, gw - 2, Math.max(0, gapTop - ceilingY));
          ctx.strokeRect(ox + 1, gapBot, gw - 2, Math.max(0, groundY - gapBot));
        } else if (ob.kind === 'ceilingSpike') {
          const spikeW = playerSize * 0.72;
          const spikeH = playerSize * 0.85;
          ctx.beginPath();
          ctx.moveTo(ox, ceilingY);
          ctx.lineTo(ox + spikeW / 2, ceilingY + spikeH);
          ctx.lineTo(ox + spikeW, ceilingY);
          ctx.closePath();
          ctx.fillStyle = '#0e0e10';
          ctx.fill();
          ctx.strokeStyle = '#c084fc';
          ctx.lineWidth = 2;
          ctx.stroke();
        } else {
          const spikeW = playerSize * 0.7;
          const spikeH = playerSize * 0.84;
          const count = ob.kind === 'triple' ? 3 : ob.kind === 'double' ? 2 : 1;
          for (let k = 0; k < count; k++) {
            const sx = ox + k * (spikeW * 0.9);
            ctx.beginPath();
            ctx.moveTo(sx, groundY);
            ctx.lineTo(sx + spikeW / 2, groundY - spikeH);
            ctx.lineTo(sx + spikeW, groundY);
            ctx.closePath();
            ctx.fillStyle = '#0e0e10';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#EDEDED';
            ctx.stroke();
          }
        }
      }

      // Particles
      for (let i = g.particles.length - 1; i >= 0; i--) {
        const pt = g.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          g.particles.splice(i, 1);
          continue;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 450 * dt;
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
      }
      ctx.globalAlpha = 1;

      // Player avatar
      if (g.crashTimer <= 0) {
        const cx = playerX + playerSize / 2;
        const cy = groundY - g.y - playerSize / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(g.angle);
        if (g.isShip) {
          ctx.beginPath();
          ctx.moveTo(playerSize * 0.65, 0);
          ctx.lineTo(-playerSize * 0.5, -playerSize * 0.42);
          ctx.lineTo(-playerSize * 0.25, 0);
          ctx.lineTo(-playerSize * 0.5, playerSize * 0.42);
          ctx.closePath();
          ctx.fillStyle = '#38bdf8';
          ctx.fill();
          ctx.strokeStyle = '#121212';
          ctx.lineWidth = 2;
          ctx.stroke();
        } else {
          ctx.fillStyle = g.gravDir === -1 ? '#c084fc' : '#1ED760';
          ctx.fillRect(-playerSize / 2, -playerSize / 2, playerSize, playerSize);
          ctx.strokeStyle = '#121212';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(-playerSize / 2 + 1, -playerSize / 2 + 1, playerSize - 2, playerSize - 2);
          ctx.fillStyle = '#121212';
          const eye = playerSize * 0.18;
          ctx.fillRect(-playerSize * 0.24, -playerSize * 0.2, eye, eye);
          ctx.fillRect(playerSize * 0.08, -playerSize * 0.2, eye, eye);
          ctx.fillRect(-playerSize * 0.26, playerSize * 0.1, playerSize * 0.52, playerSize * 0.14);
        }
        ctx.restore();
      }

      if (g.flashAlpha > 0) {
        ctx.fillStyle = `rgba(255,255,255,${g.flashAlpha})`;
        ctx.fillRect(0, 0, W, H);
      }
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [open, currentTrack?.id, resolvedBpm, ambientColor]);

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
            className="fixed top-0 left-0 right-0 px-4 flex items-center justify-between gap-3 pointer-events-none"
            style={{ paddingTop: 'calc(var(--safe-top) + 12px)' }}
          >
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-white truncate flex items-center gap-2">
                <span className="truncate">{currentTrack.title}</span>
                <span
                  ref={modeRef}
                  className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-black/45 border border-white/15 text-[#1ED760] shrink-0"
                >
                  CUBE
                </span>
              </div>
              <div className="text-[12px] text-white/75 tabular-nums">
                {resolvedBpm} BPM{hasRealBpm ? '' : ' (авто)'} · Попытка{' '}
                <span ref={attemptRef}>1</span> · Рекорд <span ref={bestRef}>0%</span>
              </div>
            </div>

            <div
              className="flex items-center gap-2 pointer-events-auto"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => {
                  seekTo(0);
                  gameRef.current.smoothTime = 0;
                  gameRef.current.attempt = 1;
                  gameRef.current.y = 0;
                  gameRef.current.vy = 0;
                  gameRef.current.gravDir = 1;
                  gameRef.current.isShip = false;
                  gameRef.current.crashTimer = 0;
                  if (attemptRef.current) attemptRef.current.textContent = '1';
                  togglePlay(true);
                }}
                aria-label="С начала"
                className="w-10 h-10 rounded bg-black/45 border border-white/15 flex items-center justify-center text-white active:bg-black/65"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => togglePlay()}
                aria-label={isPlaying ? 'Пауза' : 'Играть'}
                className="w-10 h-10 rounded bg-black/45 border border-white/15 flex items-center justify-center text-white active:bg-black/65"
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
                className="w-10 h-10 rounded bg-black/45 border border-white/15 flex items-center justify-center text-white active:bg-black/65"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div
            className="fixed left-6 right-6 pointer-events-none flex items-center gap-3"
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
            Тап / Пробел — прыжок и сферы · зажми в режиме SHIP
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
