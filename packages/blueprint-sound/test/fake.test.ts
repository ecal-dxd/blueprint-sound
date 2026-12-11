import { describe, expect, it } from 'vitest';
import { SimDataSimulator, FakeSimDataSocket, SIGNALS, normalise, stateIdOf } from 'blueprint-sound';
import type { SimDataFrame } from 'blueprint-sound';

const run = (sim: SimDataSimulator, seconds: number) => {
  const frames: SimDataFrame[] = [];
  for (let i = 0; i < seconds * 30; i++) frames.push(sim.tick(1 / 30, i * 33));
  return frames;
};

describe('fake SimData', () => {
  it('produces frames in SimData ranges', () => {
    const frames = run(new SimDataSimulator({ preset: 'stress', seed: 3 }), 20);
    for (const f of frames) {
      const { eeg, hrv, respiration, eda } = f.biometrics;
      expect(respiration.value).toBeGreaterThanOrEqual(0);
      expect(respiration.value).toBeLessThanOrEqual(1);
      expect(hrv.bpm).toBeGreaterThan(40);
      expect(hrv.bpm).toBeLessThan(160);
      for (const v of Object.values(eeg)) expect(v).toBeGreaterThan(0);
      expect(eda.tonic).toBeGreaterThanOrEqual(1);
      expect(f.states.calm_index).toBeGreaterThanOrEqual(0);
    }
  });

  it('breathes: the phase flips several times in 30 s of stress (18 breaths/min)', () => {
    const frames = run(new SimDataSimulator({ preset: 'stress', seed: 1 }), 30);
    let flips = 0;
    for (let i = 1; i < frames.length; i++) {
      if (frames[i]!.biometrics.respiration.phase !== frames[i - 1]!.biometrics.respiration.phase) flips++;
    }
    expect(flips).toBeGreaterThan(10);
  });

  it('repeats the same frame while paused, like SimData', () => {
    const sim = new SimDataSimulator();
    run(sim, 1);
    expect(sim.command({ type: 'SET_PAUSED', paused: true })).toEqual({ type: 'CONTROL_STATE', isPaused: true, speed: 1 });
    const a = sim.tick(1 / 30, 1);
    const b = sim.tick(1 / 30, 2);
    expect(b.biometrics).toEqual(a.biometrics);
    expect(b.timestamp).not.toBe(a.timestamp);
  });

  it('drops EEG and EDA to exactly 0 while a sensor is detached, until cleared', () => {
    const sim = new SimDataSimulator();
    run(sim, 1);
    sim.command({ type: 'TRIGGER_ARTIFACT', artifact: 'detach' });
    const [f] = run(sim, 5).slice(-1);
    expect(f!.biometrics.eeg.alpha).toBe(0);
    expect(f!.biometrics.eda.tonic).toBe(0);
    expect(f!.states.artifact_flag).toBe(true);
    expect(f!.biometrics.hrv.bpm).toBeGreaterThan(40);
    sim.command({ type: 'TRIGGER_ARTIFACT', artifact: 'none' });
    const [g] = run(sim, 1).slice(-1);
    expect(g!.biometrics.eeg.alpha).toBeGreaterThan(0);
    expect(g!.states.artifact_flag).toBe(false);
  });

  it('glides toward a new preset', () => {
    const sim = new SimDataSimulator({ preset: 'meditation' });
    run(sim, 5);
    sim.command({ type: 'SET_PRESET', preset: 'stress' });
    const [f] = run(sim, 8).slice(-1);
    expect(f!.biometrics.hrv.bpm).toBeGreaterThan(85);
    expect(f!.states.state_name).toBe('Cognitive Stress / Overload');
    expect(stateIdOf(f!.states.state_name)).toBe(2);
  });

  it('works as a drop-in WebSocket', async () => {
    const ws = new FakeSimDataSocket('demo:meditation');
    const messages: unknown[] = [];
    ws.onmessage = (e) => messages.push(JSON.parse(e.data!));
    await new Promise((r) => setTimeout(r, 150));
    ws.close();
    expect((messages[0] as { type: string }).type).toBe('SIMDATA_INIT');
    expect(messages.length).toBeGreaterThan(2);
    expect((messages[1] as SimDataFrame).states.state_name).toBe('Deep Meditation / Flow');
  });
});

describe('schema', () => {
  it('normalises every signal to 0–1', () => {
    for (const s of SIGNALS) {
      expect(normalise(s, -1e9)).toBe(0);
      expect(normalise(s, 1e9)).toBe(1);
    }
    expect(normalise('bpm', 87.5)).toBeCloseTo(0.5);
  });
});
