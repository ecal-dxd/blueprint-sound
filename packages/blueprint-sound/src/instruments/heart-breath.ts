/**
 * Heart & Breath (ticket T03): a soft lub-dub on every heartbeat, over a
 * breath drone that swells, brightens and glides up as the lungs fill.
 *
 * Pitches sit in C at "scientific pitch" (C4 = 256 Hz), like Band Choir: a
 * drone on G2 (96 Hz) and its fifth, and a breath voice that glides from G3
 * (192 Hz, lungs empty) to D4 (288 Hz, lungs full), the same 3:2 glide as
 * SimData's unused BioSonification.ts (180 → 270 Hz).
 *
 * Graph:
 *   drone (2 saw-like waves + fifth) ─┐
 *   breath voice ─────────────────────┴─ lowpass (warmth, breath) ─ swell (breath) ─ duck ─┐
 *   breath noise ─ bandpass (breath, warmth) ─ level (breath) ──────────────────────────────┴─ breath lost ─┐
 *   beats ─ lowpass (warmth) ─ pulse ─ pulse lost ───────────────────────────────────────────────────────────┼─ soft limiter ─ output
 *   chimes ─┬────────────────────────────────────────────────────────────────────────────────────────────────┤
 *           └─ echo ─────────────────────────────────────────────────────────────────────────────────────────┘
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
  harmonicWave,
  lerp,
  loopNoise,
  noiseBuffer,
  pluck,
  setAt,
  softLimiter,
} from './shared-t03-audio.js';

const ROOT = 96; // G2
const FIFTH = 144; // D3
const VOICE_EMPTY = 192; // G3, lungs empty
const VOICE_FULL = 288; // D4, lungs full
const CHIME_INHALE = 576; // D5
const CHIME_EXHALE = 384; // G4

/** Overall level, measured so the output sits near −20 dBFS RMS at default inputs. */
const OUTPUT_TRIM = 0.25;
const BEAT_LEVEL = 0.88;
/** Drone level while a heartbeat sounds. */
const DUCK = 0.6;
const CHIME_LEVEL = 0.3;

const INPUTS: readonly InstrumentInput[] = [
  {
    name: 'breath',
    label: 'Breath',
    default: 0.5,
    description: 'Lungs empty (0) to full (1). The drone swells, brightens and glides up as the lungs fill.',
  },
  {
    name: 'warmth',
    label: 'Warmth',
    default: 0.5,
    description: 'Bright and edgy (0) to dark and soft (1). Filters the drone and the heartbeat.',
  },
  {
    name: 'pulse',
    label: 'Pulse',
    default: 0.7,
    description: 'How loud the lub-dub is.',
  },
];

const TRIGGERS: readonly InstrumentTrigger[] = [
  { name: 'beat', label: 'Beat', description: 'One lub-dub. Strength sets how hard it hits.' },
  { name: 'inhale', label: 'Inhale chime', description: 'A soft high chime.' },
  { name: 'exhale', label: 'Exhale chime', description: 'A soft low chime.' },
];

/** How fast each input follows set(), in seconds (time constant). */
const TAU: Record<string, number> = { breath: 0.06, warmth: 0.2, pulse: 0.1 };

const defaultScene: Scene = {
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Heart & Breath',
  instrument: 'heart-breath',
  mappings: [
    { from: 'breath', to: 'breath' },
    { from: 'calm', to: 'warmth' },
    // Low coherence (stress) keeps the heartbeat audible at 40 %.
    { from: 'coherence', to: 'pulse', outRange: [0.4, 1] },
  ],
  events: [{ from: 'heartbeat', to: 'beat' }],
};

async function create(ctx: BaseAudioContext): Promise<Instrument> {
  const now = ctx.currentTime;
  const bank = new InputBank('Heart & Breath', INPUTS, TRIGGERS);
  const oneShots = new OneShots();
  const sources: AudioScheduledSourceNode[] = [];
  const noise = noiseBuffer(ctx, 2.3, 17);
  let disposed = false;
  let lastBeat = -Infinity;

  const mixBus = gainNode(ctx, OUTPUT_TRIM);
  const output = gainNode(ctx, 1);
  mixBus.connect(softLimiter(ctx)).connect(output);

  // --- Breath drone ---------------------------------------------------------
  const breathLost = new LostFader(ctx);
  breathLost.node.connect(mixBus);

  const droneFilter = ctx.createBiquadFilter();
  droneFilter.type = 'lowpass';
  const swell = gainNode(ctx, 0);
  // Each heartbeat ducks the drone a little, so the lub-dub stays clear.
  const duck = gainNode(ctx, 1);
  droneFilter.connect(swell).connect(duck).connect(breathLost.node);

  // A sawtooth-like spectrum with low-crest phases: rich, but without spiky peaks.
  const sawAmps = Array.from({ length: 24 }, (_, i) => 1 / (i + 1));
  const osc = (type: OscillatorType | null, freq: number, detune: number, level: number, to: AudioNode, wave?: PeriodicWave) => {
    const o = ctx.createOscillator();
    if (wave) o.setPeriodicWave(wave);
    else if (type) o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    const g = gainNode(ctx, level);
    o.connect(g).connect(to);
    o.start(now);
    sources.push(o);
    return o;
  };
  osc(null, ROOT, -6, 0.42, droneFilter, harmonicWave(ctx, sawAmps));
  osc(null, ROOT, 6, 0.42, droneFilter, harmonicWave(ctx, sawAmps, true));
  osc('triangle', FIFTH, 3, 0.3, droneFilter);

  const voiceGain = gainNode(ctx, 0);
  voiceGain.connect(droneFilter);
  const voices = [osc('triangle', VOICE_EMPTY, -4, 0.5, voiceGain), osc('triangle', VOICE_EMPTY, 4, 0.5, voiceGain)];

  const noiseFilter = ctx.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.Q.value = 0.9;
  const noiseGain = gainNode(ctx, 0);
  const noiseSrc = loopNoise(ctx, noise);
  noiseSrc.connect(noiseFilter).connect(noiseGain).connect(breathLost.node);
  sources.push(noiseSrc);

  // --- Heartbeat ------------------------------------------------------------
  const pulseLost = new LostFader(ctx);
  pulseLost.node.connect(mixBus);
  const beatBus = gainNode(ctx, BEAT_LEVEL);
  const beatFilter = ctx.createBiquadFilter();
  beatFilter.type = 'lowpass';
  beatFilter.Q.value = 0;
  const pulseGain = gainNode(ctx, 0);
  beatBus.connect(beatFilter).connect(pulseGain).connect(pulseLost.node);

  // --- Chimes ---------------------------------------------------------------
  const chimeBus = gainNode(ctx, 1);
  chimeBus.connect(mixBus);
  const echo = ctx.createDelay(1);
  echo.delayTime.value = 0.33;
  const echoGain = gainNode(ctx, 0.3);
  chimeBus.connect(echo).connect(echoGain).connect(mixBus);

  // --- Inputs ---------------------------------------------------------------
  const faders: Record<string, LostFader> = { breath: breathLost, pulse: pulseLost };
  let warmthLost = false;

  /** The value an input acts with: warmth returns to its default while lost. */
  const value = (name: string): number =>
    name === 'warmth' && warmthLost ? bank.defaultOf('warmth') : bank.values[name]!;

  // How the inputs shape the sound (all values 0–1).
  const droneCutoff = (b: number, w: number) => expLerp(1300, 240, w) * (1 + 2 * b);
  const droneQ = (w: number) => lerp(5, 0, w);
  const noiseCentre = (b: number, w: number) => expLerp(500, 2200, b) * expLerp(1.5, 0.6, w);
  const noiseLevel = (b: number) => 0.06 + 0.7 * b ** 1.5;
  const beatCutoff = (w: number) => expLerp(1800, 500, w);
  const voiceHz = (b: number) => expLerp(VOICE_EMPTY, VOICE_FULL, b);

  const apply = (name: string, t: number, tau: number, at = glide) => {
    const b = value('breath');
    const w = value('warmth');
    if (name === 'breath' || name === 'warmth') {
      at(droneFilter.frequency, droneCutoff(b, w), t, tau);
      at(noiseFilter.frequency, noiseCentre(b, w), t, tau);
    }
    if (name === 'breath') {
      at(swell.gain, 0.3 + 0.7 * b, t, tau);
      at(voiceGain.gain, 0.15 + 0.55 * b, t, tau);
      for (const v of voices) at(v.frequency, voiceHz(b), t, tau);
      at(noiseGain.gain, noiseLevel(b), t, tau);
    }
    if (name === 'warmth') {
      at(droneFilter.Q, droneQ(w), t, tau);
      at(beatFilter.frequency, beatCutoff(w), t, tau);
    }
    if (name === 'pulse') at(pulseGain.gain, value('pulse'), t, tau);
  };

  // Starting values, before anything plays.
  const start = (param: AudioParam, v: number, t: number) => setAt(param, v, t);
  for (const name of ['breath', 'warmth', 'pulse']) apply(name, now, 0, start);

  // --- Sounds on triggers ---------------------------------------------------
  /**
   * One heart sound: a falling sine thump with two higher partials, like a
   * soft drum skin, and a short muffled tick. The partials and the tick carry
   * the beat on phone and laptop speakers, which can't play 50 Hz.
   */
  const thump = (t: number, f0: number, f1: number, tau: number, level: number, strength: number) => {
    const oscs: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [];
    let end = t;
    const partials: [ratio: number, amp: number, decay: number][] = [
      [1, 1, 1],
      [3.2, 0.42 * (0.6 + 0.4 * strength), 0.7],
      [6.1, 0.3 * (0.4 + 0.6 * strength), 0.45],
    ];
    for (const [ratio, amp, decay] of partials) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(f0 * ratio, t);
      o.frequency.exponentialRampToValueAtTime(f1 * ratio, t + 0.09);
      const env = gainNode(ctx, 0);
      end = Math.max(end, pluck(env.gain, t, level * amp, 0.005, tau * decay));
      o.connect(env).connect(beatBus);
      o.start(t);
      oscs.push(o);
      nodes.push(env);
    }

    const tick = ctx.createBufferSource();
    tick.buffer = noise;
    const tickFilter = ctx.createBiquadFilter();
    tickFilter.type = 'bandpass';
    tickFilter.frequency.value = 700;
    tickFilter.Q.value = 1.2;
    const tickEnv = gainNode(ctx, 0);
    pluck(tickEnv.gain, t, level * 0.6 * strength, 0.002, 0.02);
    tick.connect(tickFilter).connect(tickEnv).connect(beatBus);
    tick.start(t, (t * 7.31) % 2);
    oneShots.add([...oscs, tick], [...nodes, tickEnv, tickFilter], end);
  };

  const beat = (t: number, strength: number) => {
    // "Dub" comes about a third of a beat after "lub", within 140–260 ms.
    const interval = t - lastBeat;
    const dub = interval > 0.3 && interval < 2 ? Math.min(0.26, Math.max(0.14, 0.3 * interval)) : 0.22;
    lastBeat = t;
    duck.gain.setTargetAtTime(DUCK, t, 0.012);
    duck.gain.setTargetAtTime(1, t + dub + 0.05, 0.15);
    const level = 0.55 + 0.45 * strength;
    thump(t, 68, 44, 0.075, level, strength);
    thump(t + dub, 84, 54, 0.055, level * 0.7, strength);
  };

  const chime = (t: number, freq: number, strength: number) => {
    const partials: [number, number, number][] = [
      [1, 1, 0.75],
      [2, 0.28, 0.4],
      [3.01, 0.1, 0.22],
    ];
    const oscs: OscillatorNode[] = [];
    const envs: AudioNode[] = [];
    let end = t;
    for (const [ratio, amp, tau] of partials) {
      const o = ctx.createOscillator();
      o.frequency.value = freq * ratio;
      const env = gainNode(ctx, 0);
      end = Math.max(end, pluck(env.gain, t, CHIME_LEVEL * strength * amp, 0.008, tau));
      o.connect(env).connect(chimeBus);
      o.start(t);
      oscs.push(o);
      envs.push(env);
    }
    oneShots.add(oscs, envs, end);
  };

  const instrument: Instrument = {
    id: 'heart-breath',
    label: 'Heart & Breath',
    inputs: INPUTS,
    triggers: TRIGGERS,
    output,

    set(input, v, time) {
      if (disposed || !bank.hasInput(input) || !Number.isFinite(v)) return;
      const next = clamp01(v);
      // Mappings call set() 30 times a second: skip changes nobody can hear.
      if (Math.abs(next - bank.values[input]!) < 0.0005) return;
      bank.values[input] = next;
      const t = audioTime(ctx, time);
      const fader = faders[input];
      const slow = fader !== undefined && t < fader.recoverUntil;
      apply(input, t, slow ? Math.max(TAU[input]!, 0.4) : TAU[input]!);
    },

    trigger(name, time, strength = 1) {
      if (disposed || !bank.hasTrigger(name)) return;
      const t = audioTime(ctx, time);
      const s = Number.isFinite(strength) ? clamp01(strength) : 1;
      if (name === 'beat') {
        // A heart beats at most 160 times a minute: drop bursts of late beats.
        if (bank.accept('beat', t, 0.25)) beat(t, s);
      } else if (bank.accept(name, t, 0.4)) {
        chime(t, name === 'inhale' ? CHIME_INHALE : CHIME_EXHALE, s);
      }
    },

    setLost(input, lost, time) {
      if (disposed || !bank.hasInput(input)) return;
      const t = audioTime(ctx, time);
      if (input === 'warmth') {
        // Warmth colours the sound: while it is lost, drift back to the default colour.
        if (warmthLost === lost) return;
        warmthLost = lost;
        apply('warmth', t, LOST_TAU);
        return;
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

export const heartBreath: InstrumentDefinition = {
  id: 'heart-breath',
  label: 'Heart & Breath',
  description: 'A soft lub-dub on every heartbeat, over a drone that swells and brightens as the lungs fill.',
  create,
  defaultScene,
};
