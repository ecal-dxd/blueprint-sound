import { describe, expect, it } from 'vitest';
import { demoFromQuery } from '../src/logic/prefs.js';
import { packWebFiles } from '../build/starter-pack.js';

describe('page address', () => {
  it('starts on the demo body with ?demo', () => {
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
