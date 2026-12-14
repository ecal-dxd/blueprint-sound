/**
 * `GET /simdata/api/playlists` on `npx blueprint-sound serve`: SimData's own
 * list of playlists (`GET /api/playlists`, docs/simdata-protocol.md §2),
 * fetched by the laptop for phones, which reach SimData only through serve.
 * Read only: nothing else of SimData's http API passes through.
 */
import { get as httpGet, type IncomingMessage } from 'node:http';
import { get as httpsGet } from 'node:https';

/** The http(s) URL of SimData's playlist list that goes with its WebSocket URL. */
export function simDataPlaylistsUrl(ws: URL): URL {
  const u = new URL(ws.href);
  u.protocol = ws.protocol === 'wss:' ? 'https:' : 'http:';
  u.pathname = '/api/playlists';
  u.search = '';
  u.hash = '';
  return u;
}

/** Asks SimData for its playlists. Resolves with the status and the JSON text to pass on; never throws. */
export function fetchSimDataPlaylists(ws: URL, timeoutMs = 3000): Promise<{ status: number; body: string }> {
  const url = simDataPlaylistsUrl(ws);
  const get = url.protocol === 'https:' ? httpsGet : httpGet;
  return new Promise((resolve) => {
    let done = false;
    const finish = (status: number, body: string) => {
      if (!done) {
        done = true;
        resolve({ status, body });
      }
    };
    const unreachable = () => finish(502, JSON.stringify({ error: "Can't reach SimData." }));
    const req = get(url, { agent: false, timeout: timeoutMs, headers: { Accept: 'application/json' } }, (res: IncomingMessage) => {
      let body = '';
      let tooBig = false;
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        if (body.length > 2_000_000) tooBig = true;
        else body += chunk;
      });
      res.on('end', () => {
        if (tooBig || res.statusCode !== 200) return finish(502, JSON.stringify({ error: "SimData's answer can't be used." }));
        try {
          JSON.parse(body);
        } catch {
          return finish(502, JSON.stringify({ error: "SimData's answer is not JSON." }));
        }
        finish(200, body);
      });
      res.on('error', unreachable);
    });
    req.on('timeout', () => {
      req.destroy();
      unreachable();
    });
    req.on('error', unreachable);
  });
}
