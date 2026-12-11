import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadScene, instruments, loadSceneFile, parseScene, sceneFileName, sceneToJSON } from 'blueprint-sound';
import type { Scene } from 'blueprint-sound';

const valid = (): Record<string, unknown> => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Slow breath',
  instrument: 'heart-breath',
  mappings: [
    { from: 'breath', to: 'swell' },
    { from: 'calm', to: 'warmth', inRange: [0.2, 0.8], curve: 'smooth', smoothing: 0.5 },
    { from: 'coherence', to: 'pulse' },
  ],
  events: [{ from: 'heartbeat', to: 'beat' }],
});

/** The message parseScene throws for this scene, after a change. */
const errorFor = (change: (s: Record<string, unknown>) => void): string => {
  const s = valid();
  change(s);
  try {
    parseScene(s);
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error('parseScene did not throw');
};
const mapping = (s: Record<string, unknown>, i: number) => (s.mappings as Record<string, unknown>[])[i]!;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('parseScene', () => {
  it('accepts a valid scene, from an object or from JSON text', () => {
    const scene = parseScene(valid());
    expect(scene.mappings).toHaveLength(3);
    expect(scene.events).toEqual([{ from: 'heartbeat', to: 'beat' }]);
    expect(parseScene(JSON.stringify(valid()))).toEqual(scene);
  });

  it('fills in only what a scene cannot do without', () => {
    const scene = parseScene({ format: 'blueprint-sound/scene', version: 1, instrument: 'mood-pad' });
    expect(scene).toEqual({ format: 'blueprint-sound/scene', version: 1, name: 'Untitled', instrument: 'mood-pad', mappings: [], events: [] });
  });

  it('keeps fields it does not know, so they survive a load and save', () => {
    const s = valid();
    s.notes = 'made in class';
    mapping(s, 0).comment = 'lungs';
    const scene = parseScene(s) as Scene & { notes: string };
    expect(scene.notes).toBe('made in class');
    expect((scene.mappings[0] as unknown as { comment: string }).comment).toBe('lungs');
  });

  it('accepts null for optional fields', () => {
    const s = valid();
    mapping(s, 0).curve = null;
    s.pack = null;
    expect(parseScene(s).mappings[0]).toEqual({ from: 'breath', to: 'swell' });
  });

  it('explains a wrong signal name, with the list of signals', () => {
    const message = errorFor((s) => (mapping(s, 2).from = 'hart'));
    expect(message).toMatch(/^Mapping 3 reads 'hart', which is not a signal\. /);
    expect(message).toMatch(/Signals are: breath, bpm, rmssd, .*focus, heart\.phase, breath\.phase, breath\.rate\.$/);
  });

  it('suggests the right name for typos and SimData field names', () => {
    expect(errorFor((s) => (mapping(s, 0).from = 'breth'))).toMatch(/Did you mean 'breath'\?/);
    expect(errorFor((s) => (mapping(s, 0).from = 'calm_index'))).toMatch(/Did you mean 'calm'\?/);
    expect(errorFor((s) => (mapping(s, 0).from = 'respiration'))).toMatch(/Did you mean 'breath'\?/);
    expect(errorFor((s) => (mapping(s, 0).from = 'BPM'))).toMatch(/Did you mean 'bpm'\?/);
    expect(errorFor((s) => (mapping(s, 0).from = 'heart'))).toMatch(/Did you mean 'bpm'\?/);
    expect(errorFor((s) => (mapping(s, 0).curve = 'expo'))).toMatch(/Mapping 1: "curve" is 'expo', which is not a curve\. Did you mean 'exp'\? Curves are: linear, exp, log, smooth\./);
    expect(errorFor((s) => (s.instrument = 'heart-breathe'))).toMatch(/"instrument" is 'heart-breathe', which is not an instrument\. Did you mean 'heart-breath'\? Instruments are: heart-breath, band-choir, mood-pad, drone-pack, layers\./);
  });

  it('explains wrong events', () => {
    const s = valid();
    s.events = [{ from: 'heartbeat', to: 'beat' }, { from: 'heartbeet', to: 'beat' }];
    expect(() => parseScene(s)).toThrow(/^Event mapping 2 listens to 'heartbeet', which is not an event\. Did you mean 'heartbeat'\? Events are: heartbeat, breath\.in/);
    expect(errorFor((s) => (s.events = [{ from: 'heartbeat' }]))).toBe('Event mapping 1 has no "to": give the name of the instrument trigger it fires.');
    expect(errorFor((s) => (s.events = [{ to: 'beat' }]))).toMatch(/^Event mapping 1 has no "from": give the event it listens to\. Events are: /);
  });

  it('checks the file format and version', () => {
    expect(() => parseScene('{ nope')).toThrow(/^This scene is not valid JSON/);
    expect(() => parseScene([1, 2])).toThrow(/must be a JSON object/);
    expect(errorFor((s) => (s.format = 'something'))).toBe('This is not a blueprint-sound scene: "format" must be "blueprint-sound/scene".');
    expect(errorFor((s) => (s.format = 'blueprint-sound/pack'))).toBe('This is a pack manifest (pack.json), not a scene.');
    expect(errorFor((s) => (s.version = 2))).toMatch(/saved by a newer blueprint-sound\. Update blueprint-sound/);
    expect(errorFor((s) => delete s.version)).toBe('"version" must be 1. It is undefined.');
    expect(errorFor((s) => delete s.instrument)).toMatch(/^This scene has no "instrument"\. Instruments are: /);
    expect(errorFor((s) => (s.name = 3))).toBe('"name" must be text. It is 3.');
    expect(errorFor((s) => (s.mappings = {}))).toMatch(/^"mappings" must be a list/);
  });

  it('checks ranges, curves, switches, smoothing and volume', () => {
    expect(errorFor((s) => (mapping(s, 1).inRange = [0, 1.2]))).toBe(
      'Mapping 2: "inRange" must be two numbers between 0 and 1, like [0.2, 0.8]. It is [0,1.2].',
    );
    expect(errorFor((s) => (mapping(s, 1).outRange = [0.5]))).toMatch(/^Mapping 2: "outRange" must be two numbers/);
    expect(errorFor((s) => (mapping(s, 1).outRange = '0-1'))).toMatch(/It is '0-1'\.$/);
    expect(errorFor((s) => (mapping(s, 0).invert = 'yes'))).toBe(`Mapping 1: "invert" must be true or false. It is 'yes'.`);
    expect(errorFor((s) => (mapping(s, 0).enabled = 1))).toBe('Mapping 1: "enabled" must be true or false. It is 1.');
    expect(errorFor((s) => (mapping(s, 0).smoothing = -1))).toMatch(/^Mapping 1: "smoothing" must be a number of seconds, 0 or more/);
    expect(errorFor((s) => (mapping(s, 0).to = ''))).toBe('Mapping 1 has no "to": give the name of the instrument input it drives.');
    expect(errorFor((s) => (s.mappings = ['breath']))).toMatch(/^Mapping 1 must be an object/);
    expect(errorFor((s) => (s.volume = 1.5))).toBe('"volume" must be a number between 0 and 1. It is 1.5.');
    expect(errorFor((s) => (s.pack = 4))).toMatch(/^"pack" must be text/);
  });

  it("accepts every instrument's default scene", () => {
    for (const def of Object.values(instruments)) {
      expect(() => parseScene(def.defaultScene), def.id).not.toThrow();
      expect(def.defaultScene.instrument).toBe(def.id);
    }
  });
});

describe('sceneToJSON', () => {
  it('writes 2-space JSON with ranges on one line and a final newline', () => {
    const text = sceneToJSON(parseScene(valid()));
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\n  "format": "blueprint-sound/scene",\n');
    expect(text).toContain('"inRange": [0.2, 0.8],');
    expect(text.split('\n')[1]).toBe('  "format": "blueprint-sound/scene",');
  });

  it('round-trips: save then load gives the same scene, and the same text', () => {
    const s = valid();
    s.volume = 0.6;
    s.extra = { keep: [1, 2] };
    const scene = parseScene(s);
    const text = sceneToJSON(scene);
    expect(parseScene(text)).toEqual(scene);
    expect(sceneToJSON(parseScene(text))).toBe(text);
  });

  it('puts the known fields first, in a fixed order', () => {
    const scene = { events: [], mappings: [{ to: 'swell', from: 'breath' }], instrument: 'heart-breath', name: 'x', version: 1, format: 'blueprint-sound/scene', volume: 0.5 } as unknown as Scene;
    const keys = Object.keys(JSON.parse(sceneToJSON(scene)));
    expect(keys).toEqual(['format', 'version', 'name', 'instrument', 'volume', 'mappings', 'events']);
    expect(sceneToJSON(scene)).toContain('{\n      "from": "breath",\n      "to": "swell"\n    }');
  });
});

describe('scene files', () => {
  it('names files after the scene, safely', () => {
    expect(sceneFileName({ name: 'Heart & Breath' })).toBe('Heart & Breath.scene.json');
    expect(sceneFileName({ name: 'a/b:c?' })).toBe('a-b-c.scene.json');
    expect(sceneFileName({ name: '  ' })).toBe('scene.scene.json');
    expect(sceneFileName({ name: '../x' })).toBe('x.scene.json');
  });

  it('downloadScene() clicks a link to a JSON blob', async () => {
    vi.useFakeTimers();
    const anchor = { click: vi.fn(), remove: vi.fn(), style: {} as Record<string, string>, href: '', download: '', rel: '' };
    const appendChild = vi.fn();
    vi.stubGlobal('document', { createElement: vi.fn(() => anchor), body: { appendChild } });
    let blob: Blob | undefined;
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob;
      return 'blob:scene';
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const scene = parseScene(valid());

    downloadScene(scene);
    expect(create).toHaveBeenCalledOnce();
    expect(anchor.download).toBe('Slow breath.scene.json');
    expect(anchor.href).toBe('blob:scene');
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(appendChild).toHaveBeenCalledWith(anchor);
    expect(anchor.remove).toHaveBeenCalledOnce();
    expect(blob!.type).toBe('application/json');
    expect(await blob!.text()).toBe(sceneToJSON(scene));
    expect(revoke).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledWith('blob:scene');
    vi.useRealTimers();
  });

  it('downloadScene() explains itself outside a browser', () => {
    expect(() => downloadScene(parseScene(valid()))).toThrow(/works in a browser only/);
  });

  it('loadSceneFile() reads a File and names it in errors', async () => {
    const good = new File([JSON.stringify(valid())], 'slow.scene.json', { type: 'application/json' });
    expect(await loadSceneFile(good)).toEqual(parseScene(valid()));
    const bad = new File(['{"format":"blueprint-sound/scene","version":1,"instrument":"heart-breath","mappings":[{"from":"hart","to":"swell"}]}'], 'mine.scene.json');
    await expect(loadSceneFile(bad)).rejects.toThrow(/^"mine\.scene\.json" can't be loaded\. Mapping 1 reads 'hart'/);
    await expect(loadSceneFile(new File(['hello'], 'notes.txt'))).rejects.toThrow(/^"notes\.txt" can't be loaded\. This scene is not valid JSON/);
  });
});
