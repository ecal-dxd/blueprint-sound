/**
 * T08: the `blueprint-sound serve` command: arguments, addresses, QR codes,
 * plain messages, and a full run of bin/blueprint-sound.js stopped with Ctrl+C.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { NetworkInterfaceInfo } from 'node:os';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, parseServeArgs, parseSimDataUrl, simDataMessage, type CliEnv } from '../src/node/cli.js';
import { lanAddresses, urlFor } from '../src/node/network.js';
import { qrMatrix, qrSvg, qrTerminal } from '../src/node/qr.js';
import type { ServeHandle } from '../src/node/server.js';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
let base: string;
let site: string;
let emptyPackage: string;
let builtPackage: string;

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'bs-cli-'));
  site = join(base, 'my-project');
  mkdirSync(site);
  writeFileSync(join(site, 'index.html'), '<!doctype html><title>mine</title>');
  emptyPackage = join(base, 'pkg-empty');
  mkdirSync(emptyPackage);
  writeFileSync(join(emptyPackage, 'package.json'), '{"version":"1.2.3"}');
  builtPackage = join(base, 'pkg-built');
  mkdirSync(join(builtPackage, 'dist', 'player'), { recursive: true });
  writeFileSync(join(builtPackage, 'dist', 'player', 'index.html'), '<!doctype html><title>Player</title>');
  writeFileSync(join(builtPackage, 'dist', 'blueprint-sound.iife.js'), 'var BlueprintSound={}');
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

/** Runs main() and collects what it prints. */
function run(argv: string[], env: Partial<CliEnv> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = main(argv, {
    packageRoot: emptyPackage,
    cwd: base,
    color: false,
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    addresses: () => [{ address: '192.168.1.23', name: 'en0', likely: true }],
    ...env,
  });
  return { out, err, code };
}

const iface = (address: string, family: 'IPv4' | 'IPv6' = 'IPv4', internal = false): NetworkInterfaceInfo =>
  ({ address, family, internal, netmask: '255.255.255.0', mac: '00:00:00:00:00:00', cidr: null }) as NetworkInterfaceInfo;

describe('serve: arguments', () => {
  it('has plain defaults', () => {
    const a = parseServeArgs([]);
    expect(a).toMatchObject({ folder: null, port: null, qr: true, help: false });
    expect(a.simdata.href).toBe('ws://127.0.0.1:8081/');
  });

  it('reads a folder and the options', () => {
    const a = parseServeArgs(['my-project', '--port', '8090', '--simdata', 'ws://10.0.0.5:9000', '--no-qr']);
    expect(a).toMatchObject({ folder: 'my-project', port: 8090, qr: false });
    expect(a.simdata.href).toBe('ws://10.0.0.5:9000/');
    expect(parseServeArgs(['--port=8095']).port).toBe(8095);
  });

  it('accepts SimData addresses the way people type them', () => {
    expect(parseSimDataUrl('192.168.1.5').href).toBe('ws://192.168.1.5:8081/');
    expect(parseSimDataUrl('192.168.1.5:9001').href).toBe('ws://192.168.1.5:9001/');
    expect(parseSimDataUrl('http://127.0.0.1:8081').href).toBe('ws://127.0.0.1:8081/');
    expect(parseSimDataUrl('wss://example.org').href).toBe('wss://example.org:8081/');
    expect(() => parseSimDataUrl('ftp://x')).toThrow(/ws:\/\//);
  });

  it('explains bad arguments in plain words', async () => {
    for (const [argv, message] of [
      [['serve', '--port', 'abc'], '--port needs a number'],
      [['serve', '--port', '70000'], '--port needs a number'],
      [['serve', '--colour'], 'Unknown option --colour'],
      [['serve', 'a', 'b'], 'Give one folder only'],
      [['serve', '--port'], '--port needs a value'],
    ] as const) {
      const r = run([...argv]);
      expect(await r.code).toBe(1);
      expect(r.err.join('\n')).toContain(message);
    }
  });

  it('shows help and the version', async () => {
    const help = run(['serve', '--help']);
    expect(await help.code).toBe(0);
    expect(help.out.join('\n')).toContain('--no-qr');
    expect(help.out.join('\n')).toContain('/blueprint-sound/blueprint-sound.iife.js');
    const usage = run([]);
    expect(await usage.code).toBe(0);
    expect(usage.out.join('\n')).toContain('serve [folder]');
    const version = run(['--version']);
    expect(await version.code).toBe(0);
    expect(version.out).toEqual(['1.2.3']);
    const unknown = run(['play']);
    expect(await unknown.code).toBe(1);
    expect(unknown.err[0]).toContain('Unknown command: play');
  });
});

describe('serve: folders it refuses', () => {
  it('says how to build the Player when it is missing', async () => {
    const r = run(['serve']);
    expect(await r.code).toBe(1);
    expect(r.err.join('\n')).toContain('The Player is not built');
    expect(r.err.join('\n')).toContain('npm run build');
    expect(r.err.join('\n')).toContain('npx blueprint-sound serve my-project');
  });

  it('says when a folder does not exist or is a file', async () => {
    const missing = run(['serve', 'nope']);
    expect(await missing.code).toBe(1);
    expect(missing.err[0]).toContain('Folder not found');
    const file = run(['serve', 'my-project/index.html']);
    expect(await file.code).toBe(1);
    expect(file.err[0]).toContain('is a file');
  });

  it("won't take SimData's own port", async () => {
    const r = run(['serve', 'my-project', '--port', '8081']);
    expect(await r.code).toBe(1);
    expect(r.err[0]).toContain("Port 8081 is SimData's");
  });

  it('says when the chosen port is taken', async () => {
    const busy = createServer();
    await new Promise<void>((res) => busy.listen(0, res));
    const port = (busy.address() as AddressInfo).port;
    const r = run(['serve', 'my-project', '--port', String(port)]);
    expect(await r.code).toBe(1);
    expect(r.err[0]).toContain(`Port ${port} is already in use`);
    expect(r.err[0]).toContain('--port');
    await new Promise<void>((res) => busy.close(() => res()));
  });
});

describe('serve: a full run in process', () => {
  it('serves the Player, prints the addresses and QR code, and stops cleanly', async () => {
    let stop!: () => void;
    let handle!: ServeHandle;
    const results: number[] = [];
    let lines: string[] = [];
    const ready = new Promise<void>((resolve) => {
      const r = run(['serve', '--port', '0', '--simdata', 'ws://127.0.0.1:9'], {
        packageRoot: builtPackage,
        stop: new Promise<void>((s) => (stop = s)),
        checkInterval: 50,
        onReady: (h) => {
          handle = h;
          resolve();
        },
      });
      void r.code.then((c) => results.push(c));
      lines = r.out;
    });
    await ready;

    const page = await fetch(`http://127.0.0.1:${handle.port}/`);
    expect(await page.text()).toContain('<title>Player</title>');
    const text = () => lines.join('\n');
    expect(text()).toContain('Serving      the Player');
    expect(text()).toContain(`Phones       http://192.168.1.23:${handle.port}`);
    expect(text()).toContain(`This laptop  http://localhost:${handle.port}`);
    expect(text()).toContain(`/qr`);
    expect(text()).toContain('▀'); // the QR code
    expect(text()).toContain("Phones can't connect? Your Wi-Fi may block devices: use the classroom router.");
    await expect.poll(text).toContain('SimData is not running: open the SimData app.');

    stop();
    await expect.poll(() => results).toEqual([0]);
    expect(lines.at(-1)).toBe('Stopped.');
    await expect(fetch(`http://127.0.0.1:${handle.port}/`)).rejects.toThrow();
  });

  it('serves a folder with --no-qr, and notes the offline toolkit', async () => {
    let stop!: () => void;
    let port = 0;
    const r = run(['serve', 'my-project', '--port', '0', '--no-qr', '--simdata', 'ws://127.0.0.1:9'], {
      packageRoot: builtPackage,
      stop: new Promise<void>((s) => (stop = s)),
      onReady: (h) => {
        port = h.port;
      },
    });
    await expect.poll(() => port).toBeGreaterThan(0);
    expect(r.out.join('\n')).toContain('Serving      my-project');
    expect(r.out.join('\n')).toContain('Toolkit      /blueprint-sound/blueprint-sound.iife.js');
    expect(r.out.join('\n')).not.toContain('▀');
    expect(await (await fetch(`http://127.0.0.1:${port}/blueprint-sound/blueprint-sound.iife.js`)).text()).toContain('BlueprintSound');
    stop();
    expect(await r.code).toBe(0);
  });

  it('tells phones when the laptop has no network', async () => {
    let stop!: () => void;
    let ready = false;
    const r = run(['serve', 'my-project', '--port', '0', '--simdata', 'ws://127.0.0.1:9'], {
      packageRoot: builtPackage,
      addresses: () => [],
      stop: new Promise<void>((s) => (stop = s)),
      onReady: () => (ready = true),
    });
    await expect.poll(() => ready).toBe(true);
    expect(r.out.join('\n')).toContain('No network yet: connect this laptop to the Wi-Fi or the classroom router.');
    stop();
    expect(await r.code).toBe(0);
  });
});

describe('serve: network addresses', () => {
  it('puts the Wi-Fi first and leaves out loopback, link-local and IPv6', () => {
    const list = lanAddresses({
      lo0: [iface('127.0.0.1', 'IPv4', true)],
      docker0: [iface('172.17.0.1')],
      utun3: [iface('100.101.102.103')],
      bridge100: [iface('192.168.2.1')],
      en5: [iface('169.254.10.10')],
      en0: [iface('fe80::1', 'IPv6'), iface('192.168.1.23')],
    });
    expect(list.map((a) => a.address)).toEqual(['192.168.1.23', '172.17.0.1', '192.168.2.1', '100.101.102.103']);
    expect(list[0]).toEqual({ address: '192.168.1.23', name: 'en0', likely: true });
    expect(list.slice(1).every((a) => !a.likely)).toBe(true);
  });

  it('knows Windows names', () => {
    const list = lanAddresses({
      'vEthernet (WSL)': [iface('172.20.96.1')],
      'Wi-Fi': [iface('10.0.0.12')],
      'Local Area Connection* 2': [iface('192.168.137.1')],
    });
    expect(list[0]?.address).toBe('10.0.0.12');
    expect(list.find((a) => a.name === 'vEthernet (WSL)')?.likely).toBe(false);
    expect(list.find((a) => a.name === 'Local Area Connection* 2')?.likely).toBe(true);
  });

  it('builds the phone URL', () => {
    expect(urlFor('192.168.1.23', 8080)).toBe('http://192.168.1.23:8080');
    expect(urlFor('192.168.1.23', 8080, '/')).toBe('http://192.168.1.23:8080');
    expect(urlFor('192.168.1.23', 8080, '/sketch/')).toBe('http://192.168.1.23:8080/sketch/');
  });
});

describe('serve: QR codes', () => {
  const url = 'http://192.168.1.23:8080';

  it('encodes a square code with finder patterns in three corners', () => {
    const m = qrMatrix(url);
    const n = m.length;
    expect(n).toBeGreaterThanOrEqual(21);
    expect(m.every((row) => row.length === n)).toBe(true);
    for (const [x, y] of [
      [0, 0],
      [n - 7, 0],
      [0, n - 7],
    ] as const) {
      expect(m[y]![x]).toBe(true);
      expect(m[y + 1]![x + 1]).toBe(false);
      expect(m[y + 3]![x + 3]).toBe(true);
    }
  });

  it('draws two rows per terminal line, black on white when colours are on', () => {
    const n = qrMatrix(url).length + 4;
    const coloured = qrTerminal(url).split('\n');
    expect(coloured).toHaveLength(Math.ceil(n / 2));
    expect(coloured[0]).toContain('\x1b[30;107m');
    const plain = qrTerminal(url, { color: false }).split('\n');
    expect(plain.join('')).not.toContain('\x1b');
    expect(plain[1]!.trimEnd().length).toBeLessThanOrEqual(n + 2);
  });

  it('draws an SVG with a white quiet zone', () => {
    const svg = qrSvg(url, { title: 'QR code' });
    const size = qrMatrix(url).length + 8;
    expect(svg).toContain(`viewBox="0 0 ${size} ${size}"`);
    expect(svg).toContain('<title>QR code</title>');
    expect(svg).toContain('fill="#fff"');
  });
});

describe('serve: SimData messages', () => {
  const local = new URL('ws://127.0.0.1:8081');
  const running = { running: true, paused: false, fake: false, clients: 1 } as const;
  const paused = { ...running, paused: true } as const;
  const down = { running: false, reason: 'not-running' } as const;

  it('uses plain words', () => {
    expect(simDataMessage(down, null, local)).toBe('SimData is not running: open the SimData app.');
    expect(simDataMessage(running, null, local)).toBe('SimData is running (ws://127.0.0.1:8081).');
    expect(simDataMessage({ ...running, fake: true }, null, local)).toBe('Fake SimData is running (ws://127.0.0.1:8081).');
    expect(simDataMessage(paused, running, local)).toBe('SimData is paused.');
    expect(simDataMessage(running, paused, local)).toBe('SimData is playing again.');
    expect(simDataMessage(down, running, local)).toBe('SimData stopped: open the SimData app again.');
    expect(simDataMessage(running, down, local)).toBe('SimData is running (ws://127.0.0.1:8081).');
    expect(simDataMessage({ running: false, reason: 'not-simdata' }, null, local)).toBe(
      'Something else is using 127.0.0.1:8081, not SimData. Close it, then open SimData.',
    );
    expect(simDataMessage(down, null, new URL('ws://10.0.0.5:8081'))).toBe('SimData is not running at ws://10.0.0.5:8081: open it on that computer.');
  });
});

describe('serve: bin/blueprint-sound.js', () => {
  it('starts from the command line and stops on Ctrl+C', async () => {
    const child = spawn(process.execPath, [join(packageDir, 'bin', 'blueprint-sound.js'), 'serve', site, '--port', '0', '--no-qr', '--simdata', 'ws://127.0.0.1:9'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (out += d.toString()));
    const exited = new Promise<number | null>((r) => child.once('exit', (code) => r(code)));

    await expect.poll(() => /localhost:(\d+)/.exec(out)?.[1], { timeout: 15_000 }).toBeTruthy();
    const port = /localhost:(\d+)/.exec(out)![1];
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toContain('<title>mine</title>');

    child.kill('SIGINT');
    expect(await exited).toBe(0);
    expect(out).toContain('Stopped.');
  }, 20_000);
});
