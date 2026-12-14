import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_PACK_URL,
  STARTER_PACK_CDN_URL,
  defaultPackUrls,
  loadDefaultPack,
  setDefaultPack,
  loadPack,
  packFolderUrl,
  packScene,
  parsePack,
} from '../src/packs/index.js';
import { dronePack } from '../src/instruments/drone-pack.js';
import { starterPackNextTo } from '../src/packs/default-pack.js';
import { PACK_URL, mockFetch, tinyPackFiles, tinyPackManifest } from './instruments-t04-fixtures.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

const withChanges = (change: (m: Record<string, unknown>) => void) => {
  const m = tinyPackManifest() as unknown as Record<string, unknown>;
  change(m);
  return m;
};

describe('parsePack', () => {
  it('accepts a valid manifest and keeps only known fields', () => {
    const m = parsePack({ ...tinyPackManifest(), extra: 'ignored' });
    expect(m.id).toBe('tiny');
    expect(m.layers.map((l) => l.id)).toEqual(['sub', 'body', 'air', 'tension']);
    expect(m.layers[0]).toEqual({ id: 'sub', label: 'Sub', file: 'sub.wav', loopStart: 0.25, loopEnd: 1.25 });
    expect(m.oneshots).toEqual({ 'eda.burst': ['burst-1.wav', 'burst-2.wav'] });
    expect(m.defaultMappings[2]).toEqual({ from: 'coherence', to: 'air', inRange: [0.5, 1], curve: 'exp', smoothing: 1 });
    expect('extra' in m).toBe(false);
  });

  it('fills friendly defaults: tuning 440, layer label = id, no default mappings', () => {
    const m = parsePack(
      withChanges((m) => {
        delete m.tuning;
        delete m.defaultMappings;
        delete m.oneshots;
        m.layers = [{ id: 'hum', file: 'hum.wav' }];
      }),
    );
    expect(m.tuning).toBe(440);
    expect(m.layers[0]!.label).toBe('hum');
    expect(m.defaultMappings).toEqual([]);
    expect(m.oneshots).toBeUndefined();
  });

  it('rejects things that are not a pack', () => {
    expect(() => parsePack(null)).toThrow(/JSON object/);
    expect(() => parsePack([])).toThrow(/JSON object/);
    expect(() => parsePack({ ...tinyPackManifest(), format: 'blueprint-sound/scene' })).toThrow(
      /"format" must be "blueprint-sound\/pack" \(found 'blueprint-sound\/scene'\)/,
    );
    expect(() => parsePack({ ...tinyPackManifest(), version: 2 })).toThrow(/"version" must be 1/);
  });

  it('explains missing fields', () => {
    expect(() => parsePack(withChanges((m) => delete m.license))).toThrow(/"license" must be some text, for example "CC0-1.0"/);
    expect(() => parsePack(withChanges((m) => delete m.sampleRate))).toThrow(/"sampleRate" must be the files' sample rate/);
    expect(() => parsePack(withChanges((m) => (m.layers = [])))).toThrow(/at least one layer/);
  });

  it('explains bad layers', () => {
    const bad = withChanges((m) => {
      m.layers = [
        { id: 'Body Pad', file: 'a.wav' },
        { id: 'air', file: '' },
        { id: 'sub', file: 's.wav', loopStart: 2, loopEnd: 1 },
        { id: 'sub', file: 's2.wav', gainDb: 'loud' },
      ];
      m.defaultMappings = [];
    });
    let message = '';
    try {
      parsePack(bad);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/^pack\.json has 5 problems:/);
    expect(message).toContain(`Layer 1: "id" must be a short lower-case name without spaces, like "body" (found 'Body Pad').`);
    expect(message).toContain('Layer 2: "file" must be the path of a sound file');
    expect(message).toContain('Layer 3: "loopEnd" (1 s) must come after "loopStart" (2 s).');
    expect(message).toContain(`Layer 4: the id 'sub' is used twice.`);
    expect(message).toContain('Layer 4: "gainDb" must be a number of decibels');
  });

  it('explains bad one-shots and mappings, naming the valid choices', () => {
    expect(() => parsePack(withChanges((m) => (m.oneshots = { 'eda.brust': ['x.wav'] })))).toThrow(
      /"oneshots" has 'eda\.brust', which is not an event\. Events are: heartbeat, breath\.in, .*eda\.burst/,
    );
    expect(() => parsePack(withChanges((m) => (m.oneshots = { heartbeat: [] })))).toThrow(/"heartbeat" must be a list of sound files/);
    expect(() => parsePack(withChanges((m) => (m.defaultMappings = [{ from: 'hart', to: 'body' }])))).toThrow(
      /Default mapping 1 reads 'hart', which is not a signal\. Signals are: breath, bpm/,
    );
    expect(() => parsePack(withChanges((m) => (m.defaultMappings = [{ from: 'calm', to: 'bdy' }])))).toThrow(
      /Default mapping 1 drives 'bdy', which is not a layer\. Layers are: sub, body, air, tension\./,
    );
    expect(() => parsePack(withChanges((m) => (m.defaultMappings = [{ from: 'calm', to: 'body', inRange: [0, 2] }])))).toThrow(
      /"inRange" must be two numbers between 0 and 1/,
    );
    expect(() => parsePack(withChanges((m) => (m.defaultMappings = [{ from: 'calm', to: 'body', curve: 'cubic' }])))).toThrow(
      /"curve" must be one of linear, exp, log, smooth/,
    );
  });
});

describe('loadPack', () => {
  it('fetches pack.json from a folder URL, with or without the trailing slash or the file name', async () => {
    const requested = mockFetch(tinyPackFiles());
    for (const url of [PACK_URL, PACK_URL.slice(0, -1), PACK_URL + 'pack.json']) {
      const ref = await loadPack(url);
      expect(ref.baseUrl).toBe(PACK_URL);
      expect(ref.manifest.id).toBe('tiny');
    }
    expect(requested).toEqual([PACK_URL + 'pack.json', PACK_URL + 'pack.json', PACK_URL + 'pack.json']);
  });

  it('says where it looked when the pack is missing or broken', async () => {
    mockFetch({ 'pack.json': '{ "format": ' });
    await expect(loadPack('http://pack.test/packs/nope/')).rejects.toThrow(
      'Could not load the pack from http://pack.test/packs/nope/pack.json: HTTP 404 (not found',
    );
    await expect(loadPack(PACK_URL)).rejects.toThrow(/The pack\.json at http:\/\/pack\.test\/packs\/tiny\/pack\.json is not valid JSON/);
    mockFetch({ 'pack.json': JSON.stringify({ ...tinyPackManifest(), version: 3 }) });
    await expect(loadPack(PACK_URL)).rejects.toThrow(/"version" must be 1[\s\S]*\(in http:\/\/pack\.test\/packs\/tiny\/pack\.json\)/);
  });

  it('explains a network error', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(loadPack(PACK_URL)).rejects.toThrow(/Could not load the pack from .*serve.*Failed to fetch/s);
  });

  it('resolves relative folders against the page', () => {
    vi.stubGlobal('location', { href: 'http://192.168.1.20:8080/player/index.html' });
    expect(packFolderUrl('packs/my-pack')).toBe('http://192.168.1.20:8080/player/packs/my-pack/');
    expect(packFolderUrl('/packs/my-pack/pack.json')).toBe('http://192.168.1.20:8080/packs/my-pack/');
    expect(() => packFolderUrl('  ')).toThrow(/needs the address of a pack folder/);
  });
});

describe('the default pack', () => {
  it('falls back to the CDN when the package was not loaded from a web address (here: Node)', () => {
    expect(STARTER_PACK_CDN_URL).toBe('https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/packs/drone-starter/');
    expect(DEFAULT_PACK_URL).toBe(STARTER_PACK_CDN_URL);
    expect(defaultPackUrls()).toEqual([STARTER_PACK_CDN_URL]);
  });

  it('looks next to the script only when the address names a script file', () => {
    // The CDN script by its full address, and serve's local copy: the pack sits next to it.
    expect(starterPackNextTo('https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/blueprint-sound.iife.js')).toBe(STARTER_PACK_CDN_URL);
    expect(starterPackNextTo('http://192.168.1.20:8080/blueprint-sound/blueprint-sound.iife.js?v=1')).toBe(
      'http://192.168.1.20:8080/blueprint-sound/packs/drone-starter/',
    );
    expect(starterPackNextTo('https://example.org/lib/index.mjs')).toBe('https://example.org/lib/packs/drone-starter/');
    // The short CDN addresses name the package: no guess (it was /npm/packs/drone-starter/, a 404), the CDN copy is used.
    expect(starterPackNextTo('https://cdn.jsdelivr.net/npm/blueprint-sound@1')).toBeNull();
    expect(starterPackNextTo('https://unpkg.com/blueprint-sound@1')).toBeNull();
    expect(starterPackNextTo(null)).toBeNull();
    expect(starterPackNextTo('not a url')).toBeNull();
  });

  it('loads the starter pack once and shares it, and retries after a failure', async () => {
    const files = tinyPackFiles();
    mockFetch({}, STARTER_PACK_CDN_URL);
    await expect(loadDefaultPack()).rejects.toThrow(/Could not find the drone pack/);
    const requested = mockFetch(files, STARTER_PACK_CDN_URL);
    const [a, b] = await Promise.all([loadDefaultPack(), loadDefaultPack()]);
    expect(a).toBe(b);
    expect(a.baseUrl).toBe(STARTER_PACK_CDN_URL);
    expect(requested).toEqual([STARTER_PACK_CDN_URL + 'pack.json']);
  });
});

describe('setDefaultPack', () => {
  afterEach(() => setDefaultPack(null));

  it('puts a chosen folder first, before the starter pack locations', async () => {
    setDefaultPack(PACK_URL);
    expect(defaultPackUrls()).toEqual([PACK_URL, STARTER_PACK_CDN_URL]);
    mockFetch(tinyPackFiles());
    expect((await loadDefaultPack()).manifest.id).toBe('tiny');
  });

  it('accepts a pack that is already loaded, and null goes back to the starter pack', async () => {
    const ref = { manifest: parsePack(tinyPackManifest()), baseUrl: PACK_URL };
    setDefaultPack(ref);
    expect(await loadDefaultPack()).toBe(ref);
    setDefaultPack(null);
    expect(defaultPackUrls()).toEqual([STARTER_PACK_CDN_URL]);
  });
});

describe('packScene', () => {
  it("builds a Drone Pack scene from a pack's default mappings and one-shot events", () => {
    const manifest = parsePack(tinyPackManifest());
    const scene = packScene({ manifest, baseUrl: PACK_URL });
    expect(scene).toMatchObject({ format: 'blueprint-sound/scene', version: 1, instrument: 'drone-pack', pack: 'tiny' });
    expect(scene.mappings).toEqual(manifest.defaultMappings);
    expect(scene.mappings).not.toBe(manifest.defaultMappings);
    expect(scene.events).toEqual([{ from: 'eda.burst', to: 'eda.burst' }]);
  });

  it('matches the Drone Pack default scene for a pack with the starter mappings', () => {
    const scene = packScene(parsePack({ ...tinyPackManifest(), id: 'drone-starter' }));
    expect(scene.mappings).toEqual(dronePack.defaultScene.mappings);
    expect(scene.events).toEqual(dronePack.defaultScene.events);
    expect(dronePack.defaultScene.pack).toBe('drone-starter');
  });

  // Ticket T09 adds packs/drone-starter/pack.json. Once it lands, the static default scene must match it.
  const starter = fileURLToPath(new URL('../../../packs/drone-starter/pack.json', import.meta.url));
  it.skipIf(!existsSync(starter))('matches the starter pack on disk', () => {
    const manifest = parsePack(JSON.parse(readFileSync(starter, 'utf8')));
    const scene = packScene(manifest);
    expect(dronePack.defaultScene.mappings).toEqual(scene.mappings);
    expect(dronePack.defaultScene.events).toEqual(scene.events);
    expect(manifest.layers.map((l) => l.id)).toEqual(['sub', 'body', 'air', 'tension']);
  });
});
