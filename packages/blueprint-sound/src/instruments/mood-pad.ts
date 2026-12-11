/**
 * Mood Pad (ticket T04): a warm chord pad.
 *
 * Inputs (0–1): mood (harmony from minor and tense to major and open),
 * brightness (filter opening and movement), swell (level, from breath),
 * density (3 to 6 chord tones). Trigger: chord (next chord of the progression).
 *
 * Graph: voices (2 detuned saws + a triangle each, panned) → pad bus →
 * two low-pass filters (an LFO moves their cutoff) → swell → signal-lost gain →
 * dry + reverb (a generated impulse response) → output.
 */
import type { Instrument, InstrumentDefinition } from '../contracts.js';
import { PAD_MODES, midiToHz, modeForMood, padChord, toneCount } from './mood-pad-harmony.js';

const INPUTS = [
  { name: 'mood', label: 'Mood', default: 0.5, description: 'Harmony: minor and tense at 0, major and open at 1.' },
  { name: 'brightness', label: 'Brightness', default: 0.35, description: 'Opens the filter and adds movement.' },
  { name: 'swell', label: 'Swell', default: 0.6, description: 'Level: the pad breathes with it.' },
  { name: 'density', label: 'Density', default: 0.4, description: 'How many notes in each chord, from 3 to 6.' },
] as const;

const TRIGGERS = [{ name: 'chord', label: 'Next chord', description: 'Move to the next chord of the current mode.' }] as const;

/** Output trim, set so the pad sits near −20 dBFS RMS at default inputs (checked in Chromium). */
const OUTPUT_GAIN = 0.5;
/** Total voice level before the filters; divided by √(number of tones). */
const VOICE_GAIN = 0.68;
/** Signal lost: fade over about 2 s (τ 0.5 s ≈ −35 dB after 2 s), come back with τ 0.4 s. */
const LOST_TAU = 0.5;
const RETURN_TAU = 0.4;
const ATTACK_TAU = 0.5;
const RELEASE_TAU = 0.8;
/** After a chord trigger, mood waits for the next trigger to change mode, for this long. */
const FOLLOW_TRIGGERS_FOR = 20;
/** Without recent triggers, a new mode applies once mood has stayed there this long. */
const MODE_SETTLE = 1;

interface Voice {
  note: number;
  oscillators: OscillatorNode[];
  gain: GainNode;
  pan: StereoPannerNode;
}

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/** A small seeded random generator, so the reverb is the same on every page load. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A warm stereo hall: decaying noise, darker as it fades, about 2.4 s. */
function makeReverb(ctx: BaseAudioContext): AudioBuffer {
  const seconds = 2.4;
  const length = Math.max(1, Math.round(seconds * ctx.sampleRate));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    const rnd = random(17 + c);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / ctx.sampleRate;
      const env = Math.exp(-3.1 * t) * Math.min(1, t / 0.01); // −60 dB around 2.2 s, soft onset
      const k = 0.55 + 0.4 * Math.min(1, t / seconds); // low-pass closes over time: darker tail
      lp = lp * k + (rnd() * 2 - 1) * (1 - k);
      data[i] = lp * env;
    }
  }
  return buffer;
}

export async function createMoodPad(ctx: BaseAudioContext): Promise<Instrument> {
  const values: Record<string, number> = Object.fromEntries(INPUTS.map((i) => [i.name, i.default]));
  const lost = new Set<string>();

  // --- Graph -----------------------------------------------------------------
  const bus = ctx.createGain();
  const filterA = ctx.createBiquadFilter();
  const filterB = ctx.createBiquadFilter();
  filterA.type = filterB.type = 'lowpass';
  filterA.Q.value = 0.7;
  filterB.Q.value = 0;
  const swell = ctx.createGain();
  const lostGain = ctx.createGain();
  const dry = ctx.createGain();
  const reverb = ctx.createConvolver();
  reverb.buffer = makeReverb(ctx);
  const wet = ctx.createGain();
  const output = ctx.createGain();
  output.gain.value = OUTPUT_GAIN;

  bus.connect(filterA).connect(filterB).connect(swell).connect(lostGain);
  lostGain.connect(dry).connect(output);
  lostGain.connect(reverb).connect(wet).connect(output);

  // Movement: a slow LFO on both filters' cutoff, in cents.
  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  const lfoDepth = ctx.createGain();
  lfo.connect(lfoDepth);
  lfoDepth.connect(filterA.detune);
  lfoDepth.connect(filterB.detune);

  const now = () => ctx.currentTime;
  const at = (time?: number) => Math.max(now(), time ?? now());

  // --- Continuous inputs ----------------------------------------------------
  function applyBrightness(t: number, tau: number) {
    const b = lost.has('brightness') ? 0.3 : values.brightness!;
    const s = lost.has('swell') ? 0.5 : values.swell!;
    const cutoff = 280 * Math.pow(2, 4.2 * b + 0.7 * s);
    filterA.frequency.setTargetAtTime(cutoff, t, tau);
    filterB.frequency.setTargetAtTime(cutoff * 1.25, t, tau);
    filterA.Q.setTargetAtTime(0.7 + 4 * b, t, tau);
    const movement = lost.has('brightness') ? 0 : 150 + 1000 * b;
    lfoDepth.gain.setTargetAtTime(movement, t, lost.has('brightness') ? LOST_TAU : tau);
    lfo.frequency.setTargetAtTime(0.06 + 0.3 * b, t, 1);
  }

  function applySwell(t: number, tau: number) {
    swell.gain.setTargetAtTime(0.3 + 0.7 * values.swell!, t, tau);
  }

  function applyMoodColour(t: number, tau: number) {
    const m = values.mood!;
    dry.gain.setTargetAtTime(0.85 - 0.2 * m, t, tau);
    wet.gain.setTargetAtTime(0.3 + 0.35 * m, t, tau);
  }

  function applyLost(t: number) {
    const silent = lost.has('mood') || lost.has('swell');
    lostGain.gain.setTargetAtTime(silent ? 0 : 1, t, silent ? LOST_TAU : RETURN_TAU);
  }

  // --- Harmony --------------------------------------------------------------
  let modeIndex = modeForMood(values.mood!, -1, 0);
  let count = toneCount(values.density!, -1, 0);
  let step = 0;
  let lastTrigger = -Infinity;
  let pending: { mode: number; since: number } | null = null;
  const sounding = new Map<number, Voice>();
  const releasing = new Set<Voice>();
  let disposed = false;

  function startVoice(note: number, t: number, level: number): Voice {
    const gain = ctx.createGain();
    gain.gain.value = 0; // also what a cancelled attack falls back to: never a jump to full level
    gain.gain.setTargetAtTime(level, t, ATTACK_TAU);
    const pan = ctx.createStereoPanner();
    // Low notes in the middle, higher notes spread left and right.
    const side = note % 2 === 0 ? -1 : 1;
    pan.pan.value = side * Math.min(0.6, Math.max(0, (note - 45) / 40));
    const freq = midiToHz(note);
    const spread = 5 + (1 - values.mood!) * 9; // more beating when tense
    const oscillators = [
      { type: 'sawtooth' as const, detune: -spread, level: 1 },
      { type: 'sawtooth' as const, detune: spread, level: 1 },
      { type: 'triangle' as const, detune: 0, level: 1.4 },
    ].map(({ type, detune, level: l }) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = l;
      osc.connect(g).connect(gain);
      osc.start(t);
      return osc;
    });
    gain.connect(pan).connect(bus);
    return { note, oscillators, gain, pan };
  }

  function releaseVoice(v: Voice, t: number, tau: number) {
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setTargetAtTime(0, t, tau);
    const end = t + tau * 9; // about −80 dB
    for (const o of v.oscillators) o.stop(end);
    releasing.add(v);
    v.oscillators[0]!.onended = () => {
      releasing.delete(v);
      v.gain.disconnect();
      v.pan.disconnect();
    };
  }

  /** Move to the chord for the current mode, step and density: keep common notes, fade the rest. */
  function retune(t: number, releaseTau = RELEASE_TAU) {
    if (disposed) return;
    const n = lost.has('density') ? 3 : count;
    const chord = padChord(modeIndex, step, n);
    const level = VOICE_GAIN / Math.sqrt(chord.notes.length) / 2;
    for (const [note, voice] of sounding) {
      if (!chord.notes.includes(note)) {
        releaseVoice(voice, t, releaseTau);
        sounding.delete(note);
      } else {
        voice.gain.gain.setTargetAtTime(level, t, ATTACK_TAU);
      }
    }
    for (const note of chord.notes) {
      if (!sounding.has(note)) sounding.set(note, startVoice(note, t, level));
    }
  }

  function setMood(t: number) {
    applyMoodColour(t, 1);
    if (lost.has('mood')) return; // harmony holds while mood is lost
    const candidate = modeForMood(values.mood!, modeIndex);
    if (candidate === modeIndex) {
      pending = null;
      return;
    }
    if (pending?.mode !== candidate) pending = { mode: candidate, since: t };
    // With a live chord trigger (breath out), change mode on the next chord.
    if (t - lastTrigger < FOLLOW_TRIGGERS_FOR) return;
    if (t - pending.since >= MODE_SETTLE) {
      modeIndex = candidate;
      pending = null;
      retune(t);
    }
  }

  // --- Start ----------------------------------------------------------------
  const t0 = now();
  applyBrightness(t0, 0.01);
  applySwell(t0, 0.01);
  applyMoodColour(t0, 0.01);
  lostGain.gain.value = 1;
  lfo.start(t0);
  retune(t0);

  const instrument: Instrument & { readonly debug: () => MoodPadState } = {
    id: 'mood-pad',
    label: 'Mood Pad',
    inputs: INPUTS,
    triggers: TRIGGERS,
    output,

    set(input, value, time) {
      if (disposed || !(input in values)) return;
      const t = at(time);
      values[input] = clamp01(value);
      if (input === 'swell') {
        applySwell(t, 0.06);
        applyBrightness(t, 0.15);
      } else if (input === 'brightness') {
        applyBrightness(t, 0.25);
      } else if (input === 'mood') {
        setMood(t);
      } else if (input === 'density') {
        const next = toneCount(values.density!, count);
        if (next !== count) {
          count = next;
          retune(t);
        }
      }
    },

    trigger(name, time) {
      if (disposed || name !== 'chord') return;
      const t = at(time);
      lastTrigger = t;
      if (pending && !lost.has('mood')) {
        modeIndex = pending.mode;
        pending = null;
      }
      step += 1;
      retune(t);
    },

    setLost(input, isLost, time) {
      if (disposed || !(input in values) || lost.has(input) === isLost) return;
      const t = at(time);
      if (isLost) lost.add(input);
      else lost.delete(input);
      if (input === 'mood' || input === 'swell') applyLost(t);
      if (input === 'brightness' || input === 'swell') applyBrightness(t, isLost ? LOST_TAU : RETURN_TAU);
      if (input === 'density') retune(t, isLost ? LOST_TAU : RELEASE_TAU);
      if (input === 'mood' && !isLost) setMood(t);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      const t = now();
      for (const v of [...sounding.values(), ...releasing]) {
        for (const o of v.oscillators) {
          try {
            o.stop(t);
          } catch {
            /* already stopped */
          }
        }
        v.gain.disconnect();
        v.pan.disconnect();
      }
      sounding.clear();
      releasing.clear();
      lfo.stop(t);
      for (const node of [bus, filterA, filterB, swell, lostGain, dry, reverb, wet, lfo, lfoDepth, output]) node.disconnect();
    },

    debug: () => ({
      mode: PAD_MODES[modeIndex]!.name,
      modeIndex,
      step,
      notes: [...sounding.keys()].sort((a, b) => a - b),
      releasing: releasing.size,
      pendingMode: pending ? PAD_MODES[pending.mode]!.name : null,
      lost: [...lost],
    }),
  };
  return instrument;
}

/** What the pad is playing, for tests and the manual page. */
export interface MoodPadState {
  mode: string;
  modeIndex: number;
  step: number;
  notes: number[];
  releasing: number;
  pendingMode: string | null;
  lost: string[];
}

export const moodPad: InstrumentDefinition = {
  id: 'mood-pad',
  label: 'Mood Pad',
  description:
    'A warm chord pad: calm turns the harmony from minor and tense to major and open, breath swells it, ' +
    'focus brightens it (focus measures activation, not good concentration), and each breath out moves to the next chord.',
  create: (ctx) => createMoodPad(ctx),
  defaultScene: {
    format: 'blueprint-sound/scene',
    version: 1,
    name: 'Mood Pad',
    instrument: 'mood-pad',
    // SimData's presets keep calm within about 0.1 (Stress) to 0.9 (Meditation) and focus within
    // 0.15 (Drowsiness) to 0.65 (Stress): these ranges let each preset reach its own mode and colour.
    mappings: [
      { from: 'calm', to: 'mood', inRange: [0.1, 0.9] },
      { from: 'focus', to: 'brightness', inRange: [0.15, 0.65] },
      { from: 'breath', to: 'swell' },
    ],
    events: [{ from: 'breath.out', to: 'chord' }],
  },
};
