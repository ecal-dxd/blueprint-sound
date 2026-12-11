// DEV STAND-INS for T03 and T04 (the four instruments). Rough sketches that
// only exist so the player can be built and tried before the real instruments
// land. Delete when T03 and T04 are on main.
import type {
  Instrument,
  InstrumentDefinition,
  InstrumentId,
  InstrumentInput,
  InstrumentOptions,
  InstrumentTrigger,
  LoadedPackRef,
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

function noiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const d = buf.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 16807) % 2147483647;
    d[i] = (seed / 2147483647) * 2 - 1;
  }
  return buf;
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

// --- Mood Pad ------------------------------------------------------------------

const moodPad: InstrumentDefinition = {
  id: 'mood-pad',
  label: 'Mood Pad',
  description: '(dev stand-in) A chord pad: calm turns it from minor to major. Focus measures activation.',
  defaultScene: scene(
    'mood-pad',
    'Mood Pad',
    [
      { from: 'calm', to: 'mood' },
      { from: 'focus', to: 'brightness' },
      { from: 'breath', to: 'swell' },
    ],
    [{ from: 'breath.out', to: 'chord' }],
  ),
  async create(ctx) {
    const inputs = [
      { name: 'mood', label: 'Mood', default: 0.5 },
      { name: 'brightness', label: 'Brightness', default: 0.4 },
      { name: 'swell', label: 'Swell', default: 0.5 },
      { name: 'density', label: 'Density', default: 0.5 },
    ];
    return build(ctx, 'mood-pad', 'Mood Pad', inputs, [{ name: 'chord', label: 'Next chord' }], (out) => {
      const swellLost = gain(ctx, 1, out);
      const amp = gain(ctx, 0.1, swellLost);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.connect(amp);
      const root = 146.83; // D3
      const roots = [0, 5, -2, 3];
      let step = 0;
      let third = 3;
      const tones = [0, 3, 7, 10].map(() => gain(ctx, 0.25, filter));
      const oscs = tones.map((g) => osc(ctx, 'sawtooth', root, g));
      const tune = (t: number) => {
        const r = roots[step % roots.length]!;
        [0, third, 7, 10].forEach((semi, i) => glide(oscs[i]!.frequency, root * 2 ** ((r + semi) / 12), t, 0.3));
      };
      tune(ctx.currentTime);
      return {
        set: {
          mood: (v, t) => {
            third = v > 0.5 ? 4 : 3;
            tune(t);
          },
          brightness: (v, t) => glide(filter.frequency, 300 + 3500 * v, t),
          swell: (v, t) => glide(amp.gain, 0.05 + 0.12 * v, t),
          density: (v, t) => glide(tones[3]!.gain, 0.25 * v, t),
        },
        lost: { swell: [swellLost.gain], mood: [], brightness: [] },
        trigger: {
          chord: (t) => {
            step++;
            tune(t);
          },
        },
        stop: () => oscs.forEach((o) => o.stop()),
      };
    });
  },
};

// --- Drone Pack ----------------------------------------------------------------

const LAYERS = ['sub', 'body', 'air', 'tension'];

async function loadLayers(ctx: BaseAudioContext, pack: LoadedPackRef): Promise<Map<string, AudioBuffer>> {
  const files = new Set<string>(pack.manifest.layers.map((l) => l.file));
  for (const list of Object.values(pack.manifest.oneshots ?? {})) list?.forEach((f) => files.add(f));
  const out = new Map<string, AudioBuffer>();
  await Promise.all(
    [...files].map(async (file) => {
      const res = await fetch(new URL(file, pack.baseUrl));
      if (!res.ok) throw new Error(`${file}: ${res.status}`);
      out.set(file, await ctx.decodeAudioData(await res.arrayBuffer()));
    }),
  );
  return out;
}

const dronePack: InstrumentDefinition = {
  id: 'drone-pack',
  label: 'Drone Pack',
  description: '(dev stand-in) Plays a pack of looping drones in one key; each layer follows a signal.',
  defaultScene: scene('drone-pack', 'Drone Pack', [], []),
  async create(ctx, options: InstrumentOptions = {}) {
    let buffers: Map<string, AudioBuffer> | null = null;
    if (options.pack) {
      try {
        buffers = await loadLayers(ctx, options.pack);
      } catch (err) {
        console.warn('[dev drone pack] could not load the pack, using synthesised layers instead', err);
      }
    }
    const manifest = buffers ? options.pack!.manifest : null;
    const layerIds = manifest ? manifest.layers.map((l) => l.id) : LAYERS;
    const inputs = layerIds.map((id) => ({ name: id, label: id, default: 0.4 }));
    const oneshotEvents = manifest ? Object.keys(manifest.oneshots ?? {}) : ['eda.burst'];
    const triggers = oneshotEvents.map((e) => ({ name: e, label: e }));
    return build(ctx, 'drone-pack', 'Drone Pack', inputs, triggers, (out) => {
      const set: Voice['set'] = {};
      const lost: Voice['lost'] = {};
      const sources: AudioScheduledSourceNode[] = [];
      const noise = noiseBuffer(ctx, 2);
      layerIds.forEach((id, i) => {
        const l = gain(ctx, 1, out);
        const g = gain(ctx, 0, l);
        set[id] = (v, t) => glide(g.gain, 0.35 * Math.sin((v * Math.PI) / 2), t, 0.15);
        lost[id] = [l.gain];
        const layer = manifest?.layers[i];
        if (layer && buffers) {
          const src = ctx.createBufferSource();
          src.buffer = buffers.get(layer.file)!;
          src.loop = true;
          if (layer.loopStart !== undefined) src.loopStart = layer.loopStart;
          if (layer.loopEnd !== undefined) src.loopEnd = layer.loopEnd;
          src.connect(g);
          src.start();
          sources.push(src);
          return;
        }
        // Synthesised stand-ins in D.
        if (id === 'sub') sources.push(osc(ctx, 'sine', 36.71, g), osc(ctx, 'sine', 73.42, g));
        if (id === 'body') sources.push(osc(ctx, 'triangle', 146.83, g), osc(ctx, 'triangle', 220, g));
        if (id === 'air') sources.push(osc(ctx, 'sine', 1174.66, g), osc(ctx, 'sine', 1760, g));
        if (id === 'tension') {
          const src = ctx.createBufferSource();
          src.buffer = noise;
          src.loop = true;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 311;
          bp.Q.value = 8;
          src.connect(bp).connect(g);
          src.start();
          sources.push(src);
        }
      });
      const trigger: Voice['trigger'] = {};
      for (const e of oneshotEvents) {
        trigger[e] = (t, s) => {
          const file = manifest?.oneshots?.[e as keyof typeof manifest.oneshots]?.[0];
          const src = ctx.createBufferSource();
          src.buffer = (file && buffers?.get(file)) || noise;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.25 * s, t + 0.4);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
          src.connect(g).connect(out);
          src.start(t);
          src.stop(t + 2);
        };
      }
      return { set, lost, trigger, stop: () => sources.forEach((s) => s.stop()) };
    });
  },
};

export const instruments: Partial<Record<InstrumentId, InstrumentDefinition>> = {
  'heart-breath': heartBreath,
  'band-choir': bandChoir,
  'mood-pad': moodPad,
  'drone-pack': dronePack,
};
