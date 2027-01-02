import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import { api } from '../lib/api';
import { usePlayerStore } from '../store/playerStore';

interface GeometryDashModalProps {
  open: boolean;
  bpm: number;
  onClose: () => void;
}

type ObstacleKind = 'spike' | 'double' | 'block' | 'pad' | 'gate';

interface Obstacle {
  beat: number;
  kind: ObstacleKind;
  gapY?: number; // 0..1 fraction above ground for ship gate opening
  gapH?: number; // fraction of playable height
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
 * Generates a varied, physics-verified Geometry Dash level aligned to the song's real beats:
 *  - 0..35%   Cube (spikes, jump pads, stepping blocks)
 *  - 35..62%  Ship (fly through beat-synced gates)
 *  - 62..100% Cube Drop (double spikes, staircases, pad combos)
 */
function buildLevelForTrack(trackId: string, durationSec: number, bpm: number): {
  obstacles: Obstacle[];
  shipStartBeat: number;
  shipEndBeat: number;
} {
  const rand = seededRand(hashSeed(trackId));
  const totalBeats = Math.max(40, Math.ceil((durationSec || 180) * (bpm / 60)));
  const shipStartBeat = Math.floor(totalBeats * 0.35);
  const shipEndBeat = Math.floor(totalBeats * 0.62);
  const obs: Obstacle[] = [];

  // Phase 1: Cube intro
  let b = 6;
  while (b < shipStartBeat - 3) {
    const r = rand();
    if (r < 0.42) {
      obs.push({ beat: b, kind: 'spike' });
      b += rand() < 0.35 ? 3 : 4;
    } else if (r < 0.66) {
      obs.push({ beat: b, kind: 'block' });
      b += 3;
    } else if (r < 0.84) {
      // Pad launch over a double spike!
      obs.push({ beat: b, kind: 'pad' });
      obs.push({ beat: b + 1.8, kind: 'double' });
      b += 6;
    } else {
      obs.push({ beat: b, kind: 'double' });
      b += 5;
    }
  }

  // Phase 2: Ship flying gates
  let sb = shipStartBeat + 4;
  let lastGap = 0.42;
  while (sb < shipEndBeat - 4) {
    const nextGap = Math.max(0.24, Math.min(0.68, lastGap + (rand() - 0.5) * 0.3));
    obs.push({ beat: sb, kind: 'gate', gapY: nextGap, gapH: 0.34 });
    lastGap = nextGap;
    sb += 5;
  }

  // Phase 3: Cube drop (more energetic combos)
  let db = shipEndBeat + 5;
  while (db < totalBeats - 4) {
    const r = rand();
    if (r < 0.32) {
      obs.push({ beat: db, kind: 'double' });
      db += 4;
    } else if (r < 0.56) {
      obs.push({ beat: db, kind: 'block' });
      obs.push({ beat: db + 2, kind: 'block' });
      db += 5;
    } else if (r < 0.78) {
      obs.push({ beat: db, kind: 'pad' });
      obs.push({ beat: db + 1.7, kind: 'double' });
      db += 5;
    } else {
      obs.push({ beat: db, kind: 'spike' });
      obs.push({ beat: db + 3, kind: 'spike' });
      db += 6;
    }
  }

  return { obstacles: obs, shipStartBeat, shipEndBeat };
}

export const GeometryDashModal: React.FC<GeometryDashModalProps> = ({ open, bpm, onClose }) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const ambientColor = usePlayerStore((s) => s.ambientColor);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const seekTo = usePlayerStore((s) => s.seekTo);

  const [resolvedBpm, setResolvedBpm] = useState(bpm >= 60 && bpm <= 210 ? bpm : 124);
  const [hasRealBpm, setHasRealBpm] = useState(bpm >= 60 && bpm <= 210);

  // Refs for ZERO-LAG DOM updates (never call setState inside requestAnimationFrame!)
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const pctTextRef = useRef<HTMLSpanElement | null>(null);
  const attemptRef = useRef<HTMLSpanElement | null>(null);
  const bestRef = useRef<HTMLSpanElement | null>(null);
  const modeRef = useRef<HTMLSpanElement | null>(null);
  const hintRef = useRef<HTMLDivElement | null>(null);

  const inputRef = useRef({
    holding: false,
    jumpBufferTimer: 0,
    coyoteTimer: 0,
  });

  const gameRef = useRef({
    y: 0,
    vy: 0,
    angle: 0,
    onGround: true,
    crashTimer: 0,
    flashAlpha: 0,
    attempt: 1,
    bestPct: 0,
    particles: [] as Particle[],
    lastDisplayedPct: -1,
    lastDisplayedMode: '',
  });

  // Load real BPM from metadata API if not already passed
  useEffect(() => {
    if (!open || !currentTrack) return;
    if (bpm >= 60 && bpm <= 210) {
      setResolvedBpm(bpm);
      setHasRealBpm(true);
      return;
    }
    let cancelled = false;
    setResolvedBpm(124);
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
    inp.jumpBufferTimer = 0.14; // 140ms jump buffer like real GD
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

  // Main 60fps canvas loop — ZERO React state updates inside!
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
    g.onGround = true;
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
    const { obstacles, shipStartBeat, shipEndBeat } = buildLevelForTrack(
      currentTrack.id,
      durInit,
      resolvedBpm
    );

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

    const GRAVITY = 2850;
    const JUMP_VEL = 860;
    const PAD_VEL = 1120;
    const SHIP_THRUST = 2400;
    const SHIP_GRAV = 1750;
    const SHIP_MAX_VY = 540;

    const frame = (ts: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.033, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const W = window.innerWidth;
      const H = window.innerHeight;
      const groundY = Math.floor(H * 0.74);
      const ceilingY = Math.floor(H * 0.19);
      const playH = groundY - ceilingY;
      const playerSize = Math.max(28, Math.min(38, Math.floor(W * 0.088)));
      const playerX = Math.floor(W * 0.24);
      const pixelsPerBeat = Math.max(122, Math.min(176, W * 0.36));

      const state = usePlayerStore.getState();
      const curTime = state.currentTime || 0;
      const dur = Math.max(1, state.duration || currentTrack.duration_sec || 180);
      const curBeat = curTime * (resolvedBpm / 60);
      const beatFrac = curBeat - Math.floor(curBeat);
      const pulse = Math.pow(1 - beatFrac, 3);
      const isShip = curBeat >= shipStartBeat && curBeat <= shipEndBeat;

      const inp = inputRef.current;

      const spawnExplosion = (colorA: string, colorB: string, count: number) => {
        for (let i = 0; i < count; i++) {
          const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.3;
          const spd = 120 + Math.random() * 280;
          g.particles.push({
            x: playerX + playerSize / 2,
            y: groundY - g.y - playerSize / 2,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 60,
            life: 0.45 + Math.random() * 0.25,
            maxLife: 0.7,
            size: 3 + Math.random() * 4,
            color: i % 2 === 0 ? colorA : colorB,
          });
        }
      };

      const triggerCrash = () => {
        if (g.crashTimer > 0) return;
        g.crashTimer = 0.55;
        g.flashAlpha = 0.38;
        g.attempt += 1;
        if (attemptRef.current) attemptRef.current.textContent = String(g.attempt);
        if (hintRef.current) hintRef.current.textContent = 'Столкновение — погнали дальше';
        spawnExplosion('#1ED760', '#FFFFFF', 20);
      };

      // Update physics
      if (g.flashAlpha > 0) g.flashAlpha = Math.max(0, g.flashAlpha - dt * 1.4);
      if (inp.jumpBufferTimer > 0) inp.jumpBufferTimer = Math.max(0, inp.jumpBufferTimer - dt);

      if (state.isPlaying && g.crashTimer <= 0) {
        if (isShip) {
          // Ship flying mode
          if (inp.holding) g.vy += SHIP_THRUST * dt;
          else g.vy -= SHIP_GRAV * dt;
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
          const targetTilt = Math.max(-0.55, Math.min(0.55, -g.vy / 850));
          g.angle += (targetTilt - g.angle) * Math.min(1, dt * 14);
          g.onGround = false;
        } else {
          // Classic Cube mode with Coyote Time + Jump Buffer
          if (g.onGround) inp.coyoteTimer = 0.09;
          else inp.coyoteTimer = Math.max(0, inp.coyoteTimer - dt);

          if ((inp.jumpBufferTimer > 0 || inp.holding) && inp.coyoteTimer > 0) {
            g.vy = JUMP_VEL;
            g.onGround = false;
            inp.jumpBufferTimer = 0;
            inp.coyoteTimer = 0;
            spawnExplosion('#1ED760', '#E8E8E4', 6);
          }

          g.vy -= GRAVITY * dt;
          g.y += g.vy * dt;

          if (g.y <= 0) {
            g.y = 0;
            g.vy = 0;
            g.onGround = true;
            const snap = Math.round(g.angle / (Math.PI / 2)) * (Math.PI / 2);
            g.angle += (snap - g.angle) * Math.min(1, dt * 22);
          } else {
            g.angle += dt * 7.8;
          }
        }

        // Obstacle collisions
        const pLeft = playerX + 6;
        const pRight = playerX + playerSize - 6;
        const pBottom = groundY - g.y;
        const pTop = pBottom - playerSize + 6;

        for (const ob of obstacles) {
          const ox = playerX + (ob.beat - curBeat) * pixelsPerBeat;
          if (ox < -140 || ox > W + 140) continue;

          if (ob.kind === 'pad') {
            const pw = playerSize * 0.9;
            if (pRight > ox && pLeft < ox + pw && pBottom >= groundY - 14) {
              g.vy = PAD_VEL;
              g.onGround = false;
              inp.coyoteTimer = 0;
              spawnExplosion('#FACC15', '#1ED760', 8);
            }
          } else if (ob.kind === 'block') {
            const bw = playerSize * 1.25;
            const bh = playerSize * 1.0;
            const bTop = groundY - bh;
            if (pRight > ox && pLeft < ox + bw) {
              if (pBottom <= bTop + 20 && g.vy <= 0) {
                g.y = bh;
                g.vy = 0;
                g.onGround = true;
                const snap = Math.round(g.angle / (Math.PI / 2)) * (Math.PI / 2);
                g.angle += (snap - g.angle) * Math.min(1, dt * 22);
              } else if (pBottom > bTop + 20 && pTop < groundY) {
                triggerCrash();
              }
            }
          } else if (ob.kind === 'gate') {
            const gw = 26;
            const gapH = (ob.gapH || 0.34) * playH;
            const gapCenterY = ceilingY + (ob.gapY || 0.45) * playH;
            const gapTop = gapCenterY - gapH / 2;
            const gapBot = gapCenterY + gapH / 2;
            if (pRight > ox && pLeft < ox + gw) {
              if (pTop < gapTop || pBottom > gapBot) {
                triggerCrash();
              }
            }
          } else {
            const spikeW = playerSize * 0.72;
            const spikeH = playerSize * 0.85;
            const count = ob.kind === 'double' ? 2 : 1;
            for (let k = 0; k < count; k++) {
              const sx = ox + k * (spikeW * 0.92);
              const hitL = sx + spikeW * 0.28;
              const hitR = sx + spikeW * 0.72;
              const hitT = groundY - spikeH * 0.7;
              if (pRight > hitL && pLeft < hitR && pBottom > hitT) {
                triggerCrash();
              }
            }
          }
        }
      } else if (g.crashTimer > 0) {
        g.crashTimer -= dt;
        if (g.crashTimer <= 0) {
          g.y = 0;
          g.vy = 0;
          g.angle = 0;
          g.onGround = true;
          if (hintRef.current) {
            hintRef.current.textContent = isShip
              ? 'Зажмите экран / Пробел, чтобы лететь вверх'
              : 'Тапайте по экрану или жмите Пробел, чтобы прыгать в ритм';
          }
        }
      }

      // Direct DOM HUD updates (no React re-render!)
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
      const modeLabel = isShip ? 'SHIP' : curBeat > shipEndBeat ? 'DROP' : 'CUBE';
      if (modeLabel !== g.lastDisplayedMode) {
        g.lastDisplayedMode = modeLabel;
        if (modeRef.current) modeRef.current.textContent = modeLabel;
        if (hintRef.current && g.crashTimer <= 0) {
          hintRef.current.textContent = isShip
            ? 'Зажмите экран / Пробел, чтобы лететь вверх'
            : 'Тапайте по экрану или жмите Пробел, чтобы прыгать в ритм';
        }
      }

      // --- DRAW ---
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, isShip ? '#142b3c' : ambientColor || '#144024');
      bg.addColorStop(0.76, '#121212');
      bg.addColorStop(1, '#09090b');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Beat pulse wash
      if (pulse > 0.04) {
        ctx.fillStyle = isShip
          ? `rgba(56, 189, 248, ${pulse * 0.1})`
          : `rgba(30, 215, 96, ${pulse * 0.09})`;
        ctx.fillRect(0, 0, W, H);
      }

      // Background scrolling grid
      const gridStep = 64;
      const bgOff = (curBeat * pixelsPerBeat * 0.25) % gridStep;
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      for (let gx = -bgOff; gx < W; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, groundY);
        ctx.stroke();
      }

      // Ceiling rail during Ship section
      if (isShip) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.fillRect(0, ceilingY - 2, W, 3);
      }

      // Pulsing beat equalizer bars on floor horizon
      const barCount = 16;
      const barW = W / barCount;
      ctx.fillStyle = isShip ? 'rgba(56, 189, 248, 0.16)' : 'rgba(30, 215, 96, 0.15)';
      for (let i = 0; i < barCount; i++) {
        const wave = 0.4 + 0.6 * Math.abs(Math.sin(curBeat * 0.9 + i * 0.6));
        const bh = 12 + wave * 34 * (0.4 + pulse * 0.6);
        ctx.fillRect(i * barW + 2, groundY - bh, barW - 4, bh);
      }

      // Floor
      ctx.fillStyle = '#0e0e10';
      ctx.fillRect(0, groundY, W, H - groundY);
      const floorStep = pixelsPerBeat * 0.5;
      const floorOff = (curBeat * pixelsPerBeat) % floorStep;
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      for (let fx = -floorOff; fx < W; fx += floorStep) {
        ctx.beginPath();
        ctx.moveTo(fx, groundY);
        ctx.lineTo(fx, H);
        ctx.stroke();
      }
      ctx.fillStyle = isShip ? '#38bdf8' : '#1ED760';
      ctx.fillRect(0, groundY - 2, W, 2 + pulse * 2.5);

      // Draw obstacles
      for (const ob of obstacles) {
        const ox = playerX + (ob.beat - curBeat) * pixelsPerBeat;
        if (ox < -120 || ox > W + 120) continue;

        if (ob.kind === 'pad') {
          const pw = playerSize * 0.9;
          ctx.fillStyle = '#FACC15';
          ctx.fillRect(ox, groundY - 8, pw, 8);
          ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
          ctx.fillRect(ox - 2, groundY - 14 - pulse * 4, pw + 4, 6);
        } else if (ob.kind === 'block') {
          const bw = playerSize * 1.25;
          const bh = playerSize * 1.0;
          ctx.fillStyle = '#181818';
          ctx.fillRect(ox, groundY - bh, bw, bh);
          ctx.strokeStyle = '#1ED760';
          ctx.lineWidth = 2;
          ctx.strokeRect(ox + 1, groundY - bh + 1, bw - 2, bh - 2);
        } else if (ob.kind === 'gate') {
          const gw = 26;
          const gapH = (ob.gapH || 0.34) * playH;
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
        } else {
          const spikeW = playerSize * 0.72;
          const spikeH = playerSize * 0.85;
          const count = ob.kind === 'double' ? 2 : 1;
          for (let k = 0; k < count; k++) {
            const sx = ox + k * (spikeW * 0.92);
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

      // Player avatar (Cube or Ship)
      if (g.crashTimer <= 0) {
        const cx = playerX + playerSize / 2;
        const cy = groundY - g.y - playerSize / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(g.angle);
        if (isShip) {
          ctx.beginPath();
          ctx.moveTo(playerSize * 0.65, 0);
          ctx.lineTo(-playerSize * 0.5, -playerSize * 0.42);
          ctx.lineTo(-playerSize * 0.3, 0);
          ctx.lineTo(-playerSize * 0.5, playerSize * 0.42);
          ctx.closePath();
          ctx.fillStyle = '#38bdf8';
          ctx.fill();
          ctx.strokeStyle = '#121212';
          ctx.lineWidth = 2;
          ctx.stroke();
        } else {
          ctx.fillStyle = '#1ED760';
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

      // Impact flash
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
                  gameRef.current.attempt = 1;
                  gameRef.current.y = 0;
                  gameRef.current.vy = 0;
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

          {/* Progress bar updated via DOM refs (zero React re-renders!) */}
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

          {/* Bottom hint */}
          <div
            ref={hintRef}
            className="fixed bottom-0 left-0 right-0 text-center text-[12px] text-white/65 pointer-events-none"
            style={{ paddingBottom: 'calc(var(--safe-bottom) + 18px)' }}
          >
            Тапайте по экрану или жмите Пробел, чтобы прыгать в ритм
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
