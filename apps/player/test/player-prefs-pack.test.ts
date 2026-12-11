import { describe, expect, it } from 'vitest';
import type { Scene } from 'blueprint-sound';
import { demoFromQuery, loadPrefs, PREFS_KEY, savePrefs, sceneFromPrefs } from '../src/logic/prefs.js';
import { packWebFiles } from '../build/starter-pack.js';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

const scene: Scene = {
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Mine',
  instrument: 'band-choir',
  mappings: [],
  events: [],
};

describe('player prefs', () => {
  it('falls back to defaults on missing or broken storage', () => {
    const s = new MemoryStorage();
    expect(loadPrefs(s).instrument).toBe('heart-breath');
    s.setItem(PREFS_KEY, '{not json');
    expect(loadPrefs(s)).toMatchObject({ instrument: 'heart-breath', volume: 0.8, demo: false });
    expect(loadPrefs(null).volume).toBe(0.8);
  });

  it('round-trips and drops invalid fields', () => {
    const s = new MemoryStorage();
    savePrefs(s, { instrument: 'drone-pack', volume: 0.3, demo: true, scenes: { 'band-choir': scene } });
    expect(loadPrefs(s)).toEqual({ instrument: 'drone-pack', volume: 0.3, demo: true, scenes: { 'band-choir': scene } });
    s.setItem(PREFS_KEY, JSON.stringify({ instrument: 'kazoo', volume: 7, demo: 'yes' }));
    expect(loadPrefs(s)).toMatchObject({ instrument: 'heart-breath', volume: 0.8, demo: false });
  });

  it('keeps a saved scene only when it parses and matches its instrument', () => {
    const parse = (json: unknown) => {
      if ((json as Scene).format !== 'blueprint-sound/scene') throw new Error('bad');
      return json as Scene;
    };
    expect(sceneFromPrefs(scene, 'band-choir', parse)).toEqual(scene);
    expect(sceneFromPrefs(scene, 'mood-pad', parse)).toBeNull();
    expect(sceneFromPrefs({ format: 'x' }, 'band-choir', parse)).toBeNull();
    expect(sceneFromPrefs(undefined, 'band-choir', parse)).toBeNull();
  });

  it('starts in Demo with ?demo', () => {
    expect(demoFromQuery('?demo')).toBe(true);
    expect(demoFromQuery('?simdata=ws://x')).toBe(false);
  });
});

describe('starter pack in the build', () => {
  it('copies pack.json, the licence and every file the manifest names, nothing else', () => {
    const manifest = {
      layers: [{ file: 'sub.wav' }, { file: 'body.wav' }],
      oneshots: { 'eda.burst': ['gust-1.wav', 'gust-2.wav'] },
    };
    const files = packWebFiles(manifest, (f) => f === 'LICENSE.txt');
    expect(files.sort()).toEqual(['LICENSE.txt', 'body.wav', 'gust-1.wav', 'gust-2.wav', 'pack.json', 'sub.wav']);
  });

  it('never reaches outside the pack folder', () => {
    const manifest = { layers: [{ file: '../../secret.wav' }, { file: '/etc/passwd' }, { file: 'https://x/y.wav' }, { file: 'ok/a.wav' }] };
    expect(packWebFiles(manifest, () => false)).toEqual(['pack.json', 'ok/a.wav']);
  });
});
