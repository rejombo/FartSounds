import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Disc3, Volume2 } from 'lucide-react';

const PHRASES = [
  'Добро пожаловать в FartSounds',
  'Спасибо, что пользуетесь анальным инструментом',
  'Наслаждайтесь процессом',
];

function pickRussianFemaleVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (voices.length === 0) return null;

  const ruVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('ru'));
  if (ruVoices.length === 0) return null;

  const femaleHints = ['milena', 'katya', 'irina', 'elena', 'svetlana', 'google русский', 'anna', 'olga', 'female', 'woman', 'yandex', 'dariya'];
  const preferred = ruVoices.find((v) =>
    femaleHints.some((hint) => v.name.toLowerCase().includes(hint))
  );
  return preferred || ruVoices[0];
}

interface AppIntroProps {
  onDone: () => void;
}

export const AppIntro: React.FC<AppIntroProps> = ({ onDone }) => {
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [started, setStarted] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const cancelledRef = useRef(false);
  const runningRef = useRef(false);

  const finish = useCallback(() => {
    if (cancelledRef.current) return;
    cancelledRef.current = true;
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
    onDone();
  }, [onDone]);

  const speakSequence = useCallback(() => {
    if (runningRef.current || cancelledRef.current) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      window.setTimeout(finish, 1800);
      return;
    }

    runningRef.current = true;
    setStarted(true);
    setNeedsTap(false);

    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }

    const voice = pickRussianFemaleVoice();
    let idx = 0;

    const sayNext = () => {
      if (cancelledRef.current) return;
      if (idx >= PHRASES.length) {
        window.setTimeout(finish, 350);
        return;
      }

      setPhraseIdx(idx);
      const utter = new SpeechSynthesisUtterance(PHRASES[idx]);
      utter.lang = 'ru-RU';
      utter.rate = 0.96;
      utter.pitch = 1.12;
      utter.volume = 1.0;
      if (voice) utter.voice = voice;

      let advanced = false;
      const advance = () => {
        if (advanced || cancelledRef.current) return;
        advanced = true;
        idx += 1;
        window.setTimeout(sayNext, 260);
      };

      utter.onend = advance;
      utter.onerror = () => {
        // On mobile browsers where autoplay speech is blocked before gesture
        if (idx === 0 && !started) {
          runningRef.current = false;
          setNeedsTap(true);
          return;
        }
        advance();
      };

      try {
        window.speechSynthesis.speak(utter);
      } catch {
        runningRef.current = false;
        setNeedsTap(true);
        return;
      }

      // Safety timer in case onend never fires on iOS Safari
      const estMs = Math.max(2400, PHRASES[idx].length * 75);
      window.setTimeout(() => {
        if (!advanced && !cancelledRef.current && window.speechSynthesis.speaking) {
          return;
        }
        advance();
      }, estMs);
    };

    // Slight delay so voices list initializes cleanly
    window.setTimeout(sayNext, 120);
  }, [finish, started]);

  useEffect(() => {
    cancelledRef.current = false;
    runningRef.current = false;

    const tryAutoStart = () => {
      if (cancelledRef.current || runningRef.current) return;
      const ua = navigator.userAgent.toLowerCase();
      const isIOS = /iphone|ipad|ipod/.test(ua);
      if (isIOS) {
        // iOS Safari strictly requires a user tap to unlock SpeechSynthesis
        setNeedsTap(true);
        return;
      }
      speakSequence();
      // If speechSynthesis didn't begin speaking shortly (autoplay blocked), show tap prompt
      window.setTimeout(() => {
        if (!cancelledRef.current && !window.speechSynthesis?.speaking && phraseIdx === 0) {
          // keep visible cleanly; user can tap anytime
        }
      }, 650);
    };

    if ('speechSynthesis' in window && window.speechSynthesis.getVoices().length === 0) {
      const handler = () => {
        window.speechSynthesis.removeEventListener('voiceschanged', handler);
        tryAutoStart();
      };
      window.speechSynthesis.addEventListener('voiceschanged', handler);
      const fallback = window.setTimeout(() => {
        window.speechSynthesis.removeEventListener('voiceschanged', handler);
        tryAutoStart();
      }, 500);
      return () => {
        cancelledRef.current = true;
        window.clearTimeout(fallback);
        window.speechSynthesis.removeEventListener('voiceschanged', handler);
        window.speechSynthesis.cancel();
      };
    }

    tryAutoStart();
    return () => {
      cancelledRef.current = true;
      try {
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
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-0 z-[150] bg-[#121212] flex flex-col items-center justify-center px-6 text-center no-select"
      onClick={() => {
        if (!runningRef.current) speakSequence();
      }}
    >
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="w-20 h-20 rounded-full bg-[#1ED760] flex items-center justify-center mb-5"
      >
        <Disc3 className="w-10 h-10 text-[#121212]" strokeWidth={1.75} />
      </motion.div>

      <h1 className="text-[32px] font-semibold text-[#EDEDED] tracking-[-0.02em] mb-4">
        FartSounds
      </h1>

      <div className="min-h-[56px] max-w-sm flex items-center justify-center">
        <motion.p
          key={phraseIdx}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="text-[16px] leading-snug text-[#A1A1A6]"
        >
          {PHRASES[phraseIdx]}
        </motion.p>
      </div>

      <div className="mt-10 flex items-center gap-3">
        {needsTap && !started && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              speakSequence();
            }}
            className="h-11 px-6 rounded-full bg-[#1ED760] text-[#121212] text-[14px] font-medium flex items-center gap-2 active:scale-95 transition-transform"
          >
            <Volume2 className="w-4 h-4" />
            Включить интро
          </button>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            finish();
          }}
          className="h-11 px-6 rounded-full border border-white/25 text-[#EDEDED] text-[14px] font-medium active:bg-white/10 transition-colors"
        >
          {started ? 'Пропустить' : 'Войти'}
        </button>
      </div>
    </motion.div>
  );
};
