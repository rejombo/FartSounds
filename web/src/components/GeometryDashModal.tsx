import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Pause, Play, RotateCcw, X } from 'lucide-react';
import { usePlayerStore } from '../store/playerStore';

interface GeometryDashModalProps {
  open: boolean;
  bpm: number;
  onClose: () => void;
}

interface Obstacle {
  beat: number;
  kind: 'spike' | 'double' | 'block';
  heightBeats?: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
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

function buildLevelForTrack(trackId: string, durationSec: number, bpm: number): Obstacle[] {
  const rand = seededRand(hashSeed(trackId));
  const totalBeats = Math.max(32, Math.ceil((durationSec || 180) * (bpm / 60)));
  const obs: Obstacle[] = [];

  let b = 6; // give player a short beat intro
  while (b < totalBeats - 4) {
    const r = rand();
    if (r < 0.48) {
      obs.push({ beat: b, kind: 'spike' });
      b += rand() < 0.35 ? 3 : 4;
    } else if (r < 0.72) {
      obs.push({ beat: b, kind: 'double' });
      b += 5;
    } else {
      obs.push({ beat: b, kind: 'block' });
      b += rand() < 0.5 ? 3 : 4;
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

  const effectiveBpm = bpm && bpm >= 60 && bpm <= 210 ? bpm : 124;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [attempt, setAttempt] = useState(1);
  const [pct, setPct] = useState(0);
  const [bestPct, setBestPct] = useState(0);
  const [crashed, setCrashed] = useState(false);

  const physicsRef = useRef({
    y: 0, // offset above ground (0 = on floor)
    vy: 0,
    angle: 0,
    onGround: true,
    jumpQueued: false,
    lastBeat: 0,
    particles: [] as Particle[],
    crashTimer: 0,
  });

  const bestKey = currentTrack ? `fs_gd_best_${currentTrack.id}` : 'fs_gd_best';

  useEffect(() => {
    if (!open) return;
    try {
      const saved = Number(localStorage.getItem(bestKey) || 0);
      setBestPct(Number.isFinite(saved) ? saved : 0);
    } catch {
      setBestPct(0);
    }
    setAttempt(1);
    setCrashed(false);
    physicsRef.current = {
      y: 0,
      vy: 0,
      angle: 0,
      onGround: true,
      jumpQueued: false,
      lastBeat: 0,
      particles: [],
      crashTimer: 0,
    };
  }, [open, bestKey]);

  const triggerJump = () => {
    const p = physicsRef.current;
    if (crashed) {
      setCrashed(false);
      p.y = 0;
      p.vy = 0;
      p.angle = 0;
      p.onGround = true;
      p.crashTimer = 0;
      togglePlay(true);
      return;
    }
    p.jumpQueued = true;
    if (!isPlaying) {
      togglePlay(true);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        triggerJump();
      } else if (e.code === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, crashed, isPlaying]);

  useEffect(() => {
    if (!open || !currentTrack) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const obstacles = buildLevelForTrack(
      currentTrack.id,
      usePlayerStore.getState().duration || currentTrack.duration_sec || 180,
      effectiveBpm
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

    const frame = (ts: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const W = window.innerWidth;
      const H = window.innerHeight;
      const groundY = Math.floor(H * 0.72);
      const playerSize = Math.max(30, Math.min(40, Math.floor(W * 0.09)));
      const playerX = Math.floor(W * 0.24);
      const pixelsPerBeat = Math.max(115, Math.min(165, W * 0.36));

      const state = usePlayerStore.getState();
      const curTime = state.currentTime || 0;
      const dur = state.duration || currentTrack.duration_sec || 180;
      const curBeat = curTime * (effectiveBpm / 60);
      const beatFrac = curBeat - Math.floor(curBeat);
      const pulse = Math.pow(1 - beatFrac, 3); // sharp rhythmic beat thump!

      const p = physicsRef.current;

      // Update physics when playing & not crashed
      const gravity = 2350;
      const jumpVel = 760;

      if (state.isPlaying && p.crashTimer <= 0) {
        if (p.jumpQueued && p.onGround) {
          p.vy = jumpVel;
          p.onGround = false;
          p.jumpQueued = false;
          for (let i = 0; i < 6; i++) {
            p.particles.push({
              x: playerX + playerSize * 0.2,
              y: groundY - p.y,
              vx: -80 - Math.random() * 140,
              vy: -30 - Math.random() * 120,
              life: 0.38,
              size: 3 + Math.random() * 3,
              color: '#1ED760',
            });
          }
        }
        p.jumpQueued = false;

        p.vy -= gravity * dt;
        p.y += p.vy * dt;

        // Ground collision
        if (p.y <= 0) {
          p.y = 0;
          p.vy = 0;
          p.onGround = true;
          // Snap cube rotation smoothly to nearest 90 degrees on floor
          const targetAngle = Math.round(p.angle / (Math.PI / 2)) * (Math.PI / 2);
          p.angle += (targetAngle - p.angle) * Math.min(1, dt * 18);
        } else {
          p.angle += dt * 7.2; // crisp Geometry Dash mid-air spin
        }

        // Check obstacle collisions & block landing
        const pLeft = playerX + 5;
        const pRight = playerX + playerSize - 5;
        const pBottom = groundY - p.y;
        const pTop = pBottom - playerSize + 6;

        for (const ob of obstacles) {
          const ox = playerX + (ob.beat - curBeat) * pixelsPerBeat;
          if (ox < -120 || ox > W + 120) continue;

          if (ob.kind === 'block') {
            const bw = playerSize * 1.15;
            const bh = playerSize * 0.95;
            const bTop = groundY - bh;
            if (pRight > ox && pLeft < ox + bw) {
              // Allow landing cleanly on top of the block
              if (pBottom <= bTop + 18 && p.vy <= 0) {
                p.y = bh;
                p.vy = 0;
                p.onGround = true;
                const targetAngle = Math.round(p.angle / (Math.PI / 2)) * (Math.PI / 2);
                p.angle += (targetAngle - p.angle) * Math.min(1, dt * 18);
              } else if (pBottom > bTop + 18 && pTop < groundY) {
                triggerCrash();
              }
            }
          } else {
            const spikeW = playerSize * 0.72;
            const spikeH = playerSize * 0.85;
            const count = ob.kind === 'double' ? 2 : 1;
            for (let k = 0; k < count; k++) {
              const sx = ox + k * (spikeW * 0.92);
              // Forgiving inner hitbox like real GD
              const hitLeft = sx + spikeW * 0.24;
              const hitRight = sx + spikeW * 0.76;
              const hitTop = groundY - spikeH * 0.74;
              if (pRight > hitLeft && pLeft < hitRight && pBottom > hitTop) {
                triggerCrash();
              }
            }
          }
        }

        // Update progress %
        const curPct = Math.min(100, Math.round((curTime / Math.max(1, dur)) * 100));
        setPct(curPct);
        setBestPct((prev) => {
          if (curPct > prev) {
            try {
              localStorage.setItem(bestKey, String(curPct));
            } catch {
              // ignore
            }
            return curPct;
          }
          return prev;
        });
      }

      if (p.crashTimer > 0) {
        p.crashTimer -= dt;
        if (p.crashTimer <= 0) {
          p.y = 0;
          p.vy = 0;
          p.angle = 0;
          p.onGround = true;
          setCrashed(false);
        }
      }

      function triggerCrash() {
        p.crashTimer = 0.65;
        setCrashed(true);
        setAttempt((a) => a + 1);
        for (let i = 0; i < 18; i++) {
          const ang = (Math.PI * 2 * i) / 18;
          const spd = 120 + Math.random() * 240;
          p.particles.push({
            x: playerX + playerSize / 2,
            y: groundY - p.y - playerSize / 2,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 60,
            life: 0.55 + Math.random() * 0.2,
            size: 4 + Math.random() * 4,
            color: i % 2 === 0 ? '#1ED760' : '#FFFFFF',
          });
        }
      }

      // --- DRAW ---
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, ambientColor || '#144024');
      bgGrad.addColorStop(0.75, '#121212');
      bgGrad.addColorStop(1, '#09090b');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Subtle beat pulse overlay
      ctx.fillStyle = `rgba(30, 215, 96, ${pulse * 0.08})`;
      ctx.fillRect(0, 0, W, H);

      // Parallax background grid scrolling on beat
      const gridStep = 64;
      const bgOffset = (curBeat * pixelsPerBeat * 0.25) % gridStep;
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let gx = -bgOffset; gx < W; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, groundY);
        ctx.stroke();
      }
      for (let gy = groundY - gridStep; gy > 0; gy -= gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
        ctx.stroke();
      }

      // Floor
      ctx.fillStyle = '#0f0f10';
      ctx.fillRect(0, groundY, W, H - groundY);

      // Floor beat grid
      const floorStep = pixelsPerBeat * 0.5;
      const floorOff = (curBeat * pixelsPerBeat) % floorStep;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      for (let fx = -floorOff; fx < W; fx += floorStep) {
        ctx.beginPath();
        ctx.moveTo(fx, groundY);
        ctx.lineTo(fx, H);
        ctx.stroke();
      }

      // Glowing beat floor line
      ctx.fillStyle = '#1ED760';
      ctx.fillRect(0, groundY - 2, W, 2 + pulse * 2.5);

      // Obstacles
      for (const ob of obstacles) {
        const ox = playerX + (ob.beat - curBeat) * pixelsPerBeat;
        if (ox < -100 || ox > W + 100) continue;

        if (ob.kind === 'block') {
          const bw = playerSize * 1.15;
          const bh = playerSize * 0.95;
          const by = groundY - bh;
          ctx.fillStyle = '#181818';
          ctx.fillRect(ox, by, bw, bh);
          ctx.strokeStyle = '#1ED760';
          ctx.lineWidth = 2;
          ctx.strokeRect(ox + 1, by + 1, bw - 2, bh - 2);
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
      for (let i = p.particles.length - 1; i >= 0; i--) {
        const pt = p.particles[i];
        pt.life -= dt;
        if (pt.life <= 0) {
          p.particles.splice(i, 1);
          continue;
        }
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 450 * dt;
        ctx.globalAlpha = Math.max(0, pt.life * 2);
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
      }
      ctx.globalAlpha = 1;

      // Player cube
      if (p.crashTimer <= 0) {
        const cx = playerX + playerSize / 2;
        const cy = groundY - p.y - playerSize / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(p.angle);
        ctx.fillStyle = '#1ED760';
        ctx.fillRect(-playerSize / 2, -playerSize / 2, playerSize, playerSize);
        ctx.strokeStyle = '#121212';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(-playerSize / 2 + 1, -playerSize / 2 + 1, playerSize - 2, playerSize - 2);
        // Inner GD icon face
        ctx.fillStyle = '#121212';
        const eye = playerSize * 0.18;
        ctx.fillRect(-playerSize * 0.24, -playerSize * 0.2, eye, eye);
        ctx.fillRect(playerSize * 0.08, -playerSize * 0.2, eye, eye);
        ctx.fillRect(-playerSize * 0.26, playerSize * 0.1, playerSize * 0.52, playerSize * 0.14);
        ctx.restore();
      }
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [open, currentTrack?.id, effectiveBpm, ambientColor, bestKey]);

  return (
    <AnimatePresence>
      {open && currentTrack && (
        <motion.div
          key="geometry-dash-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[110] bg-[#121212] no-select overflow-hidden"
          onPointerDown={triggerJump}
        >
          <canvas ref={canvasRef} className="block w-full h-full touch-none" />

          {/* Top HUD */}
          <div
            className="fixed top-0 left-0 right-0 px-4 flex items-center justify-between gap-3 pointer-events-none"
            style={{ paddingTop: 'calc(var(--safe-top) + 12px)' }}
          >
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-white truncate">
                {currentTrack.title}
              </div>
              <div className="text-[12px] text-white/70 tabular-nums">
                {effectiveBpm} BPM · Попытка {attempt} · Рекорд {bestPct}%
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
                  setAttempt(1);
                  setCrashed(false);
                  physicsRef.current.y = 0;
                  physicsRef.current.vy = 0;
                  togglePlay(true);
                }}
                aria-label="С начала"
                className="w-10 h-10 rounded bg-black/40 border border-white/15 flex items-center justify-center text-white active:bg-black/60"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => togglePlay()}
                aria-label={isPlaying ? 'Пауза' : 'Играть'}
                className="w-10 h-10 rounded bg-black/40 border border-white/15 flex items-center justify-center text-white active:bg-black/60"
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
                className="w-10 h-10 rounded bg-black/40 border border-white/15 flex items-center justify-center text-white active:bg-black/60"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Center progress bar tied to song */}
          <div
            className="fixed left-6 right-6 pointer-events-none flex items-center gap-3"
            style={{ top: 'calc(var(--safe-top) + 64px)' }}
          >
            <div className="flex-1 h-1.5 rounded-full bg-black/45 overflow-hidden border border-white/10">
              <div
                className="h-full bg-[#1ED760] transition-[width] duration-150"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="text-[12px] font-medium text-white tabular-nums w-9 text-right">
              {pct}%
            </span>
          </div>

          {/* Bottom hint */}
          <div
            className="fixed bottom-0 left-0 right-0 text-center text-[12px] text-white/60 pointer-events-none"
            style={{ paddingBottom: 'calc(var(--safe-bottom) + 18px)' }}
          >
            {crashed
              ? 'Столкновение — играем дальше'
              : isPlaying
              ? 'Тапайте по экрану или жмите Пробел, чтобы прыгать в ритм'
              : 'Нажмите на экран, чтобы продолжить трек и игру'}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
