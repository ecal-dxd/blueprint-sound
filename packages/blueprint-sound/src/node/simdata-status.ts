/**
 * Is SimData running? `GET /status` on SimData's port (docs/simdata-protocol.md §2),
 * at start and every few seconds, so `serve` can say so in plain words.
 */
import { get as httpGet, type IncomingMessage } from 'node:http';
import { get as httpsGet } from 'node:https';

export type SimDataState =
  | { running: true; paused: boolean; fake: boolean; clients: number | null }
  | { running: false; reason: 'not-running' | 'no-answer' | 'not-simdata' | 'not-found' };

/** The http(s) /status URL that goes with a SimData WebSocket URL. */
export function statusUrl(ws: URL): URL {
  const u = new URL(ws.href);
  u.protocol = ws.protocol === 'wss:' ? 'https:' : 'http:';
  u.pathname = '/status';
  u.search = '';
  u.hash = '';
  return u;
}

/** Asks SimData for its status once. Never throws. */
export function checkSimData(ws: URL, timeoutMs = 2000): Promise<SimDataState> {
  const url = statusUrl(ws);
  const get = url.protocol === 'https:' ? httpsGet : httpGet;
  return new Promise((resolve) => {
    let done = false;
    const finish = (s: SimDataState) => {
      if (!done) {
        done = true;
        resolve(s);
      }
    };
    // agent: false, so no keep-alive socket outlives the check (Ctrl+C exits at once).
    const req = get(url, { agent: false, timeout: timeoutMs, headers: { Accept: 'application/json' } }, (res: IncomingMessage) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        if (body.length < 64_000) body += chunk;
      });
      res.on('end', () => finish(parseStatus(res.statusCode ?? 0, body)));
      res.on('error', () => finish({ running: false, reason: 'no-answer' }));
    });
    req.on('timeout', () => {
      req.destroy();
      finish({ running: false, reason: 'no-answer' });
    });
    req.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ECONNREFUSED') finish({ running: false, reason: 'not-running' });
      else if (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') finish({ running: false, reason: 'not-found' });
      else finish({ running: false, reason: 'no-answer' });
    });
  });
}

export function parseStatus(code: number, body: string): SimDataState {
  if (code !== 200) return { running: false, reason: 'not-simdata' };
  try {
    const s = JSON.parse(body) as Record<string, unknown>;
    if (typeof s !== 'object' || s === null || !('wsPort' in s || 'status' in s)) return { running: false, reason: 'not-simdata' };
    return {
      running: true,
      paused: s.isPaused === true,
      fake: s.fake === true,
      clients: typeof s.clientsCount === 'number' ? s.clientsCount : null,
    };
  } catch {
    return { running: false, reason: 'not-simdata' };
  }
}

/** A short key: the watcher only reports when this changes. */
export function stateKey(s: SimDataState): string {
  return s.running ? (s.paused ? 'paused' : 'running') : s.reason;
}

export interface SimDataWatcher {
  /** The latest known state, or null before the first check. */
  readonly state: SimDataState | null;
  /** Resolves with the first check's result. */
  readonly first: Promise<SimDataState>;
  stop(): void;
}

/**
 * Checks SimData now and every `intervalMs`, and calls `onChange` when its state
 * changes (running, paused, stopped...). The first result also goes to `onChange`.
 */
export function watchSimData(
  ws: URL,
  onChange: (state: SimDataState, previous: SimDataState | null) => void,
  intervalMs = 3000,
): SimDataWatcher {
  let state: SimDataState | null = null;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  const tick = async (): Promise<SimDataState> => {
    const next = await checkSimData(ws, Math.min(2000, intervalMs));
    if (!stopped) {
      const previous = state;
      state = next;
      if (!previous || stateKey(previous) !== stateKey(next)) onChange(next, previous);
      timer = setTimeout(() => void tick(), intervalMs);
      timer.unref();
    }
    return next;
  };

  const first = tick();
  return {
    get state() {
      return state;
    },
    first,
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
