import { describe, expect, it } from 'vitest';
import { DERIVED, SIGNALS } from 'blueprint-sound';
import type { BioStatus, InstrumentDefinition, PackManifest, Scene, SignalName } from 'blueprint-sound';
import { describeStatus, lostNames } from '../src/logic/status-text.js';
import {
  addEventMapping,
  addMapping,
  cleanSceneName,
  defaultSceneFor,
  removeMapping,
  setInRange,
  unknownInputs,
  updateMapping,
} from '../src/logic/scene-edit.js';
import { applyCurve, mapValue } from '../src/logic/mapping-preview.js';
import { formatValue, READABLE } from '../src/logic/signal-info.js';
import { normaliseAddress } from '../src/ui/connection.js';

const status = (over: Partial<BioStatus> = {}): BioStatus => ({
  connection: 'live',
  source: 'simdata',
  url: 'ws://127.0.0.1:8081',
  paused: false,
  detached: false,
  lost: {},
  ...over,
});

const all = (reason: 'paused' | 'detached' | 'disconnected', names: readonly SignalName[] = SIGNALS) =>
  Object.fromEntries(names.map((n) => [n, reason])) as BioStatus['lost'];

const DETACHED: SignalName[] = ['delta', 'theta', 'alpha', 'smr', 'beta', 'gamma', 'eda.tonic', 'eda.phasic', 'calm', 'focus'];

describe('connection bar words', () => {
  it('says Live with no message when all is well', () => {
    expect(describeStatus(status())).toEqual({ pill: 'live', pillText: 'Live', message: null, tone: 'ok' });
  });

  it('says Demo for the fake SimData', () => {
    expect(describeStatus(status({ source: 'demo', url: 'demo:baseline' })).pillText).toBe('Demo');
  });

  it('says when it cannot reach SimData, with the address and the way out', () => {
    const view = describeStatus(status({ connection: 'disconnected', lost: all('disconnected') }));
    expect(view.pill).toBe('offline');
    expect(view.message).toMatch(/^Can't reach SimData at ws:\/\/127\.0\.0\.1:8081\./);
    expect(view.message).toContain('Demo');
    expect(view.message).not.toContain('https');
  });

  it('adds the https hint on a secure page', () => {
    const view = describeStatus(status({ connection: 'disconnected' }), { securePage: true });
    expect(view.message).toContain('npx blueprint-sound serve');
  });

  it('says SimData is paused', () => {
    const view = describeStatus(status({ paused: true, lost: all('paused') }));
    expect(view.message).toMatch(/^SimData is paused\./);
    expect(view.tone).toBe('warn');
  });

  it('names the detached sensors in plain words', () => {
    const view = describeStatus(status({ detached: true, lost: all('detached', DETACHED) }));
    expect(view.message).toBe(
      'A sensor is detached: EEG and EDA are lost (so are calm and focus). Press Normalize to reattach it.',
    );
  });

  it('says Connecting while it waits', () => {
    expect(describeStatus(status({ connection: 'connecting' })).message).toBe('Connecting to SimData at ws://127.0.0.1:8081…');
  });

  it('groups lost names', () => {
    expect(lostNames(['bpm'])).toBe('bpm');
    expect(lostNames(DETACHED)).toBe('EEG, EDA, calm and focus');
    expect(lostNames(['alpha', 'beta'])).toBe('alpha and beta');
  });
});

const scene = (over: Partial<Scene> = {}): Scene => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Test',
  instrument: 'mood-pad',
  mappings: [{ from: 'calm', to: 'mood' }],
  events: [],
  ...over,
});

describe('scene edits', () => {
  it('adds a mapping to an input and from a signal nothing uses yet', () => {
    const next = addMapping(scene(), ['mood', 'brightness', 'swell']);
    expect(next.mappings[1]).toEqual({ from: 'breath', to: 'brightness' });
  });

  it('never changes the scene it was given', () => {
    const s = scene();
    const copy = JSON.stringify(s);
    updateMapping(s, 0, { invert: true });
    removeMapping(s, 0);
    setInRange(s, 0, 0, 0.5);
    addEventMapping(s, ['chord']);
    expect(JSON.stringify(s)).toBe(copy);
  });

  it('keeps the in-range in order when the ends cross', () => {
    let s = setInRange(scene(), 0, 1, 0.4);
    expect(s.mappings[0]!.inRange).toEqual([0, 0.4]);
    s = setInRange(s, 0, 0, 0.7);
    expect(s.mappings[0]!.inRange).toEqual([0.7, 0.7]);
    s = setInRange(s, 0, 1, 0.2);
    expect(s.mappings[0]!.inRange).toEqual([0.2, 0.2]);
    expect(setInRange(scene(), 0, 0, 1.7).mappings[0]!.inRange).toEqual([1, 1]);
  });

  it('adds an event mapping to the first trigger', () => {
    expect(addEventMapping(scene(), ['chord']).events).toEqual([{ from: 'heartbeat', to: 'chord' }]);
    expect(addEventMapping(scene(), [])).toEqual(scene());
  });

  it('builds the Drone Pack default scene from its pack when the definition has none', () => {
    const def = {
      id: 'drone-pack',
      defaultScene: scene({ instrument: 'drone-pack', mappings: [], name: 'Drone Pack' }),
    } as unknown as InstrumentDefinition;
    const pack = {
      id: 'drone-starter',
      defaultMappings: [{ from: 'theta', to: 'sub', inRange: [0, 0.9] }],
      oneshots: { 'eda.burst': ['gust-1.wav'] },
    } as unknown as PackManifest;
    const s = defaultSceneFor(def, pack);
    expect(s.mappings).toEqual([{ from: 'theta', to: 'sub', inRange: [0, 0.9] }]);
    expect(s.events).toEqual([{ from: 'eda.burst', to: 'eda.burst' }]);
    expect(s.pack).toBe('drone-starter');
    expect(def.defaultScene.mappings).toEqual([]);
  });

  it('finds inputs the instrument does not have', () => {
    expect(unknownInputs(scene({ mappings: [{ from: 'calm', to: 'mood' }, { from: 'beta', to: 'grit' }] }), ['mood'])).toEqual(['grit']);
  });

  it('cleans scene names', () => {
    expect(cleanSceneName('  my   pad ', 'Mood Pad')).toBe('my pad');
    expect(cleanSceneName('   ', 'Mood Pad')).toBe('Mood Pad');
  });
});

describe('mapping preview', () => {
  it('applies in-range, curve, invert and out-range in that order', () => {
    expect(mapValue(0.5, { from: 'calm', to: 'mood' })).toBe(0.5);
    expect(mapValue(0.6, { from: 'calm', to: 'mood', inRange: [0.2, 1] })).toBeCloseTo(0.5);
    expect(mapValue(0.1, { from: 'calm', to: 'mood', inRange: [0.2, 1] })).toBe(0);
    expect(mapValue(0.5, { from: 'calm', to: 'mood', curve: 'exp' })).toBeCloseTo(0.25);
    expect(mapValue(0.25, { from: 'calm', to: 'mood', curve: 'log' })).toBeCloseTo(0.5);
    expect(mapValue(0.5, { from: 'calm', to: 'mood', curve: 'exp', invert: true })).toBeCloseTo(0.75);
    expect(mapValue(1, { from: 'calm', to: 'mood', outRange: [0.2, 0.6] })).toBeCloseTo(0.6);
  });

  it('handles an empty range and missing values', () => {
    expect(mapValue(0.69, { from: 'calm', to: 'mood', inRange: [0.7, 0.7] })).toBe(0);
    expect(mapValue(0.7, { from: 'calm', to: 'mood', inRange: [0.7, 0.7] })).toBe(1);
    expect(mapValue(Number.NaN, { from: 'calm', to: 'mood' })).toBeNaN();
  });

  it('has smoothstep for the S-curve', () => {
    expect(applyCurve(0.5, 'smooth')).toBe(0.5);
    expect(applyCurve(0.25, 'smooth')).toBeCloseTo(0.15625);
  });
});

describe('signals panel', () => {
  it('lists every signal and derived value once', () => {
    expect([...READABLE].sort()).toEqual([...SIGNALS, ...DERIVED].sort());
  });

  it('prints values with their units', () => {
    expect(formatValue('bpm', 72.36)).toBe('72 BPM');
    expect(formatValue('eda.tonic', 5.04)).toBe('5.0 µS');
    expect(formatValue('calm', 0.456)).toBe('0.46');
    expect(formatValue('breath.rate', Number.NaN)).toBe('–');
  });
});

describe('SimData address', () => {
  it('adds ws:// when it is missing', () => {
    expect(normaliseAddress(' 192.168.1.20:8081 ')).toBe('ws://192.168.1.20:8081');
    expect(normaliseAddress('ws://127.0.0.1:8081')).toBe('ws://127.0.0.1:8081');
    expect(normaliseAddress('http://10.0.0.2:8081')).toBe('ws://10.0.0.2:8081');
    expect(normaliseAddress('')).toBe('');
  });
});
