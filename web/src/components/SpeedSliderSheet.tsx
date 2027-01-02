import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';

interface SpeedSliderSheetProps {
  open: boolean;
  value: number;
  onChange: (rate: number) => void;
  onClose: () => void;
}

const MIN_SPEED = 0.5;
const MAX_SPEED = 2.5;
const STEP = 0.1;
const TICK_SPACING = 18;
const PRESETS = [0.8, 1, 1.2, 1.5, 2];

const TOTAL_TICKS = Math.round((MAX_SPEED - MIN_SPEED) / STEP);
const TICKS = Array.from({ length: TOTAL_TICKS + 1 }, (_, i) =>
  Math.round((MIN_SPEED + i * STEP) * 10) / 10
);

export const SpeedSliderSheet: React.FC<SpeedSliderSheetProps> = ({
  open,
  value,
  onChange,
  onClose,
}) => {
  const startValueRef = useRef(value);
  const draggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartValRef = useRef(value);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) {
      startValueRef.current = value;
      const t = window.setTimeout(() => closeBtnRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onChange(startValueRef.current);
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        onChange(Math.min(MAX_SPEED, Math.round((value + STEP) * 10) / 10));
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        onChange(Math.max(MIN_SPEED, Math.round((value - STEP) * 10) / 10));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, value, onChange, onClose]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    draggingRef.current = true;
    dragStartXRef.current = e.clientX;
    dragStartValRef.current = value;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    const dx = e.clientX - dragStartXRef.current;
    const deltaSteps = -Math.round(dx / TICK_SPACING);
    const next = Math.max(
      MIN_SPEED,
      Math.min(MAX_SPEED, Math.round((dragStartValRef.current + deltaSteps * STEP) * 10) / 10)
    );
    if (next !== value) onChange(next);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    draggingRef.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const activeIdx = Math.round((value - MIN_SPEED) / STEP);
  const offsetPx = -activeIdx * TICK_SPACING;
  const isModified = Math.abs(value - 1) > 0.01;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="speed-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-end justify-center bg-black/65"
          onClick={onClose}
        >
          <motion.div
            key="speed-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Скорость воспроизведения"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-[20px] bg-[#181818] border-t border-white/[0.08] px-6 pt-3 no-select"
            style={{ paddingBottom: 'calc(var(--safe-bottom) + 24px)' }}
          >
            {/* Drag handle */}
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mb-4" />

            <div className="flex items-center justify-between mb-6">
              <h3 className="text-[16px] font-medium text-[#EDEDED]">Скорость</h3>
              <button
                ref={closeBtnRef}
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="w-9 h-9 rounded-full bg-[#2A2A2A] flex items-center justify-center text-[#E8E8E4] active:bg-[#383838] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ED760]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Real-time numeric readout */}
            <div className="text-center mb-5">
              <span
                className={`text-[36px] font-medium tabular-nums transition-colors ${
                  isModified ? 'text-[#1ED760]' : 'text-[#EDEDED]'
                }`}
              >
                {value.toFixed(1)}×
              </span>
            </div>

            {/* Ruler-style draggable slider */}
            <div
              className="relative h-[68px] overflow-hidden cursor-ew-resize touch-none mb-6"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              {/* Fade edges */}
              <div className="pointer-events-none absolute inset-y-0 left-0 w-12 z-10 bg-gradient-to-r from-[#181818] to-transparent" />
              <div className="pointer-events-none absolute inset-y-0 right-0 w-12 z-10 bg-gradient-to-l from-[#181818] to-transparent" />

              {/* Center indicator needle */}
              <div
                className={`pointer-events-none absolute left-1/2 -translate-x-1/2 top-0 w-[3px] h-9 rounded-full z-20 transition-colors ${
                  isModified ? 'bg-[#1ED760]' : 'bg-white'
                }`}
              />

              {/* Moving ruler ticks */}
              <motion.div
                className="absolute left-1/2 top-0 flex items-start"
                animate={{ x: offsetPx }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                {TICKS.map((tick) => {
                  const isMajor = Math.abs(tick * 2 - Math.round(tick * 2)) < 0.01;
                  const isSelected = Math.abs(tick - value) < 0.01;
                  return (
                    <div
                      key={tick}
                      className="flex flex-col items-center shrink-0"
                      style={{ width: TICK_SPACING, marginLeft: tick === MIN_SPEED ? -TICK_SPACING / 2 : 0 }}
                    >
                      <div
                        className={`w-[2px] rounded-full transition-colors ${
                          isSelected
                            ? isModified
                              ? 'h-8 bg-[#1ED760]'
                              : 'h-8 bg-white'
                            : isMajor
                            ? 'h-6 bg-[#9C9B9A]'
                            : 'h-3.5 bg-[#736867]/60 mt-1'
                        }`}
                      />
                      {isMajor && (
                        <span
                          className={`text-[11px] tabular-nums mt-2.5 ${
                            isSelected ? 'text-white font-semibold' : 'text-[#9C9B9A]'
                          }`}
                        >
                          {tick.toFixed(1)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </motion.div>
            </div>

            {/* Quick-select presets */}
            <div className="grid grid-cols-5 gap-2">
              {PRESETS.map((preset) => {
                const active = Math.abs(value - preset) < 0.01;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onChange(preset)}
                    className={`h-10 rounded-lg text-[13px] font-medium tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1ED760] ${
                      active
                        ? 'bg-[#1ED760] text-[#121212]'
                        : 'bg-[#242424] text-[#EDEDED] active:bg-[#323232]'
                    }`}
                  >
                    {preset === 1 ? '1×' : `${preset}×`}
                  </button>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
