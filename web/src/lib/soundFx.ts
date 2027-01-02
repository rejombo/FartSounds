let sharedCtx: AudioContext | null = null;
let lastVariant = -1;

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

function makeNoiseBuffer(ctx: AudioContext, duration: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

function createMasterChain(ctx: AudioContext): DynamicsCompressorNode {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.setValueAtTime(-12, ctx.currentTime);
  comp.knee.setValueAtTime(6, ctx.currentTime);
  comp.ratio.setValueAtTime(10, ctx.currentTime);
  comp.attack.setValueAtTime(0.002, ctx.currentTime);
  comp.release.setValueAtTime(0.12, ctx.currentTime);
  comp.connect(ctx.destination);
  return comp;
}

/** Variant 0: Крикун — loud, bright, brassy high-to-low squeaker */
function playSqueaker(ctx: AudioContext, out: AudioNode): void {
  const now = ctx.currentTime;
  const dur = 0.52;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.95, now + 0.02);
  gain.gain.setValueAtTime(0.9, now + 0.3);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  gain.connect(out);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1650, now);
  filter.frequency.exponentialRampToValueAtTime(520, now + dur);
  filter.Q.setValueAtTime(7.5, now);
  filter.connect(gain);

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(265, now);
  osc.frequency.linearRampToValueAtTime(175, now + 0.14);
  osc.frequency.linearRampToValueAtTime(235, now + 0.25);
  osc.frequency.exponentialRampToValueAtTime(105, now + dur);

  const sub = ctx.createOscillator();
  sub.type = 'square';
  sub.frequency.setValueAtTime(132, now);
  sub.frequency.exponentialRampToValueAtTime(55, now + dur);
  const subGain = ctx.createGain();
  subGain.gain.setValueAtTime(0.45, now);
  sub.connect(subGain);
  subGain.connect(filter);

  const lfo = ctx.createOscillator();
  lfo.type = 'sawtooth';
  lfo.frequency.setValueAtTime(48, now);
  lfo.frequency.linearRampToValueAtTime(28, now + dur);

  const lfoFreq = ctx.createGain();
  lfoFreq.gain.setValueAtTime(58, now);
  lfo.connect(lfoFreq);
  lfoFreq.connect(osc.frequency);

  const lfoFilt = ctx.createGain();
  lfoFilt.gain.setValueAtTime(420, now);
  lfo.connect(lfoFilt);
  lfoFilt.connect(filter.frequency);

  osc.connect(filter);

  const noise = ctx.createBufferSource();
  noise.buffer = makeNoiseBuffer(ctx, dur);
  const nf = ctx.createBiquadFilter();
  nf.type = 'bandpass';
  nf.frequency.setValueAtTime(950, now);
  nf.Q.setValueAtTime(4.0, now);
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.35, now);
  ng.gain.exponentialRampToValueAtTime(0.01, now + dur);
  noise.connect(nf);
  nf.connect(ng);
  ng.connect(out);

  osc.start(now);
  sub.start(now);
  lfo.start(now);
  noise.start(now);
  osc.stop(now + dur + 0.02);
  sub.stop(now + dur + 0.02);
  lfo.stop(now + dur + 0.02);
  noise.stop(now + dur + 0.02);
}

/** Variant 1: С подливой — wet squelchy bubbling ripper + splat tail */
function playWetRipper(ctx: AudioContext, out: AudioNode): void {
  const now = ctx.currentTime;
  const dur = 0.64;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(1.0, now + 0.025);
  gain.gain.setValueAtTime(0.85, now + 0.35);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  gain.connect(out);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1250, now);
  filter.frequency.exponentialRampToValueAtTime(340, now + dur);
  filter.Q.setValueAtTime(9.5, now);
  filter.connect(gain);

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(165, now);
  osc.frequency.linearRampToValueAtTime(95, now + 0.22);
  osc.frequency.linearRampToValueAtTime(140, now + 0.34);
  osc.frequency.exponentialRampToValueAtTime(52, now + dur);

  // Heavy bubbling wet LFO
  const lfo = ctx.createOscillator();
  lfo.type = 'triangle';
  lfo.frequency.setValueAtTime(31, now);
  lfo.frequency.linearRampToValueAtTime(16, now + dur);

  const lfoFreq = ctx.createGain();
  lfoFreq.gain.setValueAtTime(64, now);
  lfo.connect(lfoFreq);
  lfoFreq.connect(osc.frequency);

  const lfoFilt = ctx.createGain();
  lfoFilt.gain.setValueAtTime(560, now);
  lfo.connect(lfoFilt);
  lfoFilt.connect(filter.frequency);

  osc.connect(filter);

  // Wet splat noise modulated by LFO
  const noise = ctx.createBufferSource();
  noise.buffer = makeNoiseBuffer(ctx, dur);
  const nf = ctx.createBiquadFilter();
  nf.type = 'bandpass';
  nf.frequency.setValueAtTime(780, now);
  nf.frequency.exponentialRampToValueAtTime(420, now + dur);
  nf.Q.setValueAtTime(6.5, now);

  const lfoNoise = ctx.createGain();
  lfoNoise.gain.setValueAtTime(340, now);
  lfo.connect(lfoNoise);
  lfoNoise.connect(nf.frequency);

  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.55, now);
  ng.gain.setValueAtTime(0.65, now + 0.38);
  ng.gain.exponentialRampToValueAtTime(0.01, now + dur);

  noise.connect(nf);
  nf.connect(ng);
  ng.connect(out);

  osc.start(now);
  lfo.start(now);
  noise.start(now);
  osc.stop(now + dur + 0.02);
  lfo.stop(now + dur + 0.02);
  noise.stop(now + dur + 0.02);
}

/** Variant 2: Двойной залп — short punch + louder ascending squeaker rip */
function playDoubleBlast(ctx: AudioContext, out: AudioNode): void {
  const playBurst = (offset: number, dur: number, fStart: number, fEnd: number, flutter: number) => {
    const t0 = ctx.currentTime + offset;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.95, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    g.connect(out);

    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1400, t0);
    f.Q.setValueAtTime(7.0, t0);
    f.connect(g);

    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(fStart, t0);
    o.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);

    const lfo = ctx.createOscillator();
    lfo.type = 'sawtooth';
    lfo.frequency.setValueAtTime(flutter, t0);
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(48, t0);
    lfo.connect(lg);
    lg.connect(o.frequency);

    o.connect(f);

    const n = ctx.createBufferSource();
    n.buffer = makeNoiseBuffer(ctx, dur);
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.setValueAtTime(880, t0);
    nf.Q.setValueAtTime(4.5, t0);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.42, t0);
    ng.gain.exponentialRampToValueAtTime(0.01, t0 + dur);
    n.connect(nf);
    nf.connect(ng);
    ng.connect(out);

    o.start(t0);
    lfo.start(t0);
    n.start(t0);
    o.stop(t0 + dur + 0.02);
    lfo.stop(t0 + dur + 0.02);
    n.stop(t0 + dur + 0.02);
  };

  playBurst(0, 0.2, 185, 95, 38);
  playBurst(0.25, 0.42, 235, 78, 44);
}

/** Variant 3: Пулемётный треск — crisp wet machine-gun flap */
function playMachineGun(ctx: AudioContext, out: AudioNode): void {
  const now = ctx.currentTime;
  const dur = 0.58;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.95, now + 0.015);
  gain.gain.setValueAtTime(0.9, now + 0.36);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  gain.connect(out);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1500, now);
  filter.frequency.exponentialRampToValueAtTime(420, now + dur);
  filter.Q.setValueAtTime(8.5, now);
  filter.connect(gain);

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(205, now);
  osc.frequency.exponentialRampToValueAtTime(64, now + dur);

  const gate = ctx.createOscillator();
  gate.type = 'square';
  gate.frequency.setValueAtTime(23, now);
  gate.frequency.linearRampToValueAtTime(15, now + dur);

  const gateFreq = ctx.createGain();
  gateFreq.gain.setValueAtTime(75, now);
  gate.connect(gateFreq);
  gateFreq.connect(osc.frequency);

  const gateFilt = ctx.createGain();
  gateFilt.gain.setValueAtTime(650, now);
  gate.connect(gateFilt);
  gateFilt.connect(filter.frequency);

  osc.connect(filter);

  const noise = ctx.createBufferSource();
  noise.buffer = makeNoiseBuffer(ctx, dur);
  const nf = ctx.createBiquadFilter();
  nf.type = 'bandpass';
  nf.frequency.setValueAtTime(1050, now);
  nf.Q.setValueAtTime(5.0, now);
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.5, now);
  ng.gain.exponentialRampToValueAtTime(0.01, now + dur);
  noise.connect(nf);
  nf.connect(ng);
  ng.connect(out);

  osc.start(now);
  gate.start(now);
  noise.start(now);
  osc.stop(now + dur + 0.02);
  gate.stop(now + dur + 0.02);
  noise.stop(now + dur + 0.02);
}

const VARIANTS = [playSqueaker, playWetRipper, playDoubleBlast, playMachineGun];

/**
 * Plays a random loud, squeaky/wet fart sound via Web Audio API (no external files needed).
 */
export function playFartSound(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    let idx = Math.floor(Math.random() * VARIANTS.length);
    if (idx === lastVariant) {
      idx = (idx + 1) % VARIANTS.length;
    }
    lastVariant = idx;

    const master = createMasterChain(ctx);
    VARIANTS[idx](ctx, master);
  } catch {
    // ignore audio errors
  }
}
