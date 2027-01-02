import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Volume2 } from 'lucide-react';

const PHRASES = [
  { text: 'Добро пожаловать в FartSounds', audio: '/audio/intro-1.mp3' },
  { text: 'Спасибо, что пользуетесь анальным инструментом', audio: '/audio/intro-2.mp3' },
  { text: 'Наслаждайтесь процессом', audio: '/audio/intro-3.mp3' },
];

interface AppIntroProps {
  onDone: () => void;
}

export const AppIntro: React.FC<AppIntroProps> = ({ onDone }) => {
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [awaitingTap, setAwaitingTap] = useState(false);
  const [progress, setProgress] = useState(0);
  const runningRef = useRef(false);
  const doneRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    try {
      audioRef.current?.pause();
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
    setProgress(100);
    setTimeout(onDone, 320);
  }, [onDone]);

  const speakFallback = useCallback((text: string, onEnd: () => void) => {
    try {
      if (!('speechSynthesis' in window)) {
        setTimeout(onEnd, 2200);
        return;
      }
      const voices = window.speechSynthesis.getVoices() || [];
      const ru = voices.filter((v) => v.lang.toLowerCase().startsWith('ru'));
      const female =
        ru.find((v) =>
          /milena|katya|irina|elena|svetlana|google русский|anna|olga|female|yandex/i.test(v.name)
        ) || ru[0];
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ru-RU';
      u.rate = 0.96;
      u.pitch = 1.15;
      if (female) u.voice = female;
      let called = false;
      const done = () => {
        if (called) return;
        called = true;
        onEnd();
      };
      u.onend = done;
      u.onerror = done;
      window.speechSynthesis.speak(u);
      setTimeout(done, Math.max(2500, text.length * 75));
    } catch {
      setTimeout(onEnd, 2200);
    }
  }, []);

  const startSequence = useCallback(
    (userInitiated: boolean) => {
      if (runningRef.current || doneRef.current) return;
      runningRef.current = true;
      setPlaying(true);
      setAwaitingTap(false);

      let idx = 0;

      const playStep = () => {
        if (doneRef.current) return;
        if (idx >= PHRASES.length) {
          finish();
          return;
        }
        setPhaseIdx(idx);
        setProgress(((idx + 0.15) / PHRASES.length) * 100);

        const item = PHRASES[idx];
        const audio = new Audio(item.audio);
        audio.preload = 'auto';
        audioRef.current = audio;

        let advanced = false;
        const advance = () => {
          if (advanced || doneRef.current) return;
          advanced = true;
          setProgress(((idx + 1) / PHRASES.length) * 100);
          idx += 1;
          setTimeout(playStep, 220);
        };

        audio.onended = advance;
        audio.onerror = () => {
          speakFallback(item.text, advance);
        };

        audio.play().catch((err) => {
          // Autoplay blocked by browser before gesture -> wait cleanly for tap (NOT skippable!)
          if (!userInitiated && idx === 0 && (err?.name === 'NotAllowedError' || !audio.currentTime)) {
            runningRef.current = false;
            setPlaying(false);
            setAwaitingTap(true);
            return;
          }
          speakFallback(item.text, advance);
        });
      };

      playStep();
    },
    [finish, speakFallback]
  );

  useEffect(() => {
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (isIOS) {
      setAwaitingTap(true);
    } else {
      startSequence(false);
    }
    return () => {
      doneRef.current = true;
      try {
        audioRef.current?.pause();
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      onClick={() => {
        if (awaitingTap && !playing) startSequence(true);
      }}
      className="fixed inset-0 z-[200] bg-[#0e0f0e] flex flex-col items-center justify-center px-6 text-center no-select overflow-hidden"
    >
      {/* Animated ambient fume glow behind logo */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute w-72 h-72 rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(30,215,96,0.28) 0%, rgba(164,185,78,0.12) 45%, transparent 72%)',
        }}
        animate={{ scale: [0.92, 1.18, 0.96], opacity: [0.65, 1, 0.7] }}
        transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
      />

      {/* Animated orbiting haze rings */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute w-48 h-48 rounded-full border border-[#1ED760]/25"
        animate={{ scale: [1, 1.35], opacity: [0.55, 0] }}
        transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut' }}
      />
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute w-48 h-48 rounded-full border border-[#b8c456]/25"
        animate={{ scale: [1, 1.45], opacity: [0.45, 0] }}
        transition={{ duration: 2.2, delay: 1.1, repeat: Infinity, ease: 'easeOut' }}
      />

      {/* Animated Logo */}
      <motion.div
        initial={{ scale: 0.6, opacity: 0, rotate: -12 }}
        animate={
          playing
            ? { scale: [1, 1.07, 1], opacity: 1, rotate: [0, 3, -3, 0] }
            : { scale: 1, opacity: 1, rotate: 0 }
        }
        transition={
          playing
            ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' }
            : { duration: 0.6, ease: [0.22, 1, 0.36, 1] }
        }
        className="relative z-10 w-32 h-32 rounded-full overflow-hidden shadow-[0_0_48px_rgba(30,215,96,0.4)] mb-6"
      >
        <img
          src="/icons/logo.png"
          alt="FartSounds"
          className="w-full h-full object-cover"
          draggable={false}
        />
      </motion.div>

      <motion.h1
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15, duration: 0.45 }}
        className="relative z-10 text-[34px] font-semibold text-[#EDEDED] tracking-[-0.02em]"
      >
        FartSounds
      </motion.h1>

      {/* Active Phrase Subtitles */}
      <div className="relative z-10 min-h-[64px] max-w-sm flex items-center justify-center mt-4">
        <motion.p
          key={phaseIdx}
          initial={{ opacity: 0, y: 10, filter: 'blur(4px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="text-[17px] font-medium leading-snug text-[#D8E2D6]"
        >
          {PHRASES[phaseIdx].text}
        </motion.p>
      </div>

      {/* Unskippable progress bar or single start button if browser requires gesture */}
      {awaitingTap && !playing ? (
        <motion.button
          type="button"
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          whileTap={{ scale: 0.95 }}
          onClick={(e) => {
            e.stopPropagation();
            startSequence(true);
          }}
          className="relative z-10 mt-8 h-12 px-8 rounded-full bg-[#1ED760] text-[#121212] text-[15px] font-semibold flex items-center gap-2 shadow-[0_8px_28px_rgba(30,215,96,0.35)]"
        >
          <Volume2 className="w-5 h-5" />
          Войти в FartSounds
        </motion.button>
      ) : (
        <div className="relative z-10 mt-8 w-52 h-1 rounded-full bg-white/15 overflow-hidden">
          <motion.div
            className="h-full bg-[#1ED760]"
            animate={{ width: `${progress}%` }}
            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
      )}
    </motion.div>
  );
};
