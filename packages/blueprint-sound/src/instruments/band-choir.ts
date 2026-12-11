/**
 * Band Choir (ticket T03): six sustained voices, one per EEG band. Each band's
 * centre frequency is shifted up five octaves (×32) to become its voice's
 * pitch, and the band's power sets how loud that voice sings:
 *
 *   delta 2 Hz → 64 Hz · theta 6 → 192 · alpha 10 → 320 · smr 13.5 → 432 · beta 22 → 704 · gamma 40 → 1280
 *
 * These are harmonics of 64 Hz (C2 at "scientific pitch", C4 = 256 Hz), so the
 * chord is consonant: C, G, E, A, a "blue" 11th harmonic and E.
 *
 * Each voice has its own vowel (a PeriodicWave shaped by vowel formants), two
 * slightly detuned copies that beat slowly, a gentle vibrato and a slow swell,
 * so it sounds like a small choir rather than test tones. Shaping the vowel in
 * the waveform keeps the instrument light enough for phones: no filters per voice.
 *
 * Graph:
 *   per band: 2 vowel oscillators ─ level (band power) ─ movement ─ band lost ─ pan ─┐
 *   choir bus (steady overall loudness) ─ lowpass (air) ─────────────────────────────┼─ soft limiter ─ output
 *   quiet pad (C3 G3 E4) ─ lowpass (air) ─ level (air) ─┐                           │
 *   air noise ─ bandpass ─ level (air) ─────────────────┴─ air lost ─────────────────┤
 *   shimmer notes ─ pan L/R ─┬───────────────────────────────────────────────────────┤
 *                            └─ echo ────────────────────────────────────────────────┘
 */
import type { Instrument, InstrumentDefinition, InstrumentInput, InstrumentTrigger, Scene } from '../contracts.js';
import {
  InputBank,
  LOST_TAU,
  LostFader,
  OneShots,
  audioTime,
  clamp01,
  expLerp,
  gainNode,
  glide,
  loopNoise,
  lowCrestCoefficients,
  normalisedRms,
  noiseBuffer,
  panner,
  pluck,
  setAt,
  softLimiter,
} from './shared-t03-audio.js';

interface Formant {
  /** Centre frequency, Hz. */
  f: number;
  /** Bandwidth, Hz. */
  bw: number;
  gain: number;
}

interface Voice {
  name: 'delta' | 'theta' | 'alpha' | 'smr' | 'beta' | 'gamma';
  label: string;
  /** The band's centre frequency in the brain, Hz. */
  band: number;
  /** Vowel formants, or explicit harmonic amplitudes. */
  formants?: Formant[];
  harmonics?: number[];
  /** Spectral tilt: harmonic k is divided by k^tilt. */
  tilt: number;
  /** Level so the six voices sound balanced. */
  trim: number;
  pan: number;
  /** Detune between the two copies, in cents. */
  spread: number;
  vibratoRate: number;
  vibratoCents: number;
  /** Rate of the slow swell and drift, Hz. */
  slowRate: number;
}

// Vowel formants (rough averages for sung vowels).
const OO: Formant[] = [
  { f: 320, bw: 90, gain: 1 },
  { f: 800, bw: 110, gain: 0.3 },
  { f: 2500, bw: 200, gain: 0.04 },
];
const OH: Formant[] = [
  { f: 450, bw: 90, gain: 1 },
  { f: 820, bw: 110, gain: 0.55 },
  { f: 2800, bw: 220, gain: 0.06 },
];
const AH: Formant[] = [
  { f: 800, bw: 100, gain: 1 },
  { f: 1150, bw: 120, gain: 0.55 },
  { f: 2900, bw: 220, gain: 0.12 },
];
const EH: Formant[] = [
  { f: 560, bw: 100, gain: 1 },
  { f: 1850, bw: 140, gain: 0.45 },
  { f: 2600, bw: 220, gain: 0.14 },
];
const EE: Formant[] = [
  { f: 700, bw: 140, gain: 1 },
  { f: 2250, bw: 220, gain: 0.5 },
  { f: 3000, bw: 260, gain: 0.25 },
];

const SHIFT = 32; // five octaves

const VOICES: readonly Voice[] = [
  { name: 'delta', label: 'Delta', band: 2, formants: OO, tilt: 0.75, trim: 1, pan: 0, spread: 9, vibratoRate: 4.7, vibratoCents: 3, slowRate: 0.061 },
  { name: 'theta', label: 'Theta', band: 6, formants: OH, tilt: 0.9, trim: 0.9, pan: -0.35, spread: 7, vibratoRate: 5.1, vibratoCents: 8, slowRate: 0.083 },
  { name: 'alpha', label: 'Alpha', band: 10, formants: AH, tilt: 0.9, trim: 0.85, pan: 0.3, spread: 6, vibratoRate: 5.4, vibratoCents: 10, slowRate: 0.097 },
  { name: 'smr', label: 'SMR', band: 13.5, formants: EH, tilt: 1, trim: 0.75, pan: -0.15, spread: 5, vibratoRate: 5, vibratoCents: 9, slowRate: 0.113 },
  { name: 'beta', label: 'Beta', band: 22, formants: EE, tilt: 1.1, trim: 0.55, pan: 0.45, spread: 3.5, vibratoRate: 5.7, vibratoCents: 7, slowRate: 0.131 },
  { name: 'gamma', label: 'Gamma', band: 40, harmonics: [1, 0.08, 0.03], tilt: 0, trim: 0.42, pan: -0.5, spread: 2, vibratoRate: 4.4, vibratoCents: 4, slowRate: 0.149 },
];

/** Overall level, measured so the output sits near −20 dBFS RMS at default inputs. */
const OUTPUT_TRIM = 1.35;
/** RMS of each copy of a voice at full level, before the trims. */
const VOICE_RMS = 0.35;
/**
 * The choir keeps a steady overall loudness: when many bands are strong at once
 * it turns itself down, softly. KNEE is the choir "size" (sum of the voices'
 * levels, as power) where that starts; the balance between voices is untouched.
 */
const KNEE = 0.32;
const PAD_LEVEL = 0.06;
const SHIMMER_LEVEL = 0.06;
const PAD_NOTES = [128, 192, 320]; // C3 G3 E4
const SHIMMER_NOTES = [640, 864, 1280, 1408, 1920, 2560];

/** Harmonic amplitudes of a vowel sung at `f0`: a tilted source through formant peaks. */
export function vowelHarmonics(f0: number, formants: readonly Formant[], tilt: number): number[] {
  const count = Math.max(1, Math.min(48, Math.floor(5000 / f0)));
  const amps: number[] = [];
  for (let k = 1; k <= count; k++) {
    const f = k * f0;
    let resonance = 0.06;
    for (const fm of formants) {
      const x = (f - fm.f) / (fm.bw / 2);
      resonance += fm.gain / Math.sqrt(1 + x * x);
    }
    amps.push(resonance / Math.pow(k, tilt));
  }
  return amps;
}

const INPUTS: readonly InstrumentInput[] = [
  ...VOICES.map((v) => ({
    name: v.name,
    label: v.label,
    default: 0.4,
    description: `How loud the ${v.label} voice sings (${v.band * SHIFT} Hz, the ${v.label.toLowerCase()} band ×32).`,
  })),
  {
    name: 'air',
    label: 'Air',
    default: 0.5,
    description: 'Dark (0) to bright and airy (1). Also keeps a quiet pad under the choir.',
  },
];

const TRIGGERS: readonly InstrumentTrigger[] = [
  { name: 'shimmer', label: 'Shimmer', description: 'A bright ripple of high notes.' },
];

const defaultScene: Scene = {
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Band Choir',
  instrument: 'band-choir',
  mappings: [
    ...VOICES.map((v) => ({ from: v.name, to: v.name, smoothing: 0.5 })),
    { from: 'calm', to: 'air' },
  ],
  events: [{ from: 'state.change', to: 'shimmer' }],
};

const BAND_TAU = 0.15;
const AIR_TAU = 0.3;

async function create(ctx: BaseAudioContext): Promise<Instrument> {
  const now = ctx.currentTime;
  const bank = new InputBank('Band Choir', INPUTS, TRIGGERS);
  const oneShots = new OneShots();
  const sources: AudioScheduledSourceNode[] = [];
  let disposed = false;

  const mixBus = gainNode(ctx, OUTPUT_TRIM);
  const output = gainNode(ctx, 1);
  mixBus.connect(softLimiter(ctx)).connect(output);

  const start = <T extends AudioScheduledSourceNode>(node: T): T => {
    node.start(now);
    sources.push(node);
    return node;
  };
  const lfo = (rate: number): OscillatorNode => {
    const o = ctx.createOscillator();
    o.frequency.value = rate;
    return start(o);
  };
  /** Connect `source` into `param`, scaled by `depth`. */
  const modulate = (source: AudioNode, param: AudioParam, depth: number) => {
    const g = gainNode(ctx, depth);
    source.connect(g);
    g.connect(param);
  };

  // --- The choir --------------------------------------------------------------
  const airFilter = ctx.createBiquadFilter();
  airFilter.type = 'lowpass';
  airFilter.Q.value = -3; // flat (Butterworth)
  airFilter.connect(mixBus);

  const choirBus = gainNode(ctx, 1);
  choirBus.connect(airFilter);

  const levels: Record<string, GainNode> = {};
  const faders: Record<string, LostFader> = {};
  for (const v of VOICES) {
    const hz = v.band * SHIFT;
    const amps = v.harmonics ?? vowelHarmonics(hz, v.formants!, v.tilt);
    const level = gainNode(ctx, 0);
    const movement = gainNode(ctx, 1);
    const fader = new LostFader(ctx);
    level.connect(movement).connect(fader.node).connect(panner(ctx, v.pan)).connect(choirBus);

    const vibrato = lfo(v.vibratoRate);
    const slow = lfo(v.slowRate);
    for (const sign of [-1, 1]) {
      // Two copies with mirrored phases, so they never add up to a double peak.
      const coefficients = lowCrestCoefficients(amps, sign > 0);
      const o = ctx.createOscillator();
      o.setPeriodicWave(ctx.createPeriodicWave(coefficients.real, coefficients.imag));
      o.frequency.value = hz;
      o.detune.value = (sign * v.spread) / 2;
      modulate(vibrato, o.detune, v.vibratoCents);
      // The two copies drift apart and back: the chorus breathes.
      modulate(slow, o.detune, sign * 4);
      // Match every voice to the same loudness before the trims.
      const copy = gainNode(ctx, (0.5 * VOICE_RMS) / normalisedRms(coefficients));
      o.connect(copy).connect(level);
      start(o);
    }
    // A slow swell of ±18 % on top of the band's level.
    modulate(slow, movement.gain, 0.18);
    levels[v.name] = level;
    faders[v.name] = fader;
  }

  // --- Quiet pad and air ----------------------------------------------------
  const airLost = new LostFader(ctx);
  airLost.node.connect(mixBus);
  faders.air = airLost;

  const padFilter = ctx.createBiquadFilter();
  padFilter.type = 'lowpass';
  padFilter.Q.value = -3;
  const padLevel = gainNode(ctx, 0);
  padFilter.connect(padLevel).connect(airLost.node);
  PAD_NOTES.forEach((hz, i) => {
    const o = ctx.createOscillator();
    o.type = i < 2 ? 'triangle' : 'sine';
    o.frequency.value = hz;
    o.detune.value = (i - 1) * 3;
    const g = gainNode(ctx, i === 0 ? 0.5 : 0.35);
    o.connect(g).connect(padFilter);
    start(o);
  });

  const airNoiseFilter = ctx.createBiquadFilter();
  airNoiseFilter.type = 'bandpass';
  airNoiseFilter.frequency.value = 2800;
  airNoiseFilter.Q.value = 0.6;
  const airNoiseGain = gainNode(ctx, 0);
  const noise = loopNoise(ctx, noiseBuffer(ctx, 2.7, 29));
  sources.push(noise);
  noise.connect(airNoiseFilter).connect(airNoiseGain).connect(airLost.node);

  // --- Shimmer ----------------------------------------------------------------
  const shimmerBus = gainNode(ctx, 1);
  shimmerBus.connect(mixBus);
  const echo = ctx.createDelay(1);
  echo.delayTime.value = 0.27;
  const echoGain = gainNode(ctx, 0.35);
  shimmerBus.connect(echo).connect(echoGain).connect(mixBus);
  const shimmerSides = [panner(ctx, -0.5), panner(ctx, 0.5)];
  for (const side of shimmerSides) side.connect(shimmerBus);

  // --- Inputs -----------------------------------------------------------------
  let airIsLost = false;
  const air = (): number => (airIsLost ? bank.defaultOf('air') : bank.values.air!);

  const voiceGain = (name: string): number => {
    const v = VOICES.find((x) => x.name === name)!;
    return v.trim * Math.pow(bank.values[name]!, 1.5);
  };
  /** Soft overall level: 1 for a quiet choir, turning down as more voices sing loud. */
  const choirLevel = (): number => {
    let power = 0;
    for (const v of VOICES) power += voiceGain(v.name) ** 2;
    return 1 / Math.sqrt(1 + power / (KNEE * KNEE));
  };

  const applyAir = (t: number, tau: number, brightnessOnly = false) => {
    const a = air();
    glide(airFilter.frequency, expLerp(1500, 9000, a), t, tau);
    if (brightnessOnly) return;
    glide(padFilter.frequency, expLerp(500, 2400, a), t, tau);
    glide(padLevel.gain, PAD_LEVEL * (0.6 + 0.4 * a), t, tau);
    glide(airNoiseGain.gain, 0.004 + 0.03 * a * a, t, tau);
  };

  // Starting values, before anything plays.
  for (const v of VOICES) setAt(levels[v.name]!.gain, voiceGain(v.name), now);
  setAt(choirBus.gain, choirLevel(), now);
  {
    const a = air();
    setAt(airFilter.frequency, expLerp(1500, 9000, a), now);
    setAt(padFilter.frequency, expLerp(500, 2400, a), now);
    setAt(padLevel.gain, PAD_LEVEL * (0.6 + 0.4 * a), now);
    setAt(airNoiseGain.gain, 0.004 + 0.03 * a * a, now);
  }

  const shimmer = (t: number, strength: number) => {
    SHIMMER_NOTES.forEach((hz, i) => {
      const at = t + i * 0.075;
      const env = gainNode(ctx, 0);
      const end = pluck(env.gain, at, SHIMMER_LEVEL * strength, 0.012, 0.45);
      const o = ctx.createOscillator();
      o.frequency.value = hz;
      const octave = ctx.createOscillator();
      octave.frequency.value = hz * 2;
      const octaveGain = gainNode(ctx, 0.15);
      o.connect(env);
      octave.connect(octaveGain).connect(env);
      env.connect(shimmerSides[i % 2]!);
      o.start(at);
      octave.start(at);
      oneShots.add([o, octave], [env, octaveGain], end);
    });
  };

  const instrument: Instrument = {
    id: 'band-choir',
    label: 'Band Choir',
    inputs: INPUTS,
    triggers: TRIGGERS,
    output,

    set(input, value, time) {
      if (disposed || !bank.hasInput(input) || !Number.isFinite(value)) return;
      const v = clamp01(value);
      // Mappings call set() 30 times a second: skip changes nobody can hear.
      if (Math.abs(v - bank.values[input]!) < 0.0005) return;
      bank.values[input] = v;
      const t = audioTime(ctx, time);
      const fader = faders[input]!;
      const slow = t < fader.recoverUntil;
      if (input === 'air') {
        applyAir(t, slow ? Math.max(AIR_TAU, 0.4) : AIR_TAU);
        return;
      }
      const tau = slow ? 0.4 : BAND_TAU;
      glide(levels[input]!.gain, voiceGain(input), t, tau);
      glide(choirBus.gain, choirLevel(), t, tau);
    },

    trigger(name, time, strength = 1) {
      if (disposed || !bank.hasTrigger(name)) return;
      const t = audioTime(ctx, time);
      const s = Number.isFinite(strength) ? clamp01(strength) : 1;
      if (bank.accept(name, t, 0.6)) shimmer(t, s);
    },

    setLost(input, lost, time) {
      if (disposed || !bank.hasInput(input)) return;
      const t = audioTime(ctx, time);
      if (input === 'air' && airIsLost !== lost) {
        // The pad and air noise fade; the brightness drifts back to its default.
        airIsLost = lost;
        applyAir(t, LOST_TAU, true);
      }
      faders[input]!.set(lost, t);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      oneShots.stopAll();
      for (const s of sources) {
        try {
          s.stop();
        } catch {
          // already stopped
        }
        s.disconnect();
      }
      mixBus.disconnect();
      output.disconnect();
    },
  };
  return instrument;
}

export const bandChoir: InstrumentDefinition = {
  id: 'band-choir',
  label: 'Band Choir',
  description: 'Six voices, one per EEG band: the stronger a band, the louder its voice sings.',
  create,
  defaultScene,
};
