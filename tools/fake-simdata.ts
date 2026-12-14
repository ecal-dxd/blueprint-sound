/**
 * A fake SimData server for development: `npm run fake-simdata`.
 * Speaks SimData 1.3.0's WebSocket protocol on ws://0.0.0.0:8081 (or PORT),
 * answers GET /status and GET /api/playlists (the demo body's own playlists),
 * and accepts the same control commands, playlist commands included.
 * Use it when SimData is not running (cloud containers, CI, a train).
 */
import { createServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { SimDataSimulator, type FakeCommand } from '../packages/blueprint-sound/src/fake/simulator.js';
import { DEMO_PLAYLISTS } from '../packages/blueprint-sound/src/fake/playlists.js';
import type { PresetKey } from '../packages/blueprint-sound/src/contracts.js';

const port = Number(process.env.PORT ?? process.env.WS_PORT ?? 8081);
const preset = (process.env.PRESET ?? 'baseline') as PresetKey;
const sim = new SimDataSimulator({ preset, seed: Date.now() % 100000 });

const http = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.url === '/status') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ status: 'ok', wsPort: port, fake: true, clientsCount: wss.clients.size, fps: 30, isPaused: sim.paused, speed: sim.speed }));
    return;
  }
  if (req.url === '/api/playlists') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ playlists: DEMO_PLAYLISTS }));
    return;
  }
  res.statusCode = 404;
  res.end('fake SimData: only /status, /api/playlists and WebSocket\n');
});

const wss = new WebSocketServer({ server: http });
const broadcast = (msg: unknown) => {
  const data = JSON.stringify(msg);
  for (const c of wss.clients) if (c.readyState === 1) c.send(data);
};

wss.on('connection', (ws: WebSocket) => {
  ws.send(JSON.stringify(sim.init()));
  ws.on('message', (raw) => {
    let cmd: FakeCommand;
    try {
      cmd = JSON.parse(String(raw)) as FakeCommand;
    } catch {
      return;
    }
    const reply = sim.command(cmd);
    if (reply) broadcast(reply);
  });
});

let last = Date.now();
setInterval(() => {
  const now = Date.now();
  broadcast(sim.tick((now - last) / 1000, now));
  last = now;
}, 1000 / 30);

http.listen(port, () => {
  console.log(`fake SimData on ws://0.0.0.0:${port} (preset ${preset}). Ctrl+C to stop.`);
});
