import { describe, expect, it } from 'vitest';
import { moodPad, type MoodPadState } from '../src/instruments/mood-pad.js';
import { PAD_KEY, PAD_MODES, midiToHz, modeForMood, padChord, toneCount } from '../src/instruments/mood-pad-harmony.js';
import type { Instrument } from '../src/contracts.js';
import { FakeOscillatorNode, measure, offline } from './instruments-t04-fake-audio.js';
import { amplitudeAt } from './instruments-t04-fixtures.js';

type Pad = Instrument & { debug(): MoodPadState };
const sorted = (notes: number[]) => [...notes].sort((a, b) => a - b);

async function makePad(seconds: number, sampleRate = 8000) {
  const { fake, ctx } = offline(seconds, sampleRate);
  const pad = (await moodPad.create(ctx)) as Pad;
  pad.output.connect(ctx.destination);
  return { fake, ctx, pad };
}

/** Feed an input at 30 Hz between two times, like a scene runner does. */
function stream(pad: Instrument, input: string, value: (t: number) => number, from: number, to: number) {
  for (let t = from; t < to; t += 1 / 30) pad.set(input, value(t), t);
}

describe('Mood Pad harmony', () => {
  it('orders the modes from dark to bright', () => {
    expect(PAD_MODES.map((m) => m.name)).toEqual(['Phrygian', 'Aeolian', 'Dorian', 'Ionian', 'Lydian']);
    expect(modeForMood(0, -1, 0)).toBe(0);
    expect(modeForMood(0.5, -1, 0)).toBe(2);
    expect(modeForMood(1, -1, 0)).toBe(4);
  });

  it('holds a mode near a boundary (hysteresis)', () => {
    // Boundary between Aeolian (1) and Dorian (2) is at 0.375.
    expect(modeForMood(0.39, 1)).toBe(1);
    expect(modeForMood(0.42, 1)).toBe(2);
    expect(modeForMood(0.36, 2)).toBe(2);
    expect(modeForMood(0.33, 2)).toBe(1);
    expect(toneCount(0.26, 3)).toBe(3);
    expect(toneCount(0.3, 3)).toBe(4);
    expect(toneCount(0.24, 4)).toBe(4);
    expect(toneCount(0, -1, 0)).toBe(3);
    expect(toneCount(1, -1, 0)).toBe(6);
  });

  it('plays chords in the mode, minor when tense and major when open', () => {
    for (let m = 0; m < PAD_MODES.length; m++) {
      const mode = PAD_MODES[m]!;
      const inScale = new Set(mode.scale.map((s) => (PAD_KEY + s) % 12));
      for (let step = 0; step < 4; step++) {
        for (let n = 3; n <= 6; n++) {
          const chord = padChord(m, step, n);
          expect(chord.notes.length).toBe(n);
          expect(new Set(chord.notes).size).toBe(n);
          for (const note of chord.notes) expect(inScale.has(note % 12)).toBe(true);
        }
      }
    }
    const pcs = (m: number) => padChord(m, 0, 3).notes.map((n) => n % 12);
    expect(pcs(1)).toContain(5); // D minor: F
    expect(pcs(3)).toContain(6); // D major: F#
    // Tense voicings sit within about an octave; open ones spread wider.
    const span = (m: number) => Math.max(...padChord(m, 0, 5).notes) - Math.min(...padChord(m, 0, 5).notes);
    expect(span(0)).toBeLessThanOrEqual(12);
    expect(span(4)).toBeGreaterThanOrEqual(24);
  });
});

describe('Mood Pad', () => {
  it('describes its inputs, trigger and default scene (and the focus warning)', () => {
    expect(moodPad.id).toBe('mood-pad');
    expect(moodPad.description).toMatch(/focus measures activation/);
    expect(moodPad.defaultScene.mappings.map((m) => `${m.from}→${m.to}`)).toEqual(['calm→mood', 'focus→brightness', 'breath→swell']);
    expect(moodPad.defaultScene.events).toEqual([{ from: 'breath.out', to: 'chord' }]);
  });

  it('renders a pad: not silent, no NaN, peaks under −6 dBFS', async () => {
    const { fake, pad } = await makePad(3);
    expect(pad.inputs.map((i) => i.name)).toEqual(['mood', 'brightness', 'swell', 'density']);
    expect(pad.triggers.map((t) => t.name)).toEqual(['chord']);
    const out = await fake.startRendering();
    const all = measure(out);
    expect(all.nan).toBe(false);
    expect(all.peakDb).toBeLessThan(-6);
    expect(measure(out, 2, 3).rmsDb).toBeGreaterThan(-40);
    // Fades in: no click at the start.
    expect(measure(out, 0, 0.02).peak).toBeLessThan(0.02);
  });

  it('moves to the next chord on the chord trigger, at the given time', async () => {
    const { fake, pad } = await makePad(4);
    const before = pad.debug();
    expect(before.mode).toBe('Dorian');
    pad.trigger('chord', 2);
    const after = pad.debug();
    expect(after.step).toBe(1);
    expect(after.notes).not.toEqual(before.notes);
    expect(after.notes).toEqual(sorted(padChord(2, 1, 4).notes));

    // The new notes' oscillators start exactly at the trigger time; common notes keep sounding.
    const startTimes = [...fake.nodes]
      .filter((n): n is FakeOscillatorNode => n instanceof FakeOscillatorNode && n.type === 'sawtooth')
      .map((o) => o.startedAt);
    const added = after.notes.filter((n) => !before.notes.includes(n));
    expect(startTimes.filter((t) => t === 2).length).toBe(added.length * 2);

    // Render and hear it: a note of the first chord only fades out after the trigger.
    const gone = before.notes.filter((n) => !after.notes.includes(n));
    const probe = gone.find((n) => after.notes.every((m) => [1, 2, 3, 4, 5].every((k) => Math.abs(midiToHz(m) * k - midiToHz(n)) > 8)));
    expect(probe).toBeDefined();
    const out = await fake.startRendering();
    const left = out.getChannelData(0);
    const hz = midiToHz(probe!);
    const was = amplitudeAt(left, out.sampleRate, hz, 1.25, 2);
    const now = amplitudeAt(left, out.sampleRate, hz, 3.5, 4);
    expect(was).toBeGreaterThan(0.002);
    expect(now).toBeLessThan(was / 4);
  });

  it('changes mode with mood on the next chord trigger while triggers come in', async () => {
    const { pad } = await makePad(1);
    pad.trigger('chord', 1);
    stream(pad, 'mood', () => 1, 1.5, 4);
    expect(pad.debug().mode).toBe('Dorian');
    expect(pad.debug().pendingMode).toBe('Lydian');
    pad.trigger('chord', 5);
    expect(pad.debug().mode).toBe('Lydian');
    expect(pad.debug().notes).toEqual(sorted(padChord(4, 2, 4).notes));
  });

  it('changes mode by itself when no chord trigger comes, once mood settles', async () => {
    const { pad } = await makePad(1);
    stream(pad, 'mood', () => 0.02, 0.5, 1.2);
    expect(pad.debug().mode).toBe('Dorian');
    stream(pad, 'mood', () => 0.02, 1.2, 2);
    expect(pad.debug().mode).toBe('Phrygian');
    expect(pad.debug().notes).toEqual(sorted(padChord(0, 0, 4).notes));
  });

  it('adds and removes chord tones with density', async () => {
    const { pad } = await makePad(1);
    expect(pad.debug().notes.length).toBe(4);
    pad.set('density', 1, 0.5);
    expect(pad.debug().notes.length).toBe(6);
    pad.set('density', 0, 1);
    expect(pad.debug().notes.length).toBe(3);
  });

  it('fades out over about 2 s when swell (breath) is lost, never jumping to silence, and comes back', async () => {
    const { fake, pad } = await makePad(7);
    pad.setLost('swell', true, 2);
    pad.setLost('swell', false, 5);
    const out = await fake.startRendering();
    const before = measure(out, 1.5, 2).rms;
    expect(measure(out, 2, 2.1).rms).toBeGreaterThan(before * 0.5); // no jump
    expect(measure(out, 4.2, 4.6).rms).toBeLessThan(before * 0.1); // faded (−20 dB and more) by about 2 s
    expect(measure(out, 6.5, 7).rms).toBeGreaterThan(before * 0.5); // back
    expect(measure(out).nan).toBe(false);
  });

  it('keeps sounding when only brightness is lost', async () => {
    const { fake, pad } = await makePad(4);
    pad.setLost('brightness', true, 1);
    expect(pad.debug().lost).toEqual(['brightness']);
    const out = await fake.startRendering();
    expect(measure(out, 3.5, 4).rms).toBeGreaterThan(measure(out, 0.5, 1).rms * 0.3);
  });

  it('holds the harmony while mood is lost', async () => {
    const { pad } = await makePad(1);
    pad.setLost('mood', true, 0.5);
    stream(pad, 'mood', () => 0, 0.5, 3);
    expect(pad.debug().mode).toBe('Dorian');
    pad.setLost('mood', false, 3);
    stream(pad, 'mood', () => 0, 3, 4.5);
    expect(pad.debug().mode).toBe('Phrygian');
  });

  it('ignores unknown inputs and triggers, and disposes cleanly', async () => {
    const { pad } = await makePad(1);
    pad.set('nope', 1);
    pad.trigger('nope', 0);
    pad.setLost('nope', true);
    pad.dispose();
    pad.dispose();
    pad.trigger('chord', 0.5);
    expect(pad.debug().step).toBe(0);
  });
});
