import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { SkipForward, Volume2 } from 'lucide-react';

const INTRO_AUDIO_URL = '/audio/intro.mp3';
const PLAYBACK_RATE = 1.25;

interface AppIntroProps {
  onDone: () => void;
}

/**
 * Marmok-style punchy animated intro:
 * - Dynamic comic sunburst rays + rotating speed lines
 * - Elastic logo slam + RGB pop glitch + energetic bounce
 * - Plays user's custom greeting audio at 1.25× speed (preservesPitch = true)
 * - ZERO subtitles: sleek loading progress bar synced to audio playback
 * - Crisp "Пропустить" button for instant entry
 */
export const AppIntro: React.FC<AppIntroProps> = ({ onDone }) => {
  const [playing, setPlaying] = useState(false);
  const [awaitingTap, setAwaitingTap] = useState(false);
  const [progress, setProgress] = useState(0);
  const doneRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number>(0);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    cancelAnimationFrame(rafRef.current);
    try {
      audioRef.current?.pause();
    } catch {
      // ignore
    }
    setProgress(100);
    setTimeout(onDone, 180);
  }, [onDone]);

  const startIntro = useCallback(
    (userInitiated: boolean) => {
      if (doneRef.current) return;
      if (audioRef.current && !audioRef.current.paused) return;

      const audio = new Audio(INTRO_AUDIO_URL);
      audio.preload = 'auto';
      audio.playbackRate = PLAYBACK_RATE;
      (audio as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).preservesPitch = true;
      (audio as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
      audioRef.current = audio;

      const tick = () => {
        if (doneRef.current) return;
        const dur = audio.duration;
        if (Number.isFinite(dur) && dur > 0) {
          const pct = Math.min(100, (audio.currentTime / dur) * 100);
          setProgress(pct);
        }
        if (!audio.paused && !audio.ended) {
          rafRef.current = requestAnimationFrame(tick);
        }
      };

      audio.onended = () => finish();
      audio.onerror = () => finish();
      audio.onplay = () => {
        audio.playbackRate = PLAYBACK_RATE;
        setPlaying(true);
        setAwaitingTap(false);
        rafRef.current = requestAnimationFrame(tick);
      };

      audio.play().catch((err) => {
        if (!userInitiated && err?.name === 'NotAllowedError') {
          setPlaying(false);
          setAwaitingTap(true);
          return;
        }
        finish();
      });
    },
    [finish],
  );

  useEffect(() => {
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isIOS) {
      setAwaitingTap(true);
    } else {
      startIntro(false);
    }
    return () => {
      doneRef.current = true;
      cancelAnimationFrame(rafRef.current);
      try {
        audioRef.current?.pause();
      } catch {
        // ignore
      }
    };
  }, [startIntro]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.08 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      onClick={() => {
        if (awaitingTap && !playing) startIntro(true);
      }}
      className="fixed inset-0 z-[200] bg-[#0b0d0b] flex flex-col items-center justify-center px-6 text-center no-select overflow-hidden"
    >
      {/* Marmok-style rotating comic sunburst rays */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute w-[220vmax] h-[220vmax] opacity-25"
        style={{
          background:
            'repeating-conic-gradient(from 0deg, rgba(30,215,96,0.38) 0deg 12deg, transparent 12deg 28deg)',
        }}
        animate={{ rotate: 360 }}
        transition={{ duration: 14, repeat: Infinity, ease: 'linear' }}
      />

      {/* Vignette to keep focus razor-sharp on center logo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at center, rgba(11,13,11,0.12) 0%, rgba(11,13,11,0.72) 55%, #0b0d0b 90%)',
        }}
      />

      {/* Explosive shockwave rings */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute w-44 h-44 rounded-full border-[3px] border-[#1ED760]/70"
        animate={{ scale: [0.85, 2.3], opacity: [0.85, 0] }}
        transition={{ duration: 1.15, repeat: Infinity, ease: 'easeOut' }}
      />
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute w-44 h-44 rounded-full border-[2px] border-[#facc15]/60"
        animate={{ scale: [0.85, 2.6], opacity: [0.65, 0] }}
        transition={{ duration: 1.15, delay: 0.55, repeat: Infinity, ease: 'easeOut' }}
      />

      {/* Skip Button (top-right, safe-area aware) */}
      <motion.button
        type="button"
        initial={{ opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: 0.15, duration: 0.3 }}
        whileTap={{ scale: 0.94 }}
        onClick={(e) => {
          e.stopPropagation();
          finish();
        }}
        style={{ top: 'calc(var(--safe-top) + 14px)' }}
        className="fixed right-4 z-20 h-9 px-3.5 rounded-full bg-white/10 border border-white/20 backdrop-blur-md text-[13px] font-medium text-[#EDEDED] flex items-center gap-1.5 active:bg-white/20"
      >
        Пропустить
        <SkipForward className="w-3.5 h-3.5 fill-current" />
      </motion.button>

      {/* Marmok-style punchy logo slam with subtle RGB offset flash */}
      <div className="relative z-10 mb-7">
        {/* Magenta / Cyan comic glitch shadow layers */}
        <motion.div
          aria-hidden="true"
          className="absolute inset-0 w-36 h-36 rounded-full bg-[#ff2a6d]/55 blur-[2px]"
          animate={
            playing
              ? { x: [0, -5, 4, -2, 0], y: [0, 3, -3, 1, 0], scale: [1, 1.04, 0.98, 1] }
              : { x: 0, y: 0 }
          }
          transition={{ duration: 0.42, repeat: Infinity, repeatDelay: 0.9 }}
        />
        <motion.div
          aria-hidden="true"
          className="absolute inset-0 w-36 h-36 rounded-full bg-[#05d9e8]/55 blur-[2px]"
          animate={
            playing
              ? { x: [0, 5, -4, 2, 0], y: [0, -3, 3, -1, 0], scale: [1, 1.03, 0.99, 1] }
              : { x: 0, y: 0 }
          }
          transition={{ duration: 0.42, delay: 0.04, repeat: Infinity, repeatDelay: 0.9 }}
        />

        <motion.div
          initial={{ scale: 0.25, rotate: -26, opacity: 0 }}
          animate={
            playing
              ? {
                  scale: [1, 1.12, 0.95, 1.06, 1],
                  rotate: [0, -6, 6, -3, 0],
                  opacity: 1,
                }
              : { scale: 1, rotate: -4, opacity: 1 }
          }
          transition={
            playing
              ? { duration: 0.65, repeat: Infinity, repeatDelay: 0.2, ease: [0.34, 1.56, 0.64, 1] }
              : { duration: 0.52, ease: [0.34, 1.56, 0.64, 1] }
          }
          className="relative w-36 h-36 rounded-full overflow-hidden border-[3px] border-white shadow-[0_0_52px_rgba(30,215,96,0.55)]"
        >
          <img
            src="/icons/logo.png"
            alt="FartSounds"
            className="w-full h-full object-cover"
            draggable={false}
          />
        </motion.div>
      </div>

      {/* Punchy slanted Marmok-style title */}
      <motion.h1
        initial={{ scale: 1.7, opacity: 0, rotate: -6 }}
        animate={
          playing
            ? { scale: [1, 1.06, 1], opacity: 1, rotate: [-3, -1, -3] }
            : { scale: 1, opacity: 1, rotate: -3 }
        }
        transition={
          playing
            ? { duration: 0.62, repeat: Infinity, ease: 'easeInOut' }
            : { duration: 0.36, delay: 0.1, ease: [0.34, 1.56, 0.64, 1] }
        }
        className="relative z-10 text-[40px] font-extrabold text-white tracking-[-0.03em] uppercase"
        style={{
          textShadow: '3px 3px 0px #1ED760, -2px -2px 0px #ff2a6d',
        }}
      >
        FartSounds
      </motion.h1>

      {/* Loading bar synced to greeting audio (NO subtitles!) OR start button on iOS */}
      {awaitingTap && !playing ? (
        <motion.button
          type="button"
          initial={{ opacity: 0, y: 18, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          whileTap={{ scale: 0.94 }}
          transition={{ duration: 0.32, ease: [0.34, 1.56, 0.64, 1] }}
          onClick={(e) => {
            e.stopPropagation();
            startIntro(true);
          }}
          className="relative z-10 mt-10 h-12 px-8 rounded-full bg-[#1ED760] text-[#0b0d0b] text-[15px] font-bold uppercase tracking-wide flex items-center gap-2 shadow-[0_10px_32px_rgba(30,215,96,0.45)]"
        >
          <Volume2 className="w-5 h-5" />
          Погнали
        </motion.button>
      ) : (
        <div className="relative z-10 mt-10 w-60 max-w-[78vw]">
          <div className="h-2.5 rounded-full bg-white/15 overflow-hidden border border-white/20 p-[2px]">
            <motion.div
              className="h-full rounded-full bg-[#1ED760]"
              style={{
                width: `${Math.max(4, progress)}%`,
                boxShadow: '0 0 12px rgba(30,215,96,0.8)',
              }}
              transition={{ duration: 0.08, ease: 'linear' }}
            />
          </div>
          <div className="mt-2.5 text-[11px] font-semibold tracking-[0.18em] uppercase text-white/55 tabular-nums">
            {Math.round(progress)}%
          </div>
        </div>
      )}
    </motion.div>
  );
};
