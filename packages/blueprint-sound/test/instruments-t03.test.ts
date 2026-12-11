// Ticket T03: Heart & Breath and Band Choir, rendered offline in Node with a
// small pure-JS OfflineAudioContext (see instruments-t03-fake-audio.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DERIVED, EVENTS, SIGNALS, instruments } from 'blueprint-sound';
import type { Instrument, InstrumentDefinition } from 'blueprint-sound';
import { audioTime, lowCrestCoefficients, normalisedRms } from '../src/instruments/shared-t03-audio.js';
import { vowelHarmonics } from '../src/instruments/band-choir.js';
import {
  FakeOfflineAudioContext,
  countNotFinite,
  highpass,
  peakDb,
  rmsDb,
  toneLevel,
} from './instruments-t03-fake-audio.js';

const SR = 16000;
const heartBreath = instruments['heart-breath'];
const bandChoir = instruments['band-choir'];
const BANDS = ['delta', 'theta', 'alpha', 'smr', 'beta', 'gamma'] as const;

// Offline renders take a second or two each in plain JS.
vi.setConfig({ testTimeout: 60_000 });

afterEach(() => {
  vi.restoreAllMocks();
});

interface Rendered {
  ctx: FakeOfflineAudioContext;
  instrument: Instrument;
  data: Float32Array;
}

async function render(
  def: InstrumentDefinition,
  seconds: number,
  setup: (instrument: Instrument, ctx: FakeOfflineAudioContext) => void = () => {},
  channels = 1,
): Promise<Rendered> {
  const ctx = new FakeOfflineAudioContext(channels, Math.round(seconds * SR), SR);
  const instrument = await def.create(ctx as unknown as BaseAudioContext);
  instrument.output.connect(ctx.destination as unknown as AudioNode);
  setup(instrument, ctx);
  const buffer = await ctx.startRendering();
  return { ctx, instrument, data: buffer.getChannelData(0) };
}

/** The first time (s) where two renders differ: when a trigger's sound starts. */
function firstDifference(a: Float32Array, b: Float32Array): number {
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > 1e-6) return i / SR;
  return Infinity;
}

const difference = (a: Float32Array, b: Float32Array) => a.map((v, i) => v - b[i]!);

/** Frequencies of every oscillator, as they are at the end of the render. */
const oscillatorFrequencies = (ctx: FakeOfflineAudioContext) =>
  ctx.created
    .filter((n) => n.constructor.name === 'FakeOscillator')
    .map((n) => (n as unknown as { frequency: { value: number; automation: { value: number }[] } }).frequency);

// ---------------------------------------------------------------------------
// Both instruments
// ---------------------------------------------------------------------------

describe.each([
  ['heart-breath', heartBreath],
  ['band-choir', bandChoir],
] as const)('%s', (id, def) => {
  it('is a complete InstrumentDefinition whose default scene uses real names', () => {
    expect(def.id).toBe(id);
    expect(def.label.length).toBeGreaterThan(0);
    expect(def.description.length).toBeGreaterThan(20);
    const scene = def.defaultScene;
    expect(scene).toMatchObject({ format: 'blueprint-sound/scene', version: 1, instrument: id });
    expect(scene.mappings.length).toBeGreaterThan(0);
    expect(scene.events.length).toBeGreaterThan(0);
    const readable = [...SIGNALS, ...DERIVED] as string[];
    for (const m of scene.mappings) expect(readable).toContain(m.from);
    for (const e of scene.events) expect(EVENTS as readonly string[]).toContain(e.from);
  });

  it('creates an instrument whose inputs and triggers match its scene', async () => {
    const { instrument } = await render(def, 0.1);
    expect(instrument.id).toBe(id);
    expect(instrument.label).toBe(def.label);
    const inputs = instrument.inputs.map((i) => i.name);
    const triggers = instrument.triggers.map((t) => t.name);
    expect(new Set(inputs).size).toBe(inputs.length);
    for (const i of instrument.inputs) {
      expect(i.default).toBeGreaterThanOrEqual(0);
      expect(i.default).toBeLessThanOrEqual(1);
      expect(i.description?.length).toBeGreaterThan(5);
    }
    for (const m of def.defaultScene.mappings) expect(inputs).toContain(m.to);
    for (const e of def.defaultScene.events) expect(triggers).toContain(e.to);
  });

  it('sounds at default settings: not silent, no NaN, near −22 dBFS RMS, peaks under −6 dBFS', async () => {
    const trigger = def.defaultScene.events[0]!.to;
    const { data } = await render(def, 4, (inst) => {
      for (let t = 0.5; t < 4; t += 0.86) inst.trigger(trigger, t, 0.6);
    });
    expect(countNotFinite(data)).toBe(0);
    const rms = rmsDb(data, SR, 1, 4);
    expect(rms).toBeGreaterThan(-27);
    expect(rms).toBeLessThan(-18);
    expect(peakDb(data)).toBeLessThan(-6);
  });

  it('stays under −6 dBFS with every input at 1 and triggers at full strength', async () => {
    const { data } = await render(def, 6, (inst) => {
      for (const input of inst.inputs) inst.set(input.name, 1, 0);
      if (id === 'heart-breath') inst.set('warmth', 0, 0); // the brightest setting
      for (const trig of inst.triggers) for (let t = 0.3; t < 6; t += 0.9) inst.trigger(trig.name, t, 1);
      if (id === 'heart-breath') for (let t = 0.1; t < 6; t += 0.38) inst.trigger('beat', t, 1); // 160 BPM
    });
    expect(countNotFinite(data)).toBe(0);
    expect(peakDb(data)).toBeLessThan(-6);
  });

  it('plays each trigger at exactly the time it is given', async () => {
    const instrument = await def.create(new FakeOfflineAudioContext(1, SR, SR) as unknown as BaseAudioContext);
    for (const { name } of instrument.triggers) {
      const at = 1.2345;
      const quiet = await render(def, 2);
      const fired = await render(def, 2, (inst) => inst.trigger(name, at, 1));
      const onset = firstDifference(quiet.data, fired.data);
      expect(onset, name).toBeGreaterThanOrEqual(at - 1 / SR);
      expect(onset, name).toBeLessThan(at + 0.003);
      expect(rmsDb(difference(fired.data, quiet.data), SR, at, at + 0.3), name).toBeGreaterThan(-45);
    }
  });

  it('ignores bad values and unknown names without breaking the sound', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { data } = await render(def, 2, (inst) => {
      const name = inst.inputs[0]!.name;
      for (const v of [Number.NaN, Infinity, -Infinity, -3, 7]) inst.set(name, v, 0.5);
      inst.set('no-such-input', 0.5);
      inst.set('no-such-input', 0.5);
      inst.trigger('no-such-trigger', 0.5);
      inst.setLost('no-such-input', true);
      inst.trigger(inst.triggers[0]!.name, Number.NaN, Number.NaN);
      inst.trigger(inst.triggers[0]!.name, 1, 99);
    });
    expect(countNotFinite(data)).toBe(0);
    expect(rmsDb(data, SR, 0.5, 2)).toBeGreaterThan(-40);
    expect(peakDb(data)).toBeLessThan(-3);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('no-such-input'))).toHaveLength(1);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('no-such-trigger'))).toHaveLength(1);
  });

  it('fades out every input over about 2 s when its signal is lost, and back in, never to a zero pitch', async () => {
    const before = await render(def, 7, (inst) => {
      for (const input of inst.inputs) inst.setLost(input.name, true, 1);
      for (const input of inst.inputs) inst.setLost(input.name, false, 4);
    });
    const { data, ctx } = before;
    const live = rmsDb(data, SR, 0.5, 1);
    // No jump: 100 ms after the loss the level has dropped only a little.
    expect(rmsDb(data, SR, 1, 1.1)).toBeGreaterThan(live - 3);
    // About 2 s later it is close to silence.
    expect(rmsDb(data, SR, 3, 3.5)).toBeLessThan(live - 25);
    // It comes back, smoothly.
    expect(rmsDb(data, SR, 4, 4.1)).toBeLessThan(live - 15);
    expect(rmsDb(data, SR, 6.5, 7)).toBeGreaterThan(live - 3);
    expect(countNotFinite(data)).toBe(0);
    for (const f of oscillatorFrequencies(ctx)) {
      expect(f.value).toBeGreaterThan(0);
      for (const e of f.automation) expect(e.value).toBeGreaterThan(20);
    }
  });

  it('dispose() stops the sound and makes later calls harmless', async () => {
    const { data } = await render(def, 1, (inst) => {
      inst.dispose();
      inst.dispose();
      inst.set(inst.inputs[0]!.name, 1);
      inst.trigger(inst.triggers[0]!.name, 0.5);
      inst.setLost(inst.inputs[0]!.name, true);
    });
    expect(peakDb(data)).toBeLessThan(-100);
  });

  it('is light enough for a phone: a bounded number of nodes, and one-shots clean up', async () => {
    const trigger = def.defaultScene.events[0]!.to;
    const { ctx } = await render(def, 7, (inst) => {
      for (let t = 0.2; t < 2.5; t += 0.8) inst.trigger(trigger, t, 1);
    });
    const live = ctx.scheduled.size;
    const persistent = id === 'heart-breath' ? 8 : 40;
    expect(live).toBeLessThanOrEqual(persistent);
  });
});

// ---------------------------------------------------------------------------
// Heart & Breath
// ---------------------------------------------------------------------------

describe('Heart & Breath', () => {
  it('has the default scene of the brief', () => {
    expect(heartBreath.defaultScene.mappings.map((m) => [m.from, m.to])).toEqual([
      ['breath', 'breath'],
      ['calm', 'warmth'],
      ['coherence', 'pulse'],
    ]);
    expect(heartBreath.defaultScene.events).toEqual([{ from: 'heartbeat', to: 'beat' }]);
  });

  it('swells and brightens as the lungs fill', async () => {
    const empty = await render(heartBreath, 2, (i) => i.set('breath', 0, 0));
    const full = await render(heartBreath, 2, (i) => i.set('breath', 1, 0));
    expect(rmsDb(full.data, SR, 1, 2)).toBeGreaterThan(rmsDb(empty.data, SR, 1, 2) + 6);
    const brightness = (d: Float32Array) => rmsDb(highpass(d, SR, 1000), SR, 1, 2) - rmsDb(d, SR, 1, 2);
    expect(brightness(full.data)).toBeGreaterThan(brightness(empty.data) + 6);
  });

  it('glides the breath voice from 192 Hz (empty) to 288 Hz (full)', async () => {
    const voices = (ctx: FakeOfflineAudioContext) =>
      oscillatorFrequencies(ctx).filter((f) => f.automation.length > 0 && f.value > 150 && f.value < 300);
    const empty = await render(heartBreath, 0.5, (i) => i.set('breath', 0, 0));
    const full = await render(heartBreath, 0.5, (i) => i.set('breath', 1, 0));
    expect(voices(empty.ctx).map((f) => Math.round(f.value))).toEqual([192, 192]);
    expect(voices(full.ctx).map((f) => Math.round(f.value))).toEqual([288, 288]);
  });

  it('warmth darkens the sound', async () => {
    const cold = await render(heartBreath, 2, (i) => i.set('warmth', 0, 0));
    const warm = await render(heartBreath, 2, (i) => i.set('warmth', 1, 0));
    const brightness = (d: Float32Array) => rmsDb(highpass(d, SR, 800), SR, 1, 2) - rmsDb(d, SR, 1, 2);
    expect(brightness(cold.data)).toBeGreaterThan(brightness(warm.data) + 4);
  });

  it('beats as a lub-dub: two thumps, the dub about a third of a beat later', async () => {
    const at = [1, 1 + 60 / 70];
    const quiet = await render(heartBreath, 3, (i) => i.setLost('breath', true, 0));
    const beats = await render(heartBreath, 3, (i) => {
      i.setLost('breath', true, 0);
      for (const t of at) i.trigger('beat', t, 1);
    });
    const beat = difference(beats.data, quiet.data);
    const dub = at[1]! + 0.257; // 0.3 × 0.857 s, within 140–260 ms
    expect(rmsDb(beat, SR, dub - 0.03, dub)).toBeLessThan(rmsDb(beat, SR, dub, dub + 0.03) - 10);
    expect(rmsDb(beat, SR, at[1]! - 0.03, at[1]!)).toBeLessThan(rmsDb(beat, SR, at[1]!, at[1]! + 0.03) - 10);
  });

  it('carries the heartbeat on a phone speaker (energy above 300 Hz)', async () => {
    const quiet = await render(heartBreath, 2, (i) => i.setLost('breath', true, 0));
    const beat = await render(heartBreath, 2, (i) => {
      i.setLost('breath', true, 0);
      i.trigger('beat', 1, 0.5);
    });
    const d = difference(beat.data, quiet.data);
    expect(rmsDb(highpass(d, SR, 300), SR, 1, 1.4)).toBeGreaterThan(rmsDb(d, SR, 1, 1.4) - 15);
    const drone = await render(heartBreath, 2);
    expect(rmsDb(highpass(drone.data, SR, 300), SR, 1, 2)).toBeGreaterThan(rmsDb(drone.data, SR, 1, 2) - 12);
  });

  it('pulse and strength set how loud the beat is', async () => {
    const level = async (pulse: number, strength: number) => {
      const quiet = await render(heartBreath, 1.6, (i) => i.set('pulse', pulse, 0));
      const hit = await render(heartBreath, 1.6, (i) => {
        i.set('pulse', pulse, 0);
        i.trigger('beat', 1, strength);
      });
      return rmsDb(difference(hit.data, quiet.data), SR, 1, 1.5);
    };
    expect(await level(1, 1)).toBeGreaterThan((await level(0.3, 1)) + 6);
    expect(await level(1, 1)).toBeGreaterThan((await level(1, 0.1)) + 2);
  });

  it('drops bursts of late beats (a heart beats at most 160 times a minute)', async () => {
    const one = await render(heartBreath, 1, (i) => i.trigger('beat', 0.5, 1));
    const burst = await render(heartBreath, 1, (i) => {
      for (const t of [0.5, 0.55, 0.6, 0.62]) i.trigger('beat', t, 1);
    });
    expect(burst.ctx.created.length).toBe(one.ctx.created.length);
  });

  it('pulse lost fades the heartbeat; warmth lost keeps the drone and returns to the default colour', async () => {
    const lostPulse = await render(heartBreath, 4, (i) => {
      i.setLost('breath', true, 0);
      i.setLost('pulse', true, 1);
      i.trigger('beat', 0.5, 1);
      i.trigger('beat', 3.5, 1);
    });
    const first = rmsDb(lostPulse.data, SR, 0.5, 0.8);
    expect(rmsDb(lostPulse.data, SR, 3.5, 3.8)).toBeLessThan(first - 25);

    const coldThenLost = await render(heartBreath, 4, (i) => {
      i.set('warmth', 0, 0);
      i.setLost('warmth', true, 1);
    });
    const neutral = await render(heartBreath, 4, (i) => i.set('warmth', 0.5, 0));
    const brightness = (d: Float32Array, a: number, b: number) =>
      rmsDb(highpass(d, SR, 800), SR, a, b) - rmsDb(d, SR, a, b);
    expect(rmsDb(coldThenLost.data, SR, 3.5, 4)).toBeGreaterThan(rmsDb(coldThenLost.data, SR, 0.5, 1) - 4);
    expect(brightness(coldThenLost.data, 3.5, 4)).toBeCloseTo(brightness(neutral.data, 3.5, 4), 0);
  });
});

// ---------------------------------------------------------------------------
// Band Choir
// ---------------------------------------------------------------------------

describe('Band Choir', () => {
  it('has the default scene of the brief', () => {
    expect(bandChoir.defaultScene.mappings).toEqual([
      ...BANDS.map((b) => ({ from: b, to: b, smoothing: 0.5 })),
      { from: 'calm', to: 'air' },
    ]);
    expect(bandChoir.defaultScene.events).toEqual([{ from: 'state.change', to: 'shimmer' }]);
  });

  it('sings each band five octaves up: 64, 192, 320, 432, 704 and 1280 Hz, two voices each', async () => {
    const { ctx } = await render(bandChoir, 0.1);
    const freqs = ctx.created
      .filter((n) => (n as unknown as OscillatorNode).type === 'custom')
      .map((n) => (n as unknown as OscillatorNode).frequency.value);
    for (const hz of [64, 192, 320, 432, 704, 1280]) expect(freqs.filter((f) => f === hz), `${hz} Hz`).toHaveLength(2);
  });

  it("each band's power sets its own voice's level", async () => {
    for (const band of ['delta', 'alpha', 'gamma'] as const) {
      const level = async (v: number) => {
        const { data } = await render(bandChoir, 3, (i) => {
          for (const b of BANDS) i.set(b, b === band ? v : 0, 0);
          i.setLost('air', true, 0);
        });
        return rmsDb(data, SR, 2.5, 3);
      };
      expect(await level(0.9), band).toBeGreaterThan((await level(0.3)) + 6);
    }
    const { data } = await render(bandChoir, 3, (i) => {
      for (const b of BANDS) i.set(b, 0, 0);
      i.setLost('air', true, 0);
    });
    expect(rmsDb(data, SR, 2.5, 3)).toBeLessThan(-60);
  });

  it('a louder band stands out from the others', async () => {
    const level = async (alpha: number) => {
      const { data } = await render(bandChoir, 2.5, (i) => {
        for (const b of BANDS) i.set(b, 0.3, 0);
        i.set('alpha', alpha, 0);
        i.setLost('air', true, 0);
      });
      // Alpha sings at 320 Hz, theta at 192 Hz: compare them.
      return toneLevel(data, SR, 320, 0.5, 2.5) - toneLevel(data, SR, 192, 0.5, 2.5);
    };
    expect(await level(0.9)).toBeGreaterThan((await level(0.3)) + 8);
  });

  it('keeps a similar loudness across body states, so the balance carries the meaning', async () => {
    const states: Record<string, Record<string, number>> = {
      meditation: { delta: 0.4, theta: 0.6, alpha: 0.85, smr: 0.7, beta: 0.15, gamma: 0.08, air: 0.85 },
      stress: { delta: 0.15, theta: 0.2, alpha: 0.15, smr: 0.25, beta: 0.85, gamma: 0.65, air: 0.17 },
      drowsiness: { delta: 0.65, theta: 0.8, alpha: 0.3, smr: 0.2, beta: 0.1, gamma: 0.05, air: 0.5 },
    };
    const levels: number[] = [];
    for (const values of Object.values(states)) {
      const { data } = await render(bandChoir, 2, (i) => {
        for (const [k, v] of Object.entries(values)) i.set(k, v, 0);
      });
      levels.push(rmsDb(data, SR, 0.5, 2));
    }
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(4);
  });

  it('keeps a quiet pad when the EEG is lost but air is live, then fades it with air', async () => {
    const { data } = await render(bandChoir, 7, (i) => {
      for (const b of BANDS) i.setLost(b, true, 1);
      i.setLost('air', true, 4);
    });
    const choir = rmsDb(data, SR, 0.5, 1);
    const pad = rmsDb(data, SR, 3.5, 4);
    expect(pad).toBeLessThan(choir - 6);
    expect(pad).toBeGreaterThan(-45);
    expect(rmsDb(data, SR, 6.5, 7)).toBeLessThan(pad - 25);
  });

  it('carries the low voices on a phone speaker (energy above 300 Hz)', async () => {
    const { data } = await render(bandChoir, 2, (i) => {
      for (const b of BANDS) i.set(b, b === 'delta' ? 1 : 0, 0);
      i.setLost('air', true, 0);
    });
    expect(rmsDb(highpass(data, SR, 300), SR, 1, 2)).toBeGreaterThan(rmsDb(data, SR, 1, 2) - 10);
  });

  it('spreads the voices across the stereo field', async () => {
    const { ctx } = await render(bandChoir, 0.1, () => {}, 2);
    const pans = ctx.created
      .filter((n) => n.constructor.name === 'FakeStereoPanner')
      .map((n) => (n as unknown as { pan: { value: number } }).pan.value);
    expect(new Set(pans).size).toBeGreaterThanOrEqual(6);
  });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

describe('T03 helpers', () => {
  it('audioTime: late events play now, a wrong clock plays now with one warning, offline trusts the time', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const live = { currentTime: 10 } as BaseAudioContext;
    expect(audioTime(live, undefined)).toBe(10);
    expect(audioTime(live, Number.NaN)).toBe(10);
    expect(audioTime(live, 9.9)).toBe(10);
    expect(audioTime(live, 10.04)).toBe(10.04);
    expect(audioTime(live, 5000)).toBe(10);
    expect(audioTime(live, 0.5)).toBe(10);
    expect(warn).toHaveBeenCalledTimes(1);
    const offline = new FakeOfflineAudioContext(1, 10, SR) as unknown as BaseAudioContext;
    expect(audioTime(offline, 30)).toBe(30);
  });

  it('low-crest waves keep the harmonic amplitudes and sound louder for the same peak', () => {
    // The delta voice: "oo" sung at 64 Hz, a formant on the 5th harmonic.
    const amps = vowelHarmonics(64, [{ f: 320, bw: 90, gain: 1 }, { f: 800, bw: 110, gain: 0.3 }], 0.75);
    const { real, imag } = lowCrestCoefficients(amps);
    for (let k = 1; k <= amps.length; k++) expect(Math.hypot(real[k]!, imag[k]!)).toBeCloseTo(amps[k - 1]!, 6);
    const sinePhase = { real: new Float32Array(amps.length + 1), imag: Float32Array.from([0, ...amps]) };
    expect(normalisedRms({ real, imag })).toBeGreaterThan(normalisedRms(sinePhase) * 1.3);
  });
});
