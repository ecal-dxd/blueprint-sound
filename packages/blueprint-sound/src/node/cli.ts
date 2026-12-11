/**
 * `npx blueprint-sound serve [folder]`: the command students run on their
 * laptop so a phone on the same Wi-Fi can open the Player, or their own
 * project, with live SimData (ADR 0003). bin/blueprint-sound.js calls main().
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { lanAddresses, urlFor, type LanAddress } from './network.js';
import { qrTerminal } from './qr.js';
import { QR_PATH, SIMDATA_PATH, startServer, TOOLKIT_PREFIX, type ServeHandle } from './server.js';
import { watchSimData, type SimDataState, type SimDataWatcher } from './simdata-status.js';

export const DEFAULT_PORT = 8080;
export const DEFAULT_SIMDATA = 'ws://127.0.0.1:8081';
/** Tried in order when --port is not given. 8081 is SimData's own port. */
export const PORT_CANDIDATES = [8080, 8082, 8083, 8084, 8085, 8086, 8087, 8088, 8089, 8090];

export interface CliEnv {
  /** The package folder (the one with package.json, bin/ and dist/). */
  packageRoot: string;
  cwd?: string;
  out?: (line: string) => void;
  err?: (line: string) => void;
  /** ANSI colours for the terminal QR code. Default: when the terminal supports them. */
  color?: boolean;
  /** Resolves when serve should stop. Default: Ctrl+C (SIGINT), SIGTERM. */
  stop?: Promise<unknown>;
  /** Called once the server listens (tests). */
  onReady?: (handle: ServeHandle) => void;
  /** How often to check SimData and the network, in ms. Default 3000. */
  checkInterval?: number;
  /** The laptop's addresses (tests). */
  addresses?: () => LanAddress[];
}

class UsageError extends Error {}

export const HELP = `blueprint-sound serve [folder] [options]

Serves a folder over http on your Wi-Fi, so a phone can open it and get
SimData's live data. Without a folder, it serves the Player.

Options
  --port <number>   Port to serve on (default ${DEFAULT_PORT}, or the next free one)
  --simdata <url>   Where SimData runs (default ${DEFAULT_SIMDATA})
  --no-qr           Don't print the QR code
  -h, --help        Show this help

Examples
  npx blueprint-sound serve
  npx blueprint-sound serve my-project
  npx blueprint-sound serve my-project --port 8090

Your pages can load the toolkit with no internet:
  <script src="${TOOLKIT_PREFIX}/blueprint-sound.iife.js"></script>
On a phone, connect() finds SimData's live data at ${SIMDATA_PATH} on its own.`;

const USAGE = `blueprint-sound <command>

Commands
  serve [folder]   Serve the Player or your folder to phones on the same Wi-Fi

Run "npx blueprint-sound serve --help" for its options.`;

export interface ServeArgs {
  folder: string | null;
  port: number | null;
  simdata: URL;
  qr: boolean;
  help: boolean;
}

export function parseServeArgs(args: string[]): ServeArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        port: { type: 'string', short: 'p' },
        simdata: { type: 'string' },
        'no-qr': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    throw new UsageError(plainArgError(e));
  }
  const { values, positionals } = parsed;
  if (positionals.length > 1) throw new UsageError(`Give one folder only (got ${positionals.join(', ')}).`);
  let port: number | null = null;
  if (values.port !== undefined) {
    port = Number(values.port);
    if (!/^\d+$/.test(values.port) || port > 65535) throw new UsageError(`--port needs a number from 1 to 65535 (got "${values.port}").`);
  }
  return {
    folder: positionals[0] ?? null,
    port,
    simdata: parseSimDataUrl(values.simdata ?? DEFAULT_SIMDATA),
    qr: !values['no-qr'],
    help: values.help === true,
  };
}

function plainArgError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const unknown = /Unknown option '([^']+)'/.exec(msg);
  if (unknown) return `Unknown option ${unknown[1]}.`;
  const missing = /Option '([^']+?)(?: <value>)?' argument missing/.exec(msg);
  if (missing) return `${missing[1]?.split(',').pop()?.trim()} needs a value.`;
  return msg;
}

/** Accepts ws://, wss://, http://, or a bare host[:port]. A missing port means SimData's 8081. */
export function parseSimDataUrl(input: string): URL {
  const raw = input.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `ws://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new UsageError(`--simdata needs an address like ${DEFAULT_SIMDATA} (got "${input}").`);
  }
  if (url.protocol === 'http:') url.protocol = 'ws:';
  if (url.protocol === 'https:') url.protocol = 'wss:';
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
    throw new UsageError(`--simdata needs a ws:// address like ${DEFAULT_SIMDATA} (got "${input}").`);
  }
  if (url.port === '' && !/^[a-z]+:\/\/(\[[^\]]*\]|[^/:?#]*):\d+/i.test(withScheme)) url.port = '8081';
  return url;
}

function isLocalHost(url: URL): boolean {
  return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(url.hostname);
}

/** The terminal line for a change in SimData's state, or null to say nothing. */
export function simDataMessage(state: SimDataState, previous: SimDataState | null, target: URL): string | null {
  const where = target.href.replace(/\/$/, '');
  if (state.running) {
    const name = state.fake ? 'Fake SimData' : 'SimData';
    if (state.paused) return previous?.running ? `${name} is paused.` : `${name} is running, but paused (${where}).`;
    if (previous?.running) return `${name} is playing again.`;
    return `${name} is running (${where}).`;
  }
  switch (state.reason) {
    case 'not-running':
      if (previous?.running) return 'SimData stopped: open the SimData app again.';
      return isLocalHost(target) ? 'SimData is not running: open the SimData app.' : `SimData is not running at ${where}: open it on that computer.`;
    case 'no-answer':
      return `SimData does not answer at ${where}.`;
    case 'not-found':
      return `Can't find ${target.hostname}: check the --simdata address.`;
    case 'not-simdata':
      return `Something else is using ${target.host}, not SimData. Close it, then open SimData.`;
  }
}

function who(ip: string): string {
  return ip === '127.0.0.1' || ip === '::1' ? 'This laptop' : ip;
}

/** Runs a command. Resolves with the exit code once it is done (serve: after Ctrl+C). */
export async function main(argv: string[], env: CliEnv): Promise<number> {
  const out = env.out ?? ((line: string) => process.stdout.write(line + '\n'));
  const err = env.err ?? ((line: string) => process.stderr.write(line + '\n'));
  const [command, ...rest] = argv;

  if (command === undefined || command === 'help' || command === '--help' || command === '-h') {
    out(USAGE);
    return 0;
  }
  if (command === '--version' || command === '-v' || command === 'version') {
    out(readVersion(env.packageRoot));
    return 0;
  }
  if (command !== 'serve') {
    err(`Unknown command: ${command}\n`);
    err(USAGE);
    return 1;
  }

  let args: ServeArgs;
  try {
    args = parseServeArgs(rest);
  } catch (e) {
    if (e instanceof UsageError) {
      err(e.message);
      err('Run "npx blueprint-sound serve --help" to see the options.');
      return 1;
    }
    throw e;
  }
  if (args.help) {
    out(HELP);
    return 0;
  }
  return serve(args, env, out, err);
}

async function serve(args: ServeArgs, env: CliEnv, out: (l: string) => void, err: (l: string) => void): Promise<number> {
  const cwd = env.cwd ?? process.cwd();
  const color = env.color ?? Boolean(process.stdout.isTTY && process.stdout.hasColors?.());
  const addresses = env.addresses ?? (() => lanAddresses());
  const interval = env.checkInterval ?? 3000;

  // What to serve.
  const playerDir = join(env.packageRoot, 'dist', 'player');
  let folder: string;
  let what: string;
  if (args.folder === null) {
    if (!existsSync(join(playerDir, 'index.html'))) {
      err('The Player is not built in this copy of blueprint-sound.');
      err('  In the blueprint-sound repository, run: npm run build');
      err('  Or serve your own folder: npx blueprint-sound serve my-project');
      return 1;
    }
    folder = playerDir;
    what = 'the Player';
  } else {
    folder = resolve(cwd, args.folder);
    let isDir = false;
    try {
      isDir = statSync(folder).isDirectory();
    } catch {
      err(`Folder not found: ${folder}`);
      return 1;
    }
    if (!isDir) {
      err(`${args.folder} is a file. Give the folder that holds it, e.g. npx blueprint-sound serve my-project`);
      return 1;
    }
    const rel = relative(cwd, folder);
    what = rel === '' ? 'this folder' : rel.startsWith('..') || isAbsolute(rel) ? folder : rel;
  }
  const toolkitDir = join(env.packageRoot, 'dist');
  const hasToolkit = existsSync(join(toolkitDir, 'blueprint-sound.iife.js'));

  if (args.port !== null && isLocalHost(args.simdata) && args.port === Number(args.simdata.port)) {
    err(`Port ${args.port} is SimData's. Pick another one, e.g. --port ${DEFAULT_PORT}.`);
    return 1;
  }

  // Terminal messages while serving. Repeats are kept quiet.
  let watcher: SimDataWatcher | null = null;
  const lastSaid = new Map<string, number>();
  const sayOnce = (key: string, line: string, ms: number) => {
    const now = Date.now();
    if ((lastSaid.get(key) ?? -Infinity) + ms > now) return;
    lastSaid.set(key, now);
    out(line);
  };

  // Listen: the asked port, or the first free one of the usual ones.
  const candidates = args.port !== null ? [args.port] : PORT_CANDIDATES;
  let handle: ServeHandle | null = null;
  const busy: number[] = [];
  for (const port of candidates) {
    try {
      handle = await startServer({
        folder,
        toolkitDir: hasToolkit ? toolkitDir : null,
        port,
        simdata: args.simdata,
        addresses,
        simdataState: () => watcher?.state ?? null,
        hooks: {
          opened: (ip, n) => out(`${who(ip)} gets live data (${n} connected).`),
          closed: (ip, n) => out(`${who(ip)} stopped getting live data (${n} connected).`),
          failed: (ip, reason) => sayOnce('failed', `${who(ip)} asked for live data, but ${reason}.`, 10_000),
          notFound: (path) => {
            if (/^\/(favicon\.ico|apple-touch-icon.*\.png)$/.test(path)) return;
            sayOnce('404:' + path, `Not found: ${path}`, 5_000);
          },
        },
      });
      break;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'EADDRINUSE' && args.port === null) {
        busy.push(port);
        continue;
      }
      if (code === 'EADDRINUSE') err(`Port ${port} is already in use. Stop the other server, or pick another port, e.g. --port ${port === 8090 ? 8091 : 8090}.`);
      else if (code === 'EACCES') err(`Port ${port} needs admin rights. Pick a port above 1024, e.g. --port ${DEFAULT_PORT}.`);
      else err(`Could not start the server: ${(e as Error).message}`);
      return 1;
    }
  }
  if (!handle) {
    err(`Ports ${PORT_CANDIDATES[0]}–${PORT_CANDIDATES.at(-1)} are all in use. Pick another one, e.g. --port 9090.`);
    return 1;
  }
  const port = handle.port;
  if (busy.length) out(`Port ${busy[0]} is already in use, so serve uses ${port}.`);

  // The banner.
  const showAddresses = (list: LanAddress[]) => {
    const likely = list.filter((a) => a.likely);
    const shown = likely.length ? likely : list;
    if (shown.length === 0) {
      out(`  Phones       No network yet: connect this laptop to the Wi-Fi or the classroom router.`);
      return null;
    }
    out(`  Phones       ${urlFor(shown[0]!.address, port)}`);
    for (const a of shown.slice(1)) out(`  or           ${urlFor(a.address, port)}  (${a.name})`);
    return shown[0]!;
  };
  const showQr = (best: LanAddress | null) => {
    if (!args.qr || !best) return;
    out('');
    out(qrTerminal(urlFor(best.address, port), { color }));
  };

  let lan = addresses();
  out('');
  out('  blueprint-sound serve');
  out('');
  out(`  Serving      ${what}`);
  const best = showAddresses(lan);
  out(`  This laptop  http://localhost:${port}`);
  out(`  QR page      http://localhost:${port}${QR_PATH}`);
  out(`  Live data    SimData at ${args.simdata.href.replace(/\/$/, '')}, for phones at ${SIMDATA_PATH}`);
  if (args.folder !== null) {
    out(
      hasToolkit
        ? `  Toolkit      ${TOOLKIT_PREFIX}/blueprint-sound.iife.js (works with no internet)`
        : `  Toolkit      not built, so ${TOOLKIT_PREFIX}/ is empty (run npm run build in the repository)`,
    );
    if (!existsSync(join(folder, 'index.html'))) out('  Note         No index.html in this folder: phones will see a list of its files.');
  }
  showQr(best);
  out('');
  out('  Phone and laptop must be on the same Wi-Fi.');
  out("  Phones can't connect? Your Wi-Fi may block devices: use the classroom router.");
  out('  If your laptop asks to allow incoming connections for "node", choose Allow.');
  out('  Press Ctrl+C to stop.');
  out('');

  // SimData and the network, now and every few seconds.
  watcher = watchSimData(
    args.simdata,
    (state, previous) => {
      const line = simDataMessage(state, previous, args.simdata);
      if (line) out(line);
    },
    interval,
  );
  const sameNetwork = (a: LanAddress[], b: LanAddress[]) => a.map((x) => x.address).join() === b.map((x) => x.address).join();
  const netTimer = setInterval(() => {
    const now = addresses();
    if (sameNetwork(now, lan)) return;
    lan = now;
    out('');
    out('  The network changed.');
    showQr(showAddresses(now));
    out('');
  }, interval);
  netTimer.unref();

  env.onReady?.(handle);

  await (env.stop ?? waitForStopSignal());

  out('Stopping…');
  watcher.stop();
  clearInterval(netTimer);
  await Promise.race([handle.close(), new Promise((r) => setTimeout(r, 2000).unref())]);
  out('Stopped.');
  return 0;
}

/** Ctrl+C (SIGINT), SIGTERM, or Ctrl+Break on Windows. A second Ctrl+C quits at once. */
function waitForStopSignal(): Promise<void> {
  const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGBREAK'];
  return new Promise((resolve) => {
    const onSignal = () => {
      for (const s of signals) process.off(s, onSignal);
      process.once('SIGINT', () => process.exit(130));
      resolve();
    };
    for (const s of signals) process.on(s, onSignal);
  });
}

function readVersion(packageRoot: string): string {
  try {
    const pkg = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')) as { version?: string };
    return pkg.version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}
