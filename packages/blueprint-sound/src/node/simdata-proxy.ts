/**
 * The WebSocket proxy behind `ws://<laptop>/simdata`.
 *
 * A phone can't reach SimData itself in every setup, and the core looks for
 * SimData at `/simdata` on the server that gave it the page (ConnectOptions.url).
 * Each phone connection gets its own connection to SimData; the bytes are piped
 * both ways untouched, so frames, control commands and close frames pass through
 * exactly as SimData sends them. When one side closes, the other closes too.
 */
import type { IncomingMessage } from 'node:http';
import { connect as netConnect, type Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import type { Duplex } from 'node:stream';

export interface ProxyHooks {
  /** A device got live data. `count` is how many are connected now. */
  opened?(client: string, count: number): void;
  /** A device's live data stopped. */
  closed?(client: string, count: number): void;
  /** A device asked for live data but SimData could not be reached. */
  failed?(client: string, reason: string): void;
}

export interface ProxyOptions {
  /** SimData's WebSocket URL, e.g. ws://127.0.0.1:8081 */
  target: URL;
  hooks?: ProxyHooks;
  /**
   * Close a connection after this long without traffic (ms). SimData sends 30
   * frames a second even while paused, so silence means a phone went away
   * without saying so. Default 30 000.
   */
  idleTimeout?: number;
  /** How long to wait for SimData to accept the connection (ms). Default 5000. */
  connectTimeout?: number;
}

export interface SimDataProxy {
  /** Handle an HTTP upgrade request that asked for /simdata. */
  handle(req: IncomingMessage, client: Duplex, head: Buffer): void;
  /** Connections open right now. */
  readonly count: number;
  /** Close every connection (Ctrl+C). */
  closeAll(): void;
}

/** Hop-by-hop headers that must describe our own connection to SimData, not the phone's. */
const REPLACED = new Set(['host']);

export function createSimDataProxy(opts: ProxyOptions): SimDataProxy {
  const { target, hooks = {} } = opts;
  const idleTimeout = opts.idleTimeout ?? 30_000;
  const connectTimeout = opts.connectTimeout ?? 5_000;
  const secure = target.protocol === 'wss:';
  const host = target.hostname.replace(/^\[(.*)\]$/, '$1');
  const port = Number(target.port) || (secure ? 443 : 80);
  const path = (target.pathname || '/') + target.search;
  /** Each phone's socket and its own connection to SimData. */
  const open = new Map<Duplex, Socket>();
  let stopping = false;

  function handle(req: IncomingMessage, client: Duplex, head: Buffer): void {
    const who = clientAddress(req);
    if ((req.headers.upgrade ?? '').toLowerCase() !== 'websocket') {
      refuse(client, 400, 'Bad Request', 'Only WebSocket connections are accepted at /simdata.');
      return;
    }

    const upstream: Socket = secure ? tlsConnect({ host, port, servername: isIp(host) ? undefined : host }) : netConnect({ host, port });
    let connected = false;
    let closed = false;
    open.set(client, upstream);

    const timer = setTimeout(() => upstream.destroy(new Error('timeout')), connectTimeout);

    // `hard`: an error or a silent phone, drop both sides now. Otherwise one side
    // closed cleanly: let the other side's last bytes (the close frame) leave first.
    const finish = (hard: boolean) => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      open.delete(client);
      if (hard) {
        upstream.destroy();
        client.destroy();
      } else {
        closeSoon(upstream);
        closeSoon(client);
      }
      if (connected && !stopping) hooks.closed?.(who, open.size);
    };

    upstream.once(secure ? 'secureConnect' : 'connect', () => {
      clearTimeout(timer);
      if (closed) return;
      connected = true;
      upstream.setNoDelay(true);
      // The upgraded request's socket is a net.Socket, typed as a plain Duplex.
      const socket = client as Socket;
      socket.setNoDelay?.(true);

      const lines = [`GET ${path} HTTP/1.1`, `Host: ${target.host}`];
      const raw = req.rawHeaders;
      for (let i = 0; i + 1 < raw.length; i += 2) {
        const name = raw[i]!;
        if (!REPLACED.has(name.toLowerCase())) lines.push(`${name}: ${raw[i + 1]!}`);
      }
      upstream.write(lines.join('\r\n') + '\r\n\r\n');
      if (head.length) upstream.write(head);

      upstream.pipe(client);
      client.pipe(upstream);
      socket.setTimeout?.(idleTimeout, () => finish(true));
      hooks.opened?.(who, open.size);
    });

    upstream.on('error', (err: NodeJS.ErrnoException) => {
      if (!connected && !closed) {
        closed = true;
        clearTimeout(timer);
        open.delete(client);
        hooks.failed?.(who, reasonOf(err));
        refuse(client, 502, 'Bad Gateway', `${reasonOf(err)}.`);
        upstream.destroy();
        return;
      }
      finish(true);
    });
    upstream.on('close', () => finish(false));
    client.on('error', () => finish(true));
    client.on('close', () => finish(false));
  }

  return {
    handle,
    get count() {
      return open.size;
    },
    closeAll() {
      stopping = true;
      for (const [client, upstream] of open) {
        client.destroy();
        upstream.destroy();
      }
      open.clear();
    },
  };
}

/** Answers an upgrade request with a plain HTTP error and closes the socket. */
export function refuse(socket: Duplex, status: number, statusText: string, message: string): void {
  if (socket.destroyed) return;
  const body = message + '\n';
  socket.end(
    `HTTP/1.1 ${status} ${statusText}\r\n` +
      'Content-Type: text/plain; charset=utf-8\r\n' +
      `Content-Length: ${Buffer.byteLength(body)}\r\n` +
      'Cache-Control: no-store\r\n' +
      'Connection: close\r\n\r\n' +
      body,
  );
  // Give the bytes a moment to leave, then make sure the socket is gone.
  setTimeout(() => socket.destroy(), 1000).unref();
}

function closeSoon(socket: Duplex): void {
  if (socket.destroyed) return;
  socket.end();
  setTimeout(() => socket.destroy(), 1000).unref();
}

function clientAddress(req: IncomingMessage): string {
  return (req.socket.remoteAddress ?? 'unknown').replace(/^::ffff:/, '');
}

function isIp(host: string): boolean {
  return /^[\d.]+$/.test(host) || host.includes(':');
}

function reasonOf(err: NodeJS.ErrnoException): string {
  if (err.code === 'ECONNREFUSED') return 'SimData is not running: open the SimData app';
  if (err.message === 'timeout' || err.code === 'ETIMEDOUT') return 'SimData does not answer';
  if (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') return 'SimData address not found';
  return err.code ?? err.message;
}
