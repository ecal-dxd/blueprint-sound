import { afterEach, describe, expect, it, vi } from 'vitest';
import { layersSceneLoader, loadScene, loadScenes, registerSceneLoader } from 'blueprint-sound';
import type { LoadedScene, Scene, SceneLoader } from 'blueprint-sound';
import { unregisterSceneLoader } from '../src/scene/load.js';

const calm: Scene = {
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Calm',
  instrument: 'mood-pad',
  mappings: [{ from: 'calm', to: 'mood' }],
  events: [],
};

/** Serve these files to fetch(); anything else is a 404. */
function serve(files: Record<string, string | Uint8Array<ArrayBuffer>>) {
  const fetch = vi.fn(async (url: string) => {
    const body = files[url];
    if (body === undefined) return new Response('Not found', { status: 404, statusText: 'Not Found' });
    return new Response(body, { status: 200 });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const loaders: SceneLoader[] = [];
function register(loader: SceneLoader) {
  loaders.push(loader);
  registerSceneLoader(loader);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const l of loaders.splice(0)) unregisterSceneLoader(l);
});

describe('loadScene()', () => {
  it('loads a .scene.json next to the page and checks it', async () => {
    const fetch = serve({ 'calm.scene.json': JSON.stringify(calm) });
    const loaded = await loadScene('calm.scene.json');
    expect(fetch).toHaveBeenCalledWith('calm.scene.json');
    expect(loaded.scene).toEqual(calm);
    expect(loaded.play).toBeUndefined();
  });

  it('reads a file with a byte-order mark', async () => {
    serve({ 'bom.scene.json': `﻿${JSON.stringify(calm)}` });
    expect((await loadScene('bom.scene.json')).scene.name).toBe('Calm');
  });

  it('says when the file is not there', async () => {
    serve({});
    await expect(loadScene('scenes/strom.scene.json')).rejects.toThrow(
      `Could not load "strom.scene.json": it is not there (404). Check the file name, and that the file is in your page's folder.`,
    );
  });

  it('says when the network fails, and when the page is open as a file', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(loadScene('calm.scene.json')).rejects.toThrow('Could not load "calm.scene.json". Check the address');
    vi.stubGlobal('location', { protocol: 'file:' });
    await expect(loadScene('calm.scene.json')).rejects.toThrow('npx blueprint-sound serve');
  });

  it('says when the server sends a web page or broken JSON', async () => {
    serve({ 'page.scene.json': '<!doctype html><p>Hello', 'broken.scene.json': '{ "format": ' });
    await expect(loadScene('page.scene.json')).rejects.toThrow('"page.scene.json" is a web page, not a Scene file.');
    await expect(loadScene('broken.scene.json')).rejects.toThrow('"broken.scene.json" is not a Scene file: its JSON has a mistake');
  });

  it("names the file in parseScene's errors", async () => {
    serve({ 'bad.scene.json': JSON.stringify({ ...calm, mappings: [{ from: 'hart', to: 'mood' }] }) });
    await expect(loadScene('bad.scene.json')).rejects.toThrow(`"bad.scene.json" can't be loaded. Mapping 1`);
  });

  it('says a .zip needs another loader, until one is registered', async () => {
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    serve({ 'rain.zip': zip });
    // The package registers the Layers loader itself (#20 exports layers/): take it out here.
    unregisterSceneLoader(layersSceneLoader);
    try {
      await expect(loadScene('rain.zip')).rejects.toThrow('"rain.zip" is a .zip: a Scene saved with its sounds.');
    } finally {
      registerSceneLoader(layersSceneLoader);
    }

    const play = vi.fn();
    const load = vi.fn(async (blob: Blob, name: string): Promise<LoadedScene> => {
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(zip);
      expect(name).toBe('rain.zip');
      return { scene: { ...calm, name: 'Rain' }, play };
    });
    register({ label: 'Layers Scene (.zip)', accepts: (head) => head[0] === 0x50 && head[1] === 0x4b, load });
    const loaded = await loadScene('rain.zip');
    expect(loaded.scene.name).toBe('Rain');
    expect(loaded.play).toBe(play);
  });

  it('gives loaders the parsed JSON, so a JSON format of their own can plug in', async () => {
    const layers = { ...calm, instrument: 'layers', layers: [] };
    serve({ 'layers.scene.json': JSON.stringify(layers) });
    const accepts = vi.fn((_head: Uint8Array, _name: string, json?: unknown) => (json as { instrument?: string })?.instrument === 'layers');
    register({ label: 'Layers Scene', accepts, load: async () => ({ scene: calm }) });
    await loadScene('layers.scene.json');
    expect(accepts.mock.calls[0]![2]).toEqual(layers);
    // An object in the code goes through the loaders too.
    await loadScene(layers as unknown as Scene);
    expect(accepts).toHaveBeenCalledTimes(2);
  });

  it('takes a File, a Scene object, or a scene already loaded', async () => {
    const file = new File([JSON.stringify(calm)], 'mine.scene.json', { type: 'application/json' });
    expect((await loadScene(file)).scene).toEqual(calm);
    expect((await loadScene(calm)).scene).toEqual(calm);
    const loaded: LoadedScene = { scene: calm, options: {} };
    expect(await loadScene(loaded)).toBe(loaded);
    await expect(loadScene({ ...calm, instrument: 'piano' } as unknown as Scene)).rejects.toThrow(`"Calm" can't be loaded.`);
  });

  it('refuses what is not a scene', async () => {
    await expect(loadScene(42 as never)).rejects.toThrow("loadScene() needs a file name such as 'calm.scene.json'");
  });
});

describe('loadScenes()', () => {
  it('loads an array or an object of scenes, in parallel', async () => {
    serve({ 'calm.scene.json': JSON.stringify(calm), 'storm.scene.json': JSON.stringify({ ...calm, name: 'Storm' }) });
    const list = await loadScenes(['calm.scene.json', 'storm.scene.json']);
    expect(list.map((l) => l.scene.name)).toEqual(['Calm', 'Storm']);
    const named = await loadScenes({ quiet: 'calm.scene.json', loud: 'storm.scene.json' });
    expect(named.quiet.scene.name).toBe('Calm');
    expect(named.loud.scene.name).toBe('Storm');
  });

  it('fails with the first file that is wrong', async () => {
    serve({ 'calm.scene.json': JSON.stringify(calm) });
    await expect(loadScenes(['calm.scene.json', 'nope.scene.json'])).rejects.toThrow('"nope.scene.json"');
  });
});
