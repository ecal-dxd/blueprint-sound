// DEV STAND-INS for T03 (Heart & Breath, Band Choir). Rough sketches that
// only exist so the player can be tried before the real instruments land.
// Delete this folder when T03 is on main.
import type {
  Instrument,
  InstrumentDefinition,
  InstrumentId,
  InstrumentInput,
  InstrumentTrigger,
  Scene,
} from 'blueprint-sound';

interface Voice {
  /** Called with the input value 0–1 and an audio time. */
  set: Record<string, (v: number, t: number) => void>;
  /** Gains that fade out when an input's signal is lost. */
  lost: Record<string, AudioParam[]>;
  trigger: Record<string, (t: number, s: number) => void>;
  stop(): void;
}

function build(
  ctx: BaseAudioContext,
  id: InstrumentId,
  label: string,
  inputs: InstrumentInput[],
  triggers: InstrumentTrigger[],
  make: (out: GainNode) => Voice,
): Instrument {
  const output = ctx.createGain();
  output.gain.value = 0.7;
  const voice = make(output);
  for (const i of inputs) voice.set[i.name]?.(i.default, ctx.currentTime);
  return {
    id,
    label,
    inputs,
    triggers,
    output,
    set(input, value, time = ctx.currentTime) {
      voice.set[input]?.(Math.min(1, Math.max(0, value)), Math.max(time, ctx.currentTime));
    },
    trigger(name, time, strength = 1) {
      voice.trigger[name]?.(Math.max(time, ctx.currentTime), strength);
    },
    setLost(input, lost, time = ctx.currentTime) {
      for (const p of voice.lost[input] ?? []) p.setTargetAtTime(lost ? 0 : 1, time, 0.6);
    },
    dispose() {
      voice.stop();
      output.disconnect();
    },
  };
}

const glide = (p: AudioParam, v: number, t: number, tau = 0.08) => p.setTargetAtTime(v, t, tau);

function osc(ctx: BaseAudioContext, type: OscillatorType, freq: number, to: AudioNode): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(to);
  o.start();
  return o;
}

function gain(ctx: BaseAudioContext, value: number, to: AudioNode): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  g.connect(to);
  return g;
}

function blip(ctx: BaseAudioContext, to: AudioNode, freq: number, t: number, level: number, dur: number, type: OscillatorType = 'sine') {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(to);
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.connect(g);
  o.start(t);
  o.stop(t + dur + 0.05);
}

const scene = (id: InstrumentId, name: string, mappings: Scene['mappings'], events: Scene['events']): Scene => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name,
  instrument: id,
  mappings,
  events,
});

// --- Heart & Breath ----------------------------------------------------------

const heartBreath: InstrumentDefinition = {
  id: 'heart-breath',
  label: 'Heart & Breath',
  description: '(dev stand-in) A soft beat on every heartbeat and a drone that swells as the lungs fill.',
  defaultScene: scene(
    'heart-breath',
    'Heart & Breath',
    [
      { from: 'breath', to: 'breath' },
      { from: 'calm', to: 'warmth' },
      { from: 'coherence', to: 'pulse' },
    ],
    [{ from: 'heartbeat', to: 'beat' }],
  ),
  async create(ctx) {
    const inputs = [
      { name: 'breath', label: 'Breath swell', default: 0.5 },
      { name: 'warmth', label: 'Warmth', default: 0.5 },
      { name: 'pulse', label: 'Pulse level', default: 0.6 },
    ];
    const triggers = [
      { name: 'beat', label: 'Beat' },
      { name: 'inhale', label: 'Inhale chime' },
      { name: 'exhale', label: 'Exhale chime' },
    ];
    return build(ctx, 'heart-breath', 'Heart & Breath', inputs, triggers, (out) => {
      const breathLost = gain(ctx, 1, out);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.connect(breathLost);
      const amp = gain(ctx, 0.1, filter);
      const o1 = osc(ctx, 'triangle', 180, amp);
      const o2 = osc(ctx, 'sine', 181, amp);
      const pulseLost = gain(ctx, 1, out);
      let pulse = 0.6;
      return {
        set: {
          breath: (v, t) => {
            glide(o1.frequency, 180 + 90 * v, t, 0.2);
            glide(o2.frequency, 181 + 90 * v, t, 0.2);
            glide(amp.gain, 0.04 + 0.18 * v, t);
          },
          warmth: (v, t) => glide(filter.frequency, 300 + 2500 * v, t),
          pulse: (v) => (pulse = v),
        },
        lost: { breath: [breathLost.gain], pulse: [pulseLost.gain] },
        trigger: {
          beat: (t, s) => {
            const level = 0.5 * pulse * (0.4 + 0.6 * s);
            blip(ctx, pulseLost, 62, t, level, 0.18);
            blip(ctx, pulseLost, 54, t + 0.13, level * 0.7, 0.2);
          },
          inhale: (t) => blip(ctx, out, 660, t, 0.05, 0.8),
          exhale: (t) => blip(ctx, out, 550, t, 0.05, 0.8),
        },
        stop: () => [o1, o2].forEach((o) => o.stop()),
      };
    });
  },
};

// --- Band Choir ----------------------------------------------------------------

const BANDS = [
  ['delta', 64, 'sine'],
  ['theta', 192, 'sine'],
  ['alpha', 320, 'triangle'],
  ['smr', 432, 'triangle'],
  ['beta', 704, 'sawtooth'],
  ['gamma', 1280, 'sine'],
] as const;

const bandChoir: InstrumentDefinition = {
  id: 'band-choir',
  label: 'Band Choir',
  description: '(dev stand-in) Six voices, one per EEG band; each band’s power sets its voice.',
  defaultScene: scene(
    'band-choir',
    'Band Choir',
    [...BANDS.map(([b]) => ({ from: b, to: b, smoothing: 0.5 })), { from: 'calm', to: 'air' }],
    [{ from: 'state.change', to: 'shimmer' }],
  ),
  async create(ctx) {
    const inputs = [
      ...BANDS.map(([b]) => ({ name: b, label: `${b} voice`, default: 0.3 })),
      { name: 'air', label: 'Air', default: 0.5 },
    ];
    return build(ctx, 'band-choir', 'Band Choir', inputs, [{ name: 'shimmer', label: 'Shimmer' }], (out) => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.connect(out);
      const set: Voice['set'] = { air: (v, t) => glide(filter.frequency, 800 + 6000 * v, t) };
      const lost: Voice['lost'] = {};
      const oscs: OscillatorNode[] = [];
      for (const [band, freq, type] of BANDS) {
        const l = gain(ctx, 1, filter);
        const g = gain(ctx, 0, l);
        oscs.push(osc(ctx, type, freq, g));
        set[band] = (v, t) => glide(g.gain, 0.09 * v, t);
        lost[band] = [l.gain];
      }
      return {
        set,
        lost,
        trigger: {
          shimmer: (t) => [1760, 2217, 2637].forEach((f, i) => blip(ctx, out, f, t + i * 0.08, 0.04, 1.2)),
        },
        stop: () => oscs.forEach((o) => o.stop()),
      };
    });
  },
};

export const standInInstruments: Partial<Record<InstrumentId, InstrumentDefinition>> = {
  'heart-breath': heartBreath,
  'band-choir': bandChoir,
};
