/**
 * T08: the /simdata WebSocket proxy and the SimData status check, against an
 * in-process fake SimData (SimDataSimulator + ws), like `npm run fake-simdata`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { SimDataSimulator } from '../src/fake/simulator.js';
import type { SimDataCommand, SimDataMessage } from '../src/contracts.js';
import { startServer, type ServeHandle } from '../src/node/server.js';
import { checkSimData, statusUrl, watchSimData, type SimDataState } from '../src/node/simdata-status.js';

interface FakeSimData {
  url: URL;
  wss: WebSocketServer;
  http: Server;
  close(): Promise<void>;
}

/** A small SimData: /status, SIMDATA_INIT on connect, frames at 30 Hz, commands. */
async function fakeSimData(opts: { silent?: boolean } = {}): Promise<FakeSimData> {
  const sim = new SimDataSimulator({ preset: 'baseline', seed: 7 });
  const http = createServer((req, res) => {
    if (req.url === '/status') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ status: 'ok', wsPort: 0, fake: true, clientsCount: wss.clients.size, isPaused: sim.paused, speed: 1 }));
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  const wss = new WebSocketServer({ server: http });
  const broadcast = (m: unknown) => {
    for (const c of wss.clients) if (c.readyState === WebSocket.OPEN) c.send(JSON.stringify(m));
  };
  wss.on('connection', (ws) => {
    if (opts.silent) return;
    ws.send(JSON.stringify(sim.init()));
    ws.on('message', (raw) => {
      const reply = sim.command(JSON.parse(String(raw)) as SimDataCommand);
      if (reply) broadcast(reply);
    });
  });
  let t = 0;
  const timer = setInterval(() => {
    if (!opts.silent) broadcast(sim.tick(1 / 30, (t += 33)));
  }, 33);
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  const port = (http.address() as AddressInfo).port;
  return {
    url: new URL(`ws://127.0.0.1:${port}`),
    wss,
    http,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(timer);
        for (const c of wss.clients) c.terminate();
        wss.close();
        http.close(() => resolve());
        http.closeAllConnections();
      }),
  };
}

/** A port nothing listens on. */
async function closedPort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const port = (s.address() as AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

const until = async (check: () => boolean, ms = 2000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** Opens a client and collects its messages. */
function client(port: number, path = '/simdata') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  const messages: SimDataMessage[] = [];
  ws.on('message', (d) => messages.push(JSON.parse(String(d)) as SimDataMessage));
  const opened = new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  const closed = new Promise<{ code: number }>((resolve) => ws.once('close', (code) => resolve({ code })));
  return { ws, messages, opened, closed };
}

let folder: string;
let fake: FakeSimData;
let serve: ServeHandle;
const events: string[] = [];

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'bs-proxy-'));
  writeFileSync(join(folder, 'index.html'), '<!doctype html>');
  fake = await fakeSimData();
  serve = await startServer({
    folder,
    port: 0,
    host: '127.0.0.1',
    simdata: fake.url,
    hooks: {
      opened: (ip, n) => events.push(`open ${ip} ${n}`),
      closed: (ip, n) => events.push(`close ${ip} ${n}`),
      failed: (ip, reason) => events.push(`fail ${ip} ${reason}`),
    },
  });
});

afterAll(async () => {
  await serve?.close();
  await fake?.close();
  rmSync(folder, { recursive: true, force: true });
});

afterEach(() => {
  events.length = 0;
});

describe('serve: /simdata proxy', () => {
  it('passes SIMDATA_INIT and 30 Hz frames through untouched', async () => {
    const c = client(serve.port);
    await c.opened;
    await until(() => c.messages.length >= 6);
    const [init, ...frames] = c.messages;
    expect(init).toMatchObject({ type: 'SIMDATA_INIT' });
    for (const f of frames) expect(f).toHaveProperty('biometrics.hrv.bpm');
    c.ws.close();
    await c.closed;
  });

  it('carries control commands to SimData and its replies back', async () => {
    const c = client(serve.port);
    await c.opened;
    c.ws.send(JSON.stringify({ type: 'SET_PAUSED', paused: true }));
    await until(() => c.messages.some((m) => 'type' in m && m.type === 'CONTROL_STATE'));
    expect(c.messages.find((m) => 'type' in m && m.type === 'CONTROL_STATE')).toEqual({ type: 'CONTROL_STATE', isPaused: true, speed: 1 });
    c.ws.send(JSON.stringify({ type: 'SET_PAUSED', paused: false }));
    c.ws.close();
    await c.closed;
  });

  it('opens one SimData connection per client, and closes it with the client', async () => {
    const a = client(serve.port);
    const b = client(serve.port);
    const c = client(serve.port);
    await Promise.all([a.opened, b.opened, c.opened]);
    await until(() => fake.wss.clients.size === 3);
    expect(serve.proxy.count).toBe(3);
    expect(events.filter((e) => e.startsWith('open 127.0.0.1')).length).toBe(3);

    a.ws.close(1000);
    expect((await a.closed).code).toBe(1000);
    await until(() => fake.wss.clients.size === 2);
    await until(() => serve.proxy.count === 2);
    expect(events).toContain('close 127.0.0.1 2');

    b.ws.terminate(); // a phone that vanishes without a close frame
    await until(() => fake.wss.clients.size === 1);

    c.ws.close();
    await c.closed;
    await until(() => fake.wss.clients.size === 0 && serve.proxy.count === 0);
  });

  it('closes the phone side cleanly when SimData closes', async () => {
    const c = client(serve.port);
    await c.opened;
    await until(() => fake.wss.clients.size === 1);
    for (const s of fake.wss.clients) s.close(1001, 'SimData quit');
    expect((await c.closed).code).toBe(1001);
    await until(() => serve.proxy.count === 0);
  });

  it('refuses WebSocket connections on other paths', async () => {
    const c = client(serve.port, '/other');
    await expect(c.opened).rejects.toThrow(/404/);
  });

  it('answers 502 when SimData is not running, and says so', async () => {
    const down = await startServer({
      folder,
      port: 0,
      host: '127.0.0.1',
      simdata: new URL(`ws://127.0.0.1:${await closedPort()}`),
      hooks: { failed: (ip, reason) => events.push(`fail ${ip} ${reason}`) },
    });
    const c = client(down.port);
    await expect(c.opened).rejects.toThrow(/502/);
    expect(events).toContain('fail 127.0.0.1 SimData is not running: open the SimData app');
    expect(down.proxy.count).toBe(0);
    await down.close();
  });

  it('drops a connection that stays silent (a phone that went away)', async () => {
    const silent = await fakeSimData({ silent: true });
    const quiet = await startServer({ folder, port: 0, host: '127.0.0.1', simdata: silent.url, idleTimeout: 200 });
    const c = client(quiet.port);
    await c.opened;
    await c.closed;
    await until(() => quiet.proxy.count === 0);
    await quiet.close();
    await silent.close();
  });

  it('closes every connection on Ctrl+C', async () => {
    const other = await startServer({ folder, port: 0, host: '127.0.0.1', simdata: fake.url });
    const c = client(other.port);
    await c.opened;
    await other.close();
    await c.closed;
    await until(() => fake.wss.clients.size === 0);
  });
});

describe('serve: SimData status', () => {
  it('finds a running SimData', async () => {
    expect(await checkSimData(fake.url)).toEqual({ running: true, paused: false, fake: true, clients: expect.any(Number) });
  });

  it('says when SimData is not running', async () => {
    expect(await checkSimData(new URL(`ws://127.0.0.1:${await closedPort()}`))).toEqual({ running: false, reason: 'not-running' });
  });

  it('says when something else answers on the port', async () => {
    const other = createServer((_req, res) => {
      res.statusCode = 404;
      res.end('nope');
    });
    await new Promise<void>((r) => other.listen(0, '127.0.0.1', r));
    const port = (other.address() as AddressInfo).port;
    expect(await checkSimData(new URL(`ws://127.0.0.1:${port}`))).toEqual({ running: false, reason: 'not-simdata' });
    await new Promise<void>((r) => other.close(() => r()));
  });

  it('builds the /status address from the WebSocket address', () => {
    expect(statusUrl(new URL('ws://127.0.0.1:8081')).href).toBe('http://127.0.0.1:8081/status');
    expect(statusUrl(new URL('wss://simdata.local/live?x=1')).href).toBe('https://simdata.local/status');
  });

  it('reports changes only: running, paused, playing again, stopped', async () => {
    const f = await fakeSimData();
    const seen: SimDataState[] = [];
    const w = watchSimData(f.url, (s) => seen.push(s), 50);
    await w.first;
    await new Promise((r) => setTimeout(r, 200));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ running: true, paused: false });

    const control = new WebSocket(f.url);
    await new Promise((r) => control.once('open', r));
    control.send(JSON.stringify({ type: 'SET_PAUSED', paused: true }));
    await until(() => seen.length === 2);
    expect(seen[1]).toMatchObject({ running: true, paused: true });
    control.send(JSON.stringify({ type: 'SET_PAUSED', paused: false }));
    await until(() => seen.length === 3);
    control.close();

    await f.close();
    await until(() => seen.length === 4);
    expect(seen[3]).toEqual({ running: false, reason: 'not-running' });
    w.stop();
  });
});
