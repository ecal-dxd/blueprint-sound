// Sanity checks for the pure-JS OfflineAudioContext used by the T03 instrument tests:
// if these hold, levels and timings measured with it can be trusted.
import { describe, expect, it } from 'vitest';
import { FakeOfflineAudioContext, peakDb, rmsDb, toneLevel } from './instruments-t03-fake-audio.js';

const SR = 16000;

describe('fake OfflineAudioContext (T03 test tool)', () => {
  it('renders a sine at the right level and frequency', async () => {
    const ctx = new FakeOfflineAudioContext(1, SR, SR);
    const osc = ctx.createOscillator();
    osc.frequency.value = 1000;
    const g = ctx.createGain();
    g.gain.value = 0.5;
    osc.connect(g).connect(ctx.destination);
    osc.start(0);
    const data = (await ctx.startRendering()).getChannelData(0);
    expect(peakDb(data)).toBeCloseTo(-6.02, 1);
    expect(rmsDb(data, SR)).toBeCloseTo(-9.03, 1);
    expect(toneLevel(data, SR, 1000, 0, 1)).toBeCloseTo(-6.02, 0);
    expect(toneLevel(data, SR, 1250, 0, 1)).toBeLessThan(-60);
  });

  it('follows AudioParam automation like the spec', () => {
    const ctx = new FakeOfflineAudioContext(1, SR, SR);
    const p = ctx.createGain().gain;
    p.setValueAtTime(0, 0);
    p.linearRampToValueAtTime(1, 1);
    p.setTargetAtTime(0, 2, 0.5);
    p.setValueAtTime(0.2, 4);
    p.exponentialRampToValueAtTime(0.8, 5);
    expect(p.valueAt(0.5)).toBeCloseTo(0.5, 6);
    expect(p.valueAt(1.5)).toBeCloseTo(1, 6);
    expect(p.valueAt(2.5)).toBeCloseTo(Math.exp(-1), 6);
    expect(p.valueAt(4.5)).toBeCloseTo(0.4, 6);
    expect(p.valueAt(9)).toBeCloseTo(0.8, 6);
    p.cancelScheduledValues(4);
    expect(p.valueAt(9)).toBeCloseTo(0, 3);
  });

  it('adds connected modulators to a param, at audio rate', async () => {
    const ctx = new FakeOfflineAudioContext(1, SR, SR);
    const carrier = ctx.createOscillator();
    carrier.frequency.value = 0; // constant 0 into the gain...
    const dc = ctx.createBufferSource();
    const buf = ctx.createBuffer(1, SR, SR);
    buf.getChannelData(0).fill(1);
    dc.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = 0.25;
    const mod = ctx.createGain();
    mod.gain.value = 0.5;
    dc.connect(g).connect(ctx.destination);
    dc.connect(mod).connect(g.gain); // gain = 0.25 + 0.5
    dc.start(0);
    carrier.start(0);
    const data = (await ctx.startRendering()).getChannelData(0);
    expect(data[100]).toBeCloseTo(0.75, 6);
  });

  it('filters: a 500 Hz lowpass removes a 5 kHz tone', async () => {
    const ctx = new FakeOfflineAudioContext(1, SR, SR);
    const osc = ctx.createOscillator();
    osc.frequency.value = 5000;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500;
    osc.connect(f).connect(ctx.destination);
    osc.start(0);
    const data = (await ctx.startRendering()).getChannelData(0);
    expect(rmsDb(data, SR, 0.2, 1)).toBeLessThan(-35);
  });

  it('normalises a PeriodicWave to a peak of 1', async () => {
    const ctx = new FakeOfflineAudioContext(1, SR, SR);
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array([0, 0, 0]), new Float32Array([0, 3, 3])));
    osc.frequency.value = 200;
    osc.connect(ctx.destination);
    osc.start(0);
    const data = (await ctx.startRendering()).getChannelData(0);
    expect(peakDb(data)).toBeCloseTo(0, 1);
  });

  it('starts and stops sources on time and fires onended', async () => {
    const ctx = new FakeOfflineAudioContext(1, SR, SR);
    const osc = ctx.createOscillator();
    osc.connect(ctx.destination);
    osc.start(0.25);
    osc.stop(0.5);
    let ended = -1;
    osc.onended = () => (ended = ctx.currentTime);
    const data = (await ctx.startRendering()).getChannelData(0);
    expect(rmsDb(data, SR, 0, 0.249)).toBeLessThan(-100);
    expect(rmsDb(data, SR, 0.26, 0.49)).toBeGreaterThan(-4);
    expect(rmsDb(data, SR, 0.51, 1)).toBeLessThan(-100);
    expect(ended).toBeGreaterThanOrEqual(0.5);
    expect(ended).toBeLessThan(0.52);
  });

  it('pans with equal power and delays', async () => {
    const ctx = new FakeOfflineAudioContext(2, SR, SR);
    const osc = ctx.createOscillator();
    const pan = ctx.createStereoPanner();
    pan.pan.value = -1;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.5;
    osc.connect(pan).connect(delay).connect(ctx.destination);
    osc.start(0);
    const out = await ctx.startRendering();
    expect(rmsDb(out.getChannelData(0), SR, 0, 0.49)).toBeLessThan(-100);
    expect(rmsDb(out.getChannelData(0), SR, 0.55, 1)).toBeCloseTo(-3.01, 1);
    expect(rmsDb(out.getChannelData(1), SR, 0.55, 1)).toBeLessThan(-100);
  });
});
