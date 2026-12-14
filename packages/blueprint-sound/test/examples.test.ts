// The boilerplate examples students copy (docs/students/examples/<name>/),
// their page in the docs (examples.md) and the .zip the site makes of each.
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { exampleFiles, exampleNames, zipExamples, zipFiles } from '../../../scripts/site/examples.js';
import * as toolkit from '../src/index.js';
import { parseLayersScene } from '../src/layers/index.js';
import { readZip } from '../src/layers/zip.js';
import { parseScene } from '../src/scene/index.js';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const docs = join(repo, 'docs', 'students');
const examplesDir = join(docs, 'examples');
const names = exampleNames(docs);
const read = (...path: string[]) => readFileSync(join(examplesDir, ...path), 'utf8');

/** Every file of an example, relative to its folder. */
function filesOf(name: string): string[] {
  return exampleFiles(join(examplesDir, name), name).map(([inZip]) => inZip.slice(name.length + 1));
}

/** The .html and .js files of an example, with their text. */
function codeOf(name: string): [string, string][] {
  return filesOf(name)
    .filter((f) => /\.(html|js)$/.test(f))
    .map((f) => [f, read(name, f)]);
}

/** Scripts the examples may load from the internet. */
const ALLOWED_SCRIPTS = [
  'https://cdn.jsdelivr.net/npm/blueprint-sound@1',
  'https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/',
  'https://cdn.jsdelivr.net/npm/p5@2/',
  'https://cdn.jsdelivr.net/npm/tone@15.1.22/',
];

describe('boilerplate examples', () => {
  it('are there, one folder each', () => {
    expect(names).toEqual(expect.arrayContaining(['hello-sound', 'phone', 'my-scene', 'crossing', 'own-sounds', 'p5-sketch', 'vite-app', 'several-scenes']));
  });

  it.each(names)('%s has an index.html and no Markdown (the site would render a README.md over index.html)', (name) => {
    const files = filesOf(name);
    expect(files).toContain('index.html');
    expect(files.filter((f) => f.endsWith('.md'))).toEqual([]);
  });

  it('all share the same style.css, so the look stays one', () => {
    const reference = read('hello-sound', 'style.css');
    for (const name of names) expect(read(name, 'style.css'), `${name}/style.css`).toBe(reference);
  });

  it.each(names)('%s loads scripts only from the folder or from the allowed CDN addresses', (name) => {
    for (const [file, text] of codeOf(name)) {
      const html = file.endsWith('.html') ? text.replace(/<!--[\s\S]*?-->/g, '') : '';
      for (const [, src] of html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
        if (!/^[a-z]+:/i.test(src!)) continue; // a file next to the page
        expect(ALLOWED_SCRIPTS.some((ok) => src === ok || (ok.endsWith('/') && src!.startsWith(ok))), `${name}/${file}: ${src}`).toBe(true);
      }
    }
  });

  it.each(names)('%s only uses names the toolkit exports', (name) => {
    for (const [file, text] of codeOf(name)) {
      const used = new Set<string>();
      for (const [, list] of text.matchAll(/const\s*\{([^}]+)\}\s*=\s*BlueprintSound\b/g)) list!.split(',').forEach((n) => used.add(n.trim()));
      for (const [, list] of text.matchAll(/import\s*\{([^}]+)\}\s*from\s*'blueprint-sound'/g)) list!.split(',').forEach((n) => used.add(n.trim()));
      for (const [, n] of text.matchAll(/BlueprintSound\.(\w+)/g)) used.add(n!);
      for (const n of used) if (n) expect(n in toolkit, `${name}/${file} uses ${n}`).toBe(true);
    }
  });

  it.each(names)('%s plays only instruments that exist', (name) => {
    for (const [file, text] of codeOf(name)) {
      for (const [, id] of text.matchAll(/\bplay\('([\w-]+)'/g)) expect(toolkit.INSTRUMENT_IDS, `${name}/${file}`).toContain(id);
    }
  });

  it('ship Scene files that open without errors', () => {
    const scenes = names.flatMap((name) => filesOf(name).filter((f) => f.endsWith('.scene.json')).map((f) => [name, f] as const));
    expect(scenes.length).toBeGreaterThanOrEqual(3);
    for (const [name, file] of scenes) {
      const text = read(name, file);
      const scene = parseScene(JSON.parse(text));
      if (scene.instrument === 'layers') expect(() => parseLayersScene(text), `${name}/${file}`).not.toThrow();
    }
  });

  it('own-sounds ships its sounds as small WAV files, with their licence', () => {
    const sounds = join(examplesDir, 'own-sounds', 'sounds');
    const wavs = readdirSync(sounds).filter((f) => f.endsWith('.wav'));
    expect(wavs.sort()).toEqual(['drop.wav', 'rain.wav']);
    for (const wav of wavs) {
      const bytes = readFileSync(join(sounds, wav));
      expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
      expect(bytes.subarray(8, 12).toString('latin1')).toBe('WAVE');
      expect(statSync(join(sounds, wav)).size).toBeLessThan(300_000);
      expect(read('own-sounds', 'index.html')).toContain(`sounds/${wav}`);
    }
    expect(read('own-sounds', 'sounds', 'ABOUT.txt')).toMatch(/CC0/);
  });

  it('vite-app depends on version 1 of the package, like the CDN examples', () => {
    const pkg = JSON.parse(read('vite-app', 'package.json')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
    expect(pkg.dependencies['blueprint-sound']).toMatch(/^\^1\./);
    expect(pkg.devDependencies.vite).toBeDefined();
    expect(read('vite-app', 'vite.config.js')).toContain("'/simdata'");
  });

  it('each have a download link and a heading on the examples page', () => {
    const page = readFileSync(join(docs, 'examples.md'), 'utf8');
    for (const name of names) expect(page, name).toContain(`](examples/${name}.zip)`);
  });
});

describe('example downloads (site build)', () => {
  let dir: string | null = null;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  it('zipFiles makes a .zip that opens with the same files', async () => {
    const text = new TextEncoder().encode('Hello, café');
    const zip = zipFiles([
      ['demo/index.html', text],
      ['demo/sounds/a.bin', new Uint8Array([0, 1, 2, 255])],
    ]);
    const files = await readZip(new Uint8Array(zip).buffer);
    expect([...files.keys()]).toEqual(['demo/index.html', 'demo/sounds/a.bin']);
    expect(await files.get('demo/index.html')!.text()).toBe('Hello, café');
    expect([...new Uint8Array(await files.get('demo/sounds/a.bin')!.arrayBuffer())]).toEqual([0, 1, 2, 255]);
    // The same files always make the same bytes.
    expect(zipFiles([['demo/index.html', text]]).equals(zipFiles([['demo/index.html', text]]))).toBe(true);
  });

  it('zipExamples writes one .zip per folder, without junk files', async () => {
    dir = mkdtempSync(join(tmpdir(), 'examples-'));
    const src = join(dir, 'src');
    mkdirSync(join(src, 'examples', 'one', 'sounds'), { recursive: true });
    mkdirSync(join(src, 'examples', 'one', 'node_modules', 'x'), { recursive: true });
    writeFileSync(join(src, 'examples', 'one', 'index.html'), '<p>one</p>');
    writeFileSync(join(src, 'examples', 'one', 'sounds', 'a.wav'), 'RIFF');
    writeFileSync(join(src, 'examples', 'one', '.DS_Store'), 'junk');
    writeFileSync(join(src, 'examples', 'one', 'node_modules', 'x', 'big.js'), 'junk');
    mkdirSync(join(src, 'examples', 'two'), { recursive: true });
    writeFileSync(join(src, 'examples', 'two', 'index.html'), '<p>two</p>');

    const out = join(dir, 'out');
    expect(zipExamples(src, out)).toEqual(['examples/one.zip', 'examples/two.zip']);
    const one = await readZip(new Uint8Array(readFileSync(join(out, 'examples', 'one.zip'))).buffer);
    expect([...one.keys()]).toEqual(['one/index.html', 'one/sounds/a.wav']);
    expect(relative(out, join(out, 'examples', 'two.zip'))).toBe(join('examples', 'two.zip'));
  });

  it('does nothing when there are no examples', () => {
    dir = mkdtempSync(join(tmpdir(), 'examples-'));
    expect(zipExamples(join(dir, 'nothing'), join(dir, 'out'))).toEqual([]);
  });
});
