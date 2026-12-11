/**
 * T08: the static side of `blueprint-sound serve`: files and MIME types,
 * no-store, ranges for iPhone audio, folders, traversal, /blueprint-sound/, /qr.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { request } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, type ServeHandle } from '../src/node/server.js';
import { mimeType } from '../src/node/mime.js';
import { parseRange, resolveInside } from '../src/node/static-files.js';

let base: string;
let root: string;
let toolkit: string;
let serve: ServeHandle;
let bare: ServeHandle;
let player: ServeHandle;
let origin: string;
const notFound: string[] = [];

/** A raw request, so paths reach the server exactly as written (fetch would clean them). */
function raw(path: string, method = 'GET', headers: Record<string, string> = {}, port = serve.port) {
  return new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'bs-serve-'));
  root = join(base, 'site');
  toolkit = join(base, 'dist');
  mkdirSync(join(root, 'sounds'), { recursive: true });
  mkdirSync(join(root, 'sketches', 'one'), { recursive: true });
  mkdirSync(join(root, '.git'), { recursive: true });
  mkdirSync(join(toolkit, 'packs', 'drone-starter'), { recursive: true });
  writeFileSync(join(base, 'secret.txt'), 'top secret');
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>home</title>');
  writeFileSync(join(root, 'app.js'), 'console.log(1)');
  writeFileSync(join(root, 'mod.mjs'), 'export {}');
  writeFileSync(join(root, 'style.css'), 'body{}');
  writeFileSync(join(root, 'scene.json'), '{}');
  writeFileSync(join(root, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(join(root, 'icon.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(join(root, 'app.webmanifest'), '{}');
  writeFileSync(join(root, 'sounds', 'breath.wav'), Buffer.alloc(1000, 1));
  writeFileSync(join(root, 'sounds', 'beat.mp3'), Buffer.from('0123456789'));
  writeFileSync(join(root, 'sketches', 'one', 'sketch.js'), '//');
  writeFileSync(join(root, 'sketches', 'notes.txt'), 'notes');
  writeFileSync(join(root, 'sketches', '.env'), 'KEY=1');
  writeFileSync(join(root, '.env'), 'KEY=1');
  writeFileSync(join(root, '.git', 'config'), '[core]');
  writeFileSync(join(toolkit, 'blueprint-sound.iife.js'), 'var BlueprintSound={}');
  writeFileSync(join(toolkit, 'packs', 'drone-starter', 'pack.json'), '{"licence":"CC0"}');
  mkdirSync(join(toolkit, 'packs', 'my-pack'), { recursive: true });
  writeFileSync(join(toolkit, 'packs', 'my-pack', 'pack.json'), '{"own":false}');
  mkdirSync(join(root, 'packs', 'my-pack'), { recursive: true });
  writeFileSync(join(root, 'packs', 'my-pack', 'pack.json'), '{"own":true}');
  mkdirSync(join(base, 'no-packs'));
  writeFileSync(join(base, 'no-packs', 'index.html'), '<!doctype html><title>no packs</title>');

  serve = await startServer({
    folder: root,
    toolkitDir: toolkit,
    port: 0,
    host: '127.0.0.1',
    simdata: new URL('ws://127.0.0.1:9'),
    addresses: () => [
      { address: '192.168.1.23', name: 'en0', likely: true },
      { address: '172.17.0.1', name: 'docker0', likely: false },
    ],
    simdataState: () => ({ running: false, reason: 'not-running' }),
    hooks: { notFound: (p) => notFound.push(p) },
  });
  origin = `http://127.0.0.1:${serve.port}`;
  bare = await startServer({ folder: root, toolkitDir: null, port: 0, host: '127.0.0.1', simdata: new URL('ws://127.0.0.1:9') });
  player = await startServer({ folder: join(base, 'no-packs'), toolkitDir: toolkit, port: 0, host: '127.0.0.1', simdata: new URL('ws://127.0.0.1:9') });
});

afterAll(async () => {
  await serve?.close();
  await bare?.close();
  await player?.close();
  rmSync(base, { recursive: true, force: true });
});

describe('serve: files', () => {
  it('serves index.html at / with no-store', async () => {
    const res = await fetch(origin + '/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.text()).toContain('<title>home</title>');
  });

  it.each([
    ['/app.js', 'text/javascript; charset=utf-8'],
    ['/mod.mjs', 'text/javascript; charset=utf-8'],
    ['/style.css', 'text/css; charset=utf-8'],
    ['/scene.json', 'application/json; charset=utf-8'],
    ['/icon.svg', 'image/svg+xml; charset=utf-8'],
    ['/icon.png', 'image/png'],
    ['/app.webmanifest', 'application/manifest+json; charset=utf-8'],
    ['/sounds/breath.wav', 'audio/wav'],
    ['/sounds/beat.mp3', 'audio/mpeg'],
    ['/sketches/notes.txt', 'text/plain; charset=utf-8'],
  ])('%s is served as %s', async (path, type) => {
    const res = await fetch(origin + path);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(type);
    expect(res.headers.get('cache-control')).toBe('no-store');
    await res.arrayBuffer();
  });

  it('knows the MIME types phones are strict about', () => {
    expect(mimeType('a.HTML')).toBe('text/html; charset=utf-8');
    expect(mimeType('a.mjs')).toBe('text/javascript; charset=utf-8');
    expect(mimeType('a.woff2')).toBe('font/woff2');
    expect(mimeType('a.m4a')).toBe('audio/mp4');
    expect(mimeType('Makefile')).toBe('application/octet-stream');
  });

  it('answers HEAD without a body', async () => {
    const res = await raw('/sounds/breath.wav', 'HEAD');
    expect(res.status).toBe(200);
    expect(res.headers['content-length']).toBe('1000');
    expect(res.body).toBe('');
  });

  it('serves byte ranges (iPhone Safari asks for audio this way)', async () => {
    const res = await fetch(origin + '/sounds/beat.mp3', { headers: { Range: 'bytes=2-5' } });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(await res.text()).toBe('2345');

    const probe = await fetch(origin + '/sounds/beat.mp3', { headers: { Range: 'bytes=0-1' } });
    expect(probe.status).toBe(206);
    expect(await probe.text()).toBe('01');

    const tail = await fetch(origin + '/sounds/beat.mp3', { headers: { Range: 'bytes=-3' } });
    expect(await tail.text()).toBe('789');

    const outside = await fetch(origin + '/sounds/beat.mp3', { headers: { Range: 'bytes=50-60' } });
    expect(outside.status).toBe(416);
    expect(outside.headers.get('content-range')).toBe('bytes */10');
    await outside.arrayBuffer();
  });

  it('parses ranges', () => {
    expect(parseRange(undefined, 10)).toBeNull();
    expect(parseRange('bytes=0-', 10)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=4-100', 10)).toEqual({ start: 4, end: 9 });
    expect(parseRange('bytes=-20', 10)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=0-1,4-5', 10)).toBeNull();
    expect(parseRange('bytes=5-2', 10)).toBe('unsatisfiable');
    expect(parseRange('bytes=-0', 10)).toBe('unsatisfiable');
  });

  it('refuses other methods', async () => {
    const res = await raw('/', 'POST');
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('GET, HEAD');
  });

  it('tells the terminal about missing files', async () => {
    const res = await raw('/missing.js');
    expect(res.status).toBe(404);
    expect(notFound).toContain('/missing.js');
  });
});

describe('serve: folders', () => {
  it('adds the trailing slash to a folder, keeping the query', async () => {
    const res = await raw('/sketches/one?x=1');
    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('/sketches/one/?x=1');
  });

  it('never redirects to another site', async () => {
    const res = await raw('//sketches');
    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('/sketches/');
  });

  it('lists a folder without index.html, without hidden files', async () => {
    const res = await raw('/sketches/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.body).toContain('href="one/"');
    expect(res.body).toContain('href="notes.txt"');
    expect(res.body).not.toContain('.env');
  });
});

describe('serve: nothing outside the folder', () => {
  it.each([
    '/../secret.txt',
    '/..%2fsecret.txt',
    '/%2e%2e/secret.txt',
    '/%2e%2e%2fsecret.txt',
    '/sounds/..%2f..%2fsecret.txt',
    '/..%5csecret.txt',
    '/sounds/%2e%2e/%2e%2e/secret.txt',
    '/%00secret.txt',
  ])('blocks %s', async (path) => {
    const res = await raw(path);
    expect(res.status).not.toBe(200);
    expect(res.body).not.toContain('top secret');
  });

  it('never serves hidden files such as .env or .git', async () => {
    for (const path of ['/.env', '/.git/config', '/sketches/.env', '/%2eenv']) {
      const res = await raw(path);
      expect(res.status).toBe(404);
      expect(res.body).not.toContain('KEY=1');
      expect(res.body).not.toContain('[core]');
    }
  });

  it('resolves paths only inside the root', () => {
    expect(resolveInside(root, '/sounds/beat.mp3')).toBe(join(root, 'sounds', 'beat.mp3'));
    expect(resolveInside(root, '/')).toBe(root);
    expect(resolveInside(root, '/../x')).toBeNull();
    expect(resolveInside(root, '/a\\..\\..\\x')).toBeNull();
    expect(resolveInside(root, '/.well-known/x')).toBe(join(root, '.well-known', 'x'));
  });
});

describe('serve: the toolkit at /blueprint-sound/', () => {
  it('serves the CDN script and packs from the package', async () => {
    const res = await fetch(origin + '/blueprint-sound/blueprint-sound.iife.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(await res.text()).toContain('BlueprintSound');
    const pack = await fetch(origin + '/blueprint-sound/packs/drone-starter/pack.json');
    expect(await pack.json()).toEqual({ licence: 'CC0' });
  });

  it('redirects /blueprint-sound to /blueprint-sound/', async () => {
    const res = await raw('/blueprint-sound');
    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('/blueprint-sound/');
  });

  it('keeps traversal blocked inside the toolkit too', async () => {
    const res = await raw('/blueprint-sound/..%2fsecret.txt');
    expect(res.body).not.toContain('top secret');
    const site = await raw('/blueprint-sound/../site/index.html');
    expect(site.status).not.toBe(200);
  });

  it('says how to build when the package is not built', async () => {
    const res = await raw('/blueprint-sound/blueprint-sound.iife.js', 'GET', {}, bare.port);
    expect(res.status).toBe(404);
    expect(res.body).toContain('npm run build');
  });
});

describe('serve: /packs/ from the package', () => {
  it('answers /packs/drone-starter/pack.json for a folder without packs/', async () => {
    const res = await fetch(`http://127.0.0.1:${player.port}/packs/drone-starter/pack.json`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ licence: 'CC0' });
  });

  it("uses the folder's own packs/ first, file by file", async () => {
    expect(await (await fetch(origin + '/packs/my-pack/pack.json')).json()).toEqual({ own: true });
    expect(await (await fetch(origin + '/packs/drone-starter/pack.json')).json()).toEqual({ licence: 'CC0' });
  });

  it('adds the trailing slash to a pack folder', async () => {
    const res = await raw('/packs/drone-starter', 'GET', {}, player.port);
    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('/packs/drone-starter/');
  });

  it('keeps traversal blocked and reports missing packs', async () => {
    for (const path of ['/packs/..%2fblueprint-sound.iife.js', '/packs/%2e%2e/blueprint-sound.iife.js', '/packs/../../secret.txt']) {
      const res = await raw(path, 'GET', {}, player.port);
      expect(res.status).not.toBe(200);
      expect(res.body).not.toContain('BlueprintSound');
      expect(res.body).not.toContain('top secret');
    }
    const missing = await raw('/packs/nope/pack.json');
    expect(missing.status).toBe(404);
    expect(notFound).toContain('/packs/nope/pack.json');
  });

  it('has no fallback when the package is not built', async () => {
    const res = await raw('/packs/drone-starter/pack.json', 'GET', {}, bare.port);
    expect(res.status).toBe(404);
  });
});

describe('serve: /qr and /simdata', () => {
  it('/qr shows a QR code for each likely address', async () => {
    const res = await fetch(origin + '/qr');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const html = await res.text();
    expect(html).toContain('<svg');
    expect(html).toContain(`http://192.168.1.23:${serve.port}`);
    expect(html).not.toContain('172.17.0.1'); // Docker: phones can't use it
    expect(html).toContain('SimData is not running');
    expect(html).toContain('classroom router');
  });

  it('/qr?path= points the code at a page inside the folder', async () => {
    const html = await (await fetch(origin + '/qr?path=/sketches/one/')).text();
    expect(html).toContain(`http://192.168.1.23:${serve.port}/sketches/one/`);
    const other = await (await fetch(origin + '/qr?path=//evil.example')).text();
    expect(other).not.toContain('evil.example');
  });

  it('/simdata over plain http explains itself', async () => {
    const res = await raw('/simdata');
    expect(res.status).toBe(426);
    expect(res.body).toContain('WebSocket');
  });
});
