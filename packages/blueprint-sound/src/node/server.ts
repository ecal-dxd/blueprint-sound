/**
 * The http server behind `npx blueprint-sound serve` (ticket T08, ADR 0003).
 *
 *   /                  the served folder (the Player by default)
 *   /blueprint-sound/  the package's own dist/: blueprint-sound.iife.js, packs/…
 *   /packs/…           the served folder's packs/, or else the package's dist/packs/
 *   /qr                a page with QR codes for phones
 *   /simdata           WebSocket proxy to SimData (the core finds it on its own)
 *   /simdata/api/playlists  SimData's list of playlists, for phones
 *
 * Plain http on every network interface, so phones on the same Wi-Fi can open
 * it and still get live data (an iPhone blocks ws:// from https pages).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import { lanAddresses, type LanAddress } from './network.js';
import { qrPage } from './qr-page.js';
import { createSimDataProxy, refuse, type ProxyHooks, type SimDataProxy } from './simdata-proxy.js';
import { fetchSimDataPlaylists } from './simdata-playlists.js';
import type { SimDataState } from './simdata-status.js';
import { existsInside, NO_STORE, sendHtml, sendText, serveStatic } from './static-files.js';

/** Where the package's dist/ is served, for pages that load the toolkit with no internet. */
export const TOOLKIT_PREFIX = '/blueprint-sound';
export const SIMDATA_PATH = '/simdata';
/** SimData's playlist list, read through the laptop (listPlaylists() asks here on a phone). */
export const SIMDATA_PLAYLISTS_PATH = SIMDATA_PATH + '/api/playlists';
export const QR_PATH = '/qr';
/**
 * Packs (the starter drone pack) live once, in the package's dist/packs/. A
 * request under /packs/ that the served folder can't answer is served from
 * there, so the Player and students' own pages find packs/drone-starter/.
 */
export const PACKS_PREFIX = '/packs';

export interface ServeHooks extends ProxyHooks {
  /** A request for a file that does not exist (handy when a phone page breaks). */
  notFound?(path: string): void;
}

export interface ServeOptions {
  /** Absolute path of the folder to serve at '/'. */
  folder: string;
  /** Absolute path of the package's dist/, served at /blueprint-sound/. Null when not built. */
  toolkitDir?: string | null;
  /** 0 picks a free port. */
  port: number;
  /** Interface to listen on. Default: all of them (IPv4 and IPv6). */
  host?: string;
  /** SimData's WebSocket URL, e.g. ws://127.0.0.1:8081 */
  simdata: URL;
  /** The laptop's network addresses for the /qr page. Default: read them at each request. */
  addresses?: () => LanAddress[];
  /** The last SimData check, shown on the /qr page. */
  simdataState?: () => SimDataState | null;
  /** Proxy timeouts in ms (tests use short ones). */
  idleTimeout?: number;
  connectTimeout?: number;
  hooks?: ServeHooks;
}

export interface ServeHandle {
  readonly server: Server;
  readonly port: number;
  readonly proxy: SimDataProxy;
  close(): Promise<void>;
}

export async function startServer(opts: ServeOptions): Promise<ServeHandle> {
  const hooks = opts.hooks ?? {};
  const addresses = opts.addresses ?? (() => lanAddresses());
  const proxy = createSimDataProxy({
    target: opts.simdata,
    hooks,
    idleTimeout: opts.idleTimeout,
    connectTimeout: opts.connectTimeout,
  });
  let port = opts.port;

  const onRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, 'Only GET and HEAD are allowed here.\n', { Allow: 'GET, HEAD' });
      return;
    }
    const raw = req.url ?? '/';
    const q = raw.indexOf('?');
    const rawPath = q === -1 ? raw : raw.slice(0, q);
    const search = q === -1 ? '' : raw.slice(q);
    let path: string;
    try {
      path = decodeURIComponent(rawPath);
    } catch {
      sendText(res, 400, 'Bad address.\n');
      return;
    }
    if (!path.startsWith('/')) {
      sendText(res, 400, 'Bad address.\n');
      return;
    }

    if (path === QR_PATH || path === QR_PATH + '/') {
      const params = new URLSearchParams(search);
      const html = qrPage({ addresses: addresses(), port, path: params.get('path'), simdata: opts.simdataState?.() });
      sendHtml(res, 200, html, method === 'HEAD');
      return;
    }
    if (path === SIMDATA_PLAYLISTS_PATH) {
      const { status, body } = await fetchSimDataPlaylists(opts.simdata);
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': NO_STORE });
      res.end(method === 'HEAD' ? undefined : body);
      return;
    }
    if (path === SIMDATA_PATH || path === SIMDATA_PATH + '/') {
      sendText(res, 426, 'This address carries SimData’s live data to WebSocket clients, such as connect() in blueprint-sound.\n', {
        Upgrade: 'websocket',
      });
      return;
    }
    if (path === TOOLKIT_PREFIX) {
      res.writeHead(301, { Location: TOOLKIT_PREFIX + '/' + search, 'Cache-Control': NO_STORE });
      res.end();
      return;
    }
    if (path.startsWith(TOOLKIT_PREFIX + '/')) {
      if (!opts.toolkitDir) {
        sendText(res, 404, 'The blueprint-sound package is not built here, so /blueprint-sound/ is empty. In the repository, run: npm run build\n');
        hooks.notFound?.(path);
        return;
      }
      const result = await serveStatic(req, res, { root: opts.toolkitDir, path: path.slice(TOOLKIT_PREFIX.length), rawPath, search });
      if (result === 'not-found') hooks.notFound?.(path);
      return;
    }
    if (opts.toolkitDir && (path === PACKS_PREFIX || path.startsWith(PACKS_PREFIX + '/')) && !(await existsInside(opts.folder, path))) {
      const packs = join(opts.toolkitDir, 'packs');
      const result = await serveStatic(req, res, { root: packs, path: path.slice(PACKS_PREFIX.length) || '/', rawPath, search });
      if (result === 'not-found') hooks.notFound?.(path);
      return;
    }
    const result = await serveStatic(req, res, { root: opts.folder, path, rawPath, search });
    if (result === 'not-found') hooks.notFound?.(path);
  };

  const server = createServer((req, res) => {
    onRequest(req, res).catch(() => {
      if (!res.headersSent) sendText(res, 500, 'Something went wrong while serving this file.\n');
      else res.destroy();
    });
  });

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const p = (req.url ?? '').split('?')[0];
    if (p === SIMDATA_PATH || p === SIMDATA_PATH + '/') proxy.handle(req, socket, head);
    else refuse(socket, 404, 'Not Found', `WebSocket connections go to ${SIMDATA_PATH}.`);
  });

  server.on('clientError', (_err, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    else socket.destroy();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ port: opts.port, host: opts.host }, () => {
      server.off('error', reject);
      resolve();
    });
  });
  port = (server.address() as AddressInfo).port;

  return {
    server,
    get port() {
      return port;
    },
    proxy,
    close() {
      proxy.closeAll();
      return new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}
