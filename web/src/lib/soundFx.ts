let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

/**
 * Synthesizes a short, punchy fart sound via Web Audio API (works offline & on iOS Safari tap).
 */
export function playFartSound(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const duration = 0.44;

    // Master envelope
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.001, now);
    masterGain.gain.linearRampToValueAtTime(0.45, now + 0.025);
    masterGain.gain.setValueAtTime(0.42, now + 0.18);
    masterGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    masterGain.connect(ctx.destination);

    // Low-pass filter for warm bassy body
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.setValueAtTime(340, now);
    bodyFilter.frequency.exponentialRampToValueAtTime(140, now + duration);
    bodyFilter.Q.setValueAtTime(4.5, now);
    bodyFilter.connect(masterGain);

    // Main low oscillator with downward pitch bend
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + duration);

    // Flutter LFO modulating both frequency & filter for realistic brrrap texture
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(34, now);
    lfo.frequency.linearRampToValueAtTime(19, now + duration);

    const lfoFreqGain = ctx.createGain();
    lfoFreqGain.gain.setValueAtTime(28, now);
    lfo.connect(lfoFreqGain);
    lfoFreqGain.connect(osc.frequency);

    const lfoFilterGain = ctx.createGain();
    lfoFilterGain.gain.setValueAtTime(110, now);
    lfo.connect(lfoFilterGain);
    lfoFilterGain.connect(bodyFilter.frequency);

    osc.connect(bodyFilter);

    // Short filtered noise burst for airy edge
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.setValueAtTime(240, now);
    noiseFilter.Q.setValueAtTime(2.5, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.16, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(masterGain);

    osc.start(now);
    lfo.start(now);
    noise.start(now);

    osc.stop(now + duration + 0.02);
    lfo.stop(now + duration + 0.02);
    noise.stop(now + duration + 0.02);
  } catch {
    // ignore audio errors
  }
}
