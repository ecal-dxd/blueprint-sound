import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLayers,
  isLayersScene,
  layerId,
  layersSceneToJSON,
  layersSceneZip,
  missingSounds,
  needsZip,
  noteFromFileName,
  openLayersZip,
  playLayers,
  layersSceneLoader,
  parseLayers,
  parseLayersScene,
  parseNote,
  parseSfz,
  parseSoundFont,
  readZip,
  runLayers,
  scaleNotes,
  SoundLibrary,
  sfzSampleSet,
  toneSampleSet,
  writeZip,
  zonesFor,
  type Layer,
  type LayersScene,
  type SampleSet,
} from '../src/layers/index.js';
import { stepInScale } from '../src/layers/scale.js';
import { FakeAudioBufferSourceNode, measure, offline } from './instruments-t04-fake-audio.js';
import { deflatedZip, SF2_FRAMES, SF2_RATE, sineWav, tinySoundFont } from './layers-fixtures.js';
import { FakeBio } from './scene-helpers.js';
import type { AudioKit } from '../src/contracts.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const blob = (b: Uint8Array | string) => new Blob([b as BlobPart]);

describe('zip', () => {
  it('writes a zip and reads it back, names and bytes intact', async () => {
    const zip = await writeZip([
      ['pack.json', '{"a":1}'],
      ['sounds/rain é.wav', new Uint8Array([1, 2, 3, 250])],
    ]);
    const files = await readZip(zip);
    expect([...files.keys()]).toEqual(['pack.json', 'sounds/rain é.wav']);
    expect(await files.get('pack.json')!.text()).toBe('{"a":1}');
    expect([...new Uint8Array(await files.get('sounds/rain é.wav')!.arrayBuffer())]).toEqual([1, 2, 3, 250]);
  });

  it('opens deflated zips and leaves out __MACOSX and .DS_Store', async () => {
    const wav = sineWav(220, 0.1);
    const zip = deflatedZip({ 'My Pack/body.wav': wav, '__MACOSX/My Pack/._body.wav': 'junk', 'My Pack/.DS_Store': 'junk' });
    const files = await readZip(zip);
    expect([...files.keys()]).toEqual(['My Pack/body.wav']);
    expect(new Uint8Array(await files.get('My Pack/body.wav')!.arrayBuffer())).toEqual(wav);
  });

  it('says plainly when a file is not a zip', async () => {
    await expect(readZip(blob('hello'), '"notes.zip"')).rejects.toThrow('"notes.zip" is not a .zip file');
  });
});

describe('notes and scales', () => {
  it('reads note names', () => {
    expect(parseNote('D4')).toBe(62);
    expect(parseNote('f#3')).toBe(54);
    expect(parseNote('Bb2')).toBe(46);
    expect(parseNote('c-1')).toBe(0);
    expect(parseNote('hello')).toBeNull();
    expect(noteFromFileName('kalimba_C4.wav')).toBe(60);
    expect(noteFromFileName('Pads/Piano A3 soft.wav')).toBe(57);
    expect(noteFromFileName('rain loop.wav')).toBeNull();
  });

  it('walks the scale', () => {
    const d = scaleNotes('D', 'pentatonic');
    expect(d.filter((n) => n >= 62 && n <= 74)).toEqual([62, 64, 66, 69, 71, 74]);
    expect(stepInScale(62, 2, d)).toBe(66);
    expect(stepInScale(63, 0, d)).toBe(62); // snapped down on a tie
    expect(stepInScale(62, -1, d)).toBe(59);
  });
});

describe('SoundFont', () => {
  it('lists presets by bank and program', () => {
    const sf = parseSoundFont(tinySoundFont(), 'tiny.sf2');
    expect(sf.name).toBe('Tiny Test Font');
    expect(sf.presets.map((p) => `${p.bank}:${p.program} ${p.name}`)).toEqual(['0:5 Test Sine', '128:0 Drums']);
  });

  it('turns a preset into zones: ranges, root, tuning, loop, envelope and pan', async () => {
    const { ctx } = offline(1);
    const set = await parseSoundFont(tinySoundFont(), 'tiny.sf2').sampleSet(ctx, 'Test Sine');
    expect(set.name).toBe('Test Sine (tiny.sf2)');
    expect(set.zones).toHaveLength(2);
    const [low, high] = set.zones;
    expect(low!.keys).toEqual([0, 71]);
    expect(high!.keys).toEqual([72, 100]); // the preset's 0–100 cuts the instrument's 72–127
    expect(low!.root).toBe(69);
    expect(high!.tune).toBe(50);
    expect(low!.pan).toBeCloseTo(0.5); // preset pan adds to the instrument's
    expect(low!.attack).toBeCloseTo(0.5); // global instrument zone
    expect(low!.loop![0]).toBeCloseTo(200 / SF2_RATE);
    expect(low!.loop![1]).toBeCloseTo(SF2_FRAMES / SF2_RATE);
    expect(high!.loop).toBeUndefined(); // sampleModes only in the first zone
    expect(low!.buffer.sampleRate).toBe(SF2_RATE);
    expect(low!.buffer.length).toBe(SF2_FRAMES);
    expect(low!.buffer.getChannelData(0)[13]).toBeCloseTo((16000 * Math.sin((2 * Math.PI * 441 * 13) / SF2_RATE)) / 32768, 3);
  });

  it('adds preset tuning and finds presets by "bank:program"', async () => {
    const { ctx } = offline(1);
    const set = await parseSoundFont(tinySoundFont(), 'tiny.sf2').sampleSet(ctx, '128:0');
    expect(set.zones.map((z) => z.tune)).toEqual([1200, 1250]);
  });

  it('refuses files that are not SoundFonts, and unknown presets', async () => {
    expect(() => parseSoundFont(new ArrayBuffer(40), 'song.sf2')).toThrow('"song.sf2" is not a SoundFont');
    const { ctx } = offline(1);
    await expect(parseSoundFont(tinySoundFont(), 'tiny.sf2').sampleSet(ctx, 'Tuba')).rejects.toThrow('has no preset "Tuba"');
  });
});

describe('SFZ', () => {
  const text = `
// A comment
#define $ROOT c4
<control> default_path=Samples/
<global> ampeg_release=0.4
<group> lovel=1 hivel=127 loop_mode=loop_continuous
<region> sample=Soft Piano C4.wav lokey=c3 hikey=e4 pitch_keycenter=$ROOT
<region> sample=Soft Piano G4.wav lokey=f4 hikey=c6 pitch_keycenter=67 volume=-6 pan=-50 /* inline */
<group> trigger=release
<region> sample=release.wav key=60
`;

  it('reads regions with headers, default_path, #define, comments and spaces in names', () => {
    const sfz = parseSfz(text, 'Piano/piano.sfz');
    expect(sfz.name).toBe('piano');
    expect(sfz.regions.map((r) => r.sample)).toEqual(['Piano/Samples/Soft Piano C4.wav', 'Piano/Samples/Soft Piano G4.wav', 'Piano/Samples/release.wav']);
    expect(sfz.regions[0]!.opcodes).toMatchObject({ lokey: 'c3', hikey: 'e4', pitch_keycenter: 'c4', ampeg_release: '0.4', loop_mode: 'loop_continuous' });
    expect(sfz.regions[1]!.opcodes.loop_mode).toBe('loop_continuous');
    expect(sfz.regions[2]!.opcodes.loop_mode).toBeUndefined(); // a new <group> starts fresh
  });

  it('decodes its samples into zones and skips release triggers', async () => {
    const { ctx } = offline(1);
    const sfz = parseSfz(text, 'Piano/piano.sfz');
    const files = new Map([
      ['Piano/Samples/Soft Piano C4.wav', blob(sineWav(261.6, 0.2))],
      ['piano/samples/soft piano g4.wav', blob(sineWav(392, 0.2))], // case and slashes differ, as on Windows
    ]);
    const set = await sfzSampleSet(ctx, sfz, files);
    expect(set.zones).toHaveLength(2);
    const [c, g] = set.zones;
    expect(c!.keys).toEqual([48, 64]);
    expect(c!.root).toBe(60);
    expect(c!.release).toBeCloseTo(0.4);
    expect(c!.loop).toEqual([0, 0.2]);
    expect(g!.gainDb).toBeCloseTo(-6);
    expect(g!.pan).toBeCloseTo(-0.5);
  });

  it('says which files are missing when none can play', async () => {
    const { ctx } = offline(1);
    await expect(sfzSampleSet(ctx, parseSfz(text, 'Piano/piano.sfz'), new Map())).rejects.toThrow('Add the whole folder');
  });
});

describe('zones', () => {
  const zone = (keys: [number, number], velocities: [number, number] = [1, 127]) =>
    ({ buffer: {} as AudioBuffer, keys, velocities, root: keys[0] });
  const set: SampleSet = { name: 't', source: 'file', zones: [zone([40, 59]), zone([60, 72], [1, 63]), zone([60, 72], [64, 127])] };

  it('picks zones by key and velocity', () => {
    expect(zonesFor(set, 50)).toEqual([set.zones[0]]);
    expect(zonesFor(set, 65, 30)).toEqual([set.zones[1]]);
    expect(zonesFor(set, 65, 100)).toEqual([set.zones[2]]);
  });

  it('plays a note outside every zone with the nearest one, never silence', () => {
    expect(zonesFor(set, 20)).toEqual([set.zones[0]]);
    expect(zonesFor(set, 100, 100)).toEqual([set.zones[2]]);
  });
});

describe('built-in tones', () => {
  it('make zones that loop without a seam', () => {
    const { ctx } = offline(1);
    for (const tone of ['soft', 'pad', 'air'] as const) {
      const set = toneSampleSet(ctx, tone);
      expect(set.zones).toHaveLength(3);
      const z = set.zones[1]!;
      const d = z.buffer.getChannelData(0);
      const [a, b] = z.loop!;
      const i = Math.round(a * z.buffer.sampleRate);
      const j = Math.round(b * z.buffer.sampleRate) - 1;
      // The sample before the loop end flows into the loop start like any two neighbours.
      const step = Math.abs(d[i]! - d[j]!);
      const typical = Math.abs(d[i + 1]! - d[i]!) + 0.02;
      expect(step).toBeLessThan(typical * 2);
      expect(Math.max(...d.subarray(i, i + 4000).map(Math.abs))).toBeGreaterThan(0.1);
    }
  });

  it('are made once per audio context', () => {
    const { ctx } = offline(1);
    expect(toneSampleSet(ctx, 'bell')).toBe(toneSampleSet(ctx, 'bell'));
  });
});

describe('Layers instrument', () => {
  const layers: Layer[] = [
    { id: 'drone', name: 'Drone', sound: { tone: 'soft' }, play: 'hold' },
    { id: 'bell', name: 'Bell', sound: { tone: 'bell' }, play: 'once', melody: 'up' },
  ];

  async function make(seconds: number, list = layers) {
    const { fake, ctx } = offline(seconds);
    const library = new SoundLibrary();
    const inst = await createLayers(ctx, { layers: list, resolve: (s) => library.resolve(ctx, s) });
    inst.output.connect(ctx.destination);
    return { fake, ctx, inst, library };
  }

  it('has one volume input per hold layer and one trigger per once layer', async () => {
    const { inst } = await make(0.1);
    expect(inst.inputs.filter((i) => !i.name.includes('.')).map((i) => [i.name, i.label, i.default])).toEqual([['drone', 'Drone', 0]]);
    expect(inst.triggers.map((t) => [t.name, t.label])).toEqual([['bell', 'Bell']]);
  });

  it('a hold layer is silent until its input rises, and fades out when its signal is lost', async () => {
    const { fake, inst } = await make(5);
    inst.set('drone', 1, 1);
    inst.setLost('drone', true, 3);
    const out = await fake.startRendering();
    expect(measure(out, 0, 0.9).peak).toBeLessThan(0.001);
    const on = measure(out, 1.6, 2.9);
    expect(on.peakDb).toBeGreaterThan(-20);
    expect(on.peakDb).toBeLessThan(-6);
    // About 2 seconds after the loss it is gone, and it never jumped there.
    expect(measure(out, 4.8, 5).peak).toBeLessThan(on.peak * 0.05);
    expect(measure(out, 3, 3.3).peak).toBeGreaterThan(on.peak * 0.4);
  });

  it('a once layer plays on its trigger and walks up the scale', async () => {
    const { fake, inst } = await make(2);
    const rates: number[] = [];
    const spy = vi.spyOn(FakeAudioBufferSourceNode.prototype, 'start');
    spy.mockImplementation(function (this: FakeAudioBufferSourceNode, when?: number) {
      rates.push(this.playbackRate.value);
      Object.getPrototypeOf(FakeAudioBufferSourceNode.prototype).start.call(this, when);
    });
    inst.trigger('bell', 0.1, 1);
    inst.trigger('bell', 0.6, 1);
    inst.trigger('bell', 1.1, 1);
    const out = await fake.startRendering();
    expect(measure(out, 0, 0.09).peak).toBeLessThan(0.001);
    expect(measure(out, 0.1, 0.5).peakDb).toBeGreaterThan(-20);
    // D4 on the 62 zone, then E4 and F#4: two, then four semitones up.
    const semis = rates.map((r) => Math.round(12 * Math.log2(r / rates[0]!)));
    expect(semis).toEqual([0, 2, 4]);
  });

  it('changes layers live and reports sounds it cannot find', async () => {
    const { inst } = await make(0.5);
    await inst.setLayers([...layers, { id: 'rain', name: 'Rain', sound: { file: 'rain.wav' }, play: 'hold' }]);
    expect(inst.inputs.filter((i) => !i.name.includes('.')).map((i) => i.name)).toEqual(['drone', 'rain']);
    expect(inst.problems.get('rain')).toMatch('"rain.wav" is not here');
    await inst.setLayers([layers[1]!]);
    expect(inst.inputs.map((i) => i.name)).toEqual(['bell.pitch', 'bell.brightness', 'bell.pan', 'bell.space']);
    expect(inst.problems.size).toBe(0);
  });
});

describe('Layers Scenes', () => {
  const scene: LayersScene = {
    format: 'blueprint-sound/scene',
    version: 1,
    name: 'Rain and bells',
    instrument: 'layers',
    key: 'D',
    scale: 'pentatonic',
    layers: [
      { id: 'rain', name: 'Rain', sound: { file: 'Field/rain.wav' }, play: 'hold' },
      { id: 'bell', name: 'Bell', sound: { tone: 'bell' }, play: 'once', melody: 'up' },
    ],
    mappings: [{ from: 'calm', to: 'rain', smoothing: 1 }],
    events: [{ from: 'breath.in', to: 'bell' }],
  };

  it('round-trips through JSON as instrument "layers"', () => {
    const text = layersSceneToJSON(scene);
    expect(text).toContain('"instrument": "layers"');
    expect(isLayersScene(text)).toBe(true);
    expect(parseLayersScene(text)).toEqual(scene);
  });

  it('explains bad layers and bad mappings', () => {
    expect(() => parseLayers([{ id: 'Rain Loop', sound: {}, play: 'loop' }])).toThrow('3 problems');
    expect(() => parseLayersScene({ ...scene, mappings: [{ from: 'calm_index', to: 'rain' }] })).toThrow("Did you mean 'calm'");
  });

  it('makes layer ids from names', () => {
    expect(layerId('Rain Loop', [])).toBe('rain-loop');
    expect(layerId('Rain Loop', ['rain-loop'])).toBe('rain-loop-2');
    expect(layerId('12 Bells', [])).toBe('layer-12-bells');
  });

  it('runs its mappings and events, and follows live edits', async () => {
    const { ctx } = offline(0.5);
    const library = new SoundLibrary();
    await library.add([['Field/rain.wav', blob(sineWav(200, 0.5))]]);
    const inst = await createLayers(ctx, { layers: scene.layers, resolve: (s) => library.resolve(ctx, s) });
    const set = vi.spyOn(inst, 'set');
    const trigger = vi.spyOn(inst, 'trigger');
    const bio = new FakeBio();
    const runner = runLayers(bio, inst, scene);
    bio.tick({ calm: 0.8 });
    expect(set).toHaveBeenLastCalledWith('rain', 0.8, expect.any(Number));
    bio.emit('breath.in', { time: bio.time, rate: 12 });
    expect(trigger).toHaveBeenCalledWith('bell', expect.any(Number), 1);
    runner.update({ ...scene, mappings: [{ from: 'calm', to: 'rain', invert: true }] } as never);
    bio.tick({ calm: 0.8 });
    expect(set.mock.calls.at(-1)![1]).toBeCloseTo(0.2);
    expect((runner.scene as unknown as LayersScene).instrument).toBe('layers');
    runner.stop();
  });

  it('saves its own sounds in a .zip, and the .zip opens again with the same paths', async () => {
    const library = new SoundLibrary();
    await library.add([['Field/rain.wav', blob(sineWav(200, 0.2))]]);
    expect(needsZip(scene, library)).toBe(true);
    const { blob: zip, name, sounds } = await layersSceneZip(scene, library);
    expect(name).toBe('Rain and bells.zip');
    expect(sounds).toBe(1);
    const inside = await readZip(zip);
    expect([...inside.keys()]).toEqual(['Rain and bells.scene.json', 'sounds/Field/rain.wav']);

    const other = new SoundLibrary();
    expect(missingSounds(scene, other)).toEqual(['Field/rain.wav']);
    const result = await other.add([['Rain and bells.zip', zip]]);
    expect(result.scenes.map((s) => s.path)).toEqual(['Rain and bells.scene.json']);
    expect(parseLayersScene(result.scenes[0]!.text).layers).toEqual(scene.layers);
    expect(missingSounds(scene, other)).toEqual([]);
  });

  it('opens a saved .zip in a student page and plays it with playLayers()', async () => {
    const library = new SoundLibrary();
    await library.add([['Field/rain.wav', blob(sineWav(200, 0.2))]]);
    const { blob: zip, name } = await layersSceneZip(scene, library);
    const opened = await openLayersZip(zip, name);
    expect(opened.scene.layers).toEqual(scene.layers);
    expect(opened.missing).toEqual([]);

    const { ctx } = offline(0.5);
    const audio = { ctx, input: ctx.destination, setVolume() {}, running: true, onStateChange: () => () => {}, close: async () => {} } as unknown as AudioKit;
    const bio = new FakeBio();
    const playing = await playLayers(bio, audio, opened.scene, opened.library);
    const set = vi.spyOn(playing.instrument, 'set');
    bio.tick({ calm: 0.8 });
    expect(set).toHaveBeenLastCalledWith('rain', 0.8, expect.any(Number));

    // A Scene with one more layer: the instrument gets it, and its mapping runs.
    const pad: Layer = { id: 'pad', name: 'Pad', sound: { tone: 'pad' }, play: 'hold' };
    playing.runner.update({ ...opened.scene, layers: [...opened.scene.layers, pad], mappings: [...opened.scene.mappings, { from: 'focus', to: 'pad' }] } as never);
    expect(playing.instrument.inputs.filter((i) => !i.name.includes('.')).map((i) => i.name)).toEqual(['rain', 'pad']);
    bio.tick({ calm: 0.5, focus: 0.3 });
    expect(set).toHaveBeenCalledWith('pad', 0.3, expect.any(Number));
    playing.stop();
  });

  it('opens a plain Layers .scene.json, and says what is wrong with other files', async () => {
    const opened = await openLayersZip(new Blob([layersSceneToJSON(scene)]), 'rain.scene.json');
    expect(opened.scene.name).toBe('Rain and bells');
    expect(opened.missing).toEqual(['Field/rain.wav']);
    const onlySounds = await writeZip([['rain.wav', blob(sineWav(200, 0.1))]]);
    await expect(openLayersZip(onlySounds, 'sounds.zip')).rejects.toThrow('no Layers Scene');
    const head = new Uint8Array(await onlySounds.slice(0, 16).arrayBuffer());
    expect(layersSceneLoader.accepts(head, 'sounds.zip')).toBe(true);
    expect(layersSceneLoader.accepts(new TextEncoder().encode('{"format":'), 'a.json')).toBe(false);
  });
});

describe('Sound library', () => {
  const packJson = JSON.stringify({
    format: 'blueprint-sound/pack',
    version: 1,
    id: 'woods',
    name: 'Woods',
    key: 'D',
    sampleRate: 8000,
    license: 'CC0-1.0',
    layers: [{ id: 'wind', label: 'Wind', file: 'wind.wav' }],
    oneshots: { 'eda.burst': ['crack.wav'] },
    defaultMappings: [{ from: 'calm', to: 'wind', smoothing: 1 }],
  });

  it('opens a zipped pack and lists its sounds, with its mappings as suggestions', async () => {
    const zip = deflatedZip({ 'pack.json': packJson, 'wind.wav': sineWav(100, 0.2), 'crack.wav': sineWav(900, 0.05) });
    const library = new SoundLibrary();
    const result = await library.add([['woods.zip', zip]]);
    expect(result.packs.map((p) => p.name)).toEqual(['Woods']);
    const mine = library.choices().filter((c) => !c.builtIn);
    expect(mine.map((c) => [c.name, c.group, c.suits, 'file' in c.sound ? c.sound.file : ''])).toEqual([
      ['Wind', 'Woods', 'hold', 'woods/wind.wav'],
      ['crack (eda.burst)', 'Woods', 'once', 'woods/crack.wav'],
    ]);
    expect(library.suggestions()).toEqual([
      { kind: 'signal', mapping: { from: 'calm', smoothing: 1 }, layer: { name: 'Wind', sound: { file: 'woods/wind.wav' }, play: 'hold' } },
      { kind: 'event', mapping: { from: 'eda.burst' }, layer: { name: 'crack', sound: { file: 'woods/crack.wav' }, play: 'once' } },
    ]);
  });

  it('lists loose sounds, SoundFonts and SFZ, and skips what it cannot use', async () => {
    const library = new SoundLibrary();
    const result = await library.add([
      ['rain.wav', blob(sineWav(200, 0.1))],
      ['tiny.sf2', new Blob([tinySoundFont()])],
      ['Harp/harp.sfz', blob('<region> sample=harp.wav key=60')],
      ['Harp/harp.wav', blob(sineWav(260, 0.1))],
      ['notes.txt', blob('hello')],
      ['broken.sf2', blob('nope')],
    ]);
    expect(result.skipped.map((s) => s.path)).toEqual(['notes.txt', 'broken.sf2']);
    const mine = library.choices().filter((c) => !c.builtIn);
    expect(mine.map((c) => `${c.kind}:${c.name}`)).toEqual(['soundfont:Tiny Test Font', 'sfz:harp', 'file:rain']);
    expect(mine[0]!.presets).toEqual(['Test Sine', 'Drums']);
    expect(library.choices().filter((c) => c.kind === 'tone')).toHaveLength(6);
  });

  it('turns a file into a Sample set, and siblings named after notes into one instrument', async () => {
    const { ctx } = offline(1);
    const library = new SoundLibrary();
    await library.add([
      ['Kalimba/kalimba C4.wav', blob(sineWav(261.6, 0.1))],
      ['Kalimba/kalimba G4.wav', blob(sineWav(392, 0.1))],
      ['rain.wav', blob(sineWav(200, 0.1))],
    ]);
    const kalimba = await library.resolve(ctx, { file: 'Kalimba/kalimba C4.wav' });
    expect(kalimba.zones.map((z) => [z.root, z.keys])).toEqual([
      [60, [0, 63]],
      [67, [64, 127]],
    ]);
    const rain = await library.resolve(ctx, { file: 'rain.wav' });
    expect(rain.zones).toHaveLength(1);
    expect(rain.zones[0]!.root).toBe(62);
    const sf = await library.resolve(ctx, { file: 'tiny.sf2', preset: 'Drums' }).catch((e: Error) => e.message);
    expect(sf).toMatch('is not here');
  });
});
