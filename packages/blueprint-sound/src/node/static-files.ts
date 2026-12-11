/**
 * Static files for `blueprint-sound serve`: one folder, nothing outside it.
 *
 * - `Cache-Control: no-store` on everything, so a phone always gets the file
 *   the student just saved.
 * - Range requests, because iPhone Safari asks for audio and video in ranges
 *   and refuses to play them otherwise.
 * - A folder serves its index.html, or a plain list of its files when it has
 *   none (handy for a folder of sketches). Hidden files (.git, .env) are never
 *   served or listed.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { mimeType } from './mime.js';

export const NO_STORE = 'no-store';

/**
 * Turns a decoded URL path (relative to a served folder) into a file path inside
 * `root`. Returns null when the path would leave the folder or touches a hidden
 * file. `root` must be absolute.
 */
export function resolveInside(root: string, urlPath: string): string | null {
  if (urlPath.includes('\0') || urlPath.includes('\\')) return null;
  const segments = urlPath.split('/').filter((s) => s !== '' && s !== '.');
  for (const s of segments) {
    if (s === '..') return null;
    if (s.startsWith('.') && s !== '.well-known') return null;
  }
  const full = resolve(root, ...segments);
  const rel = relative(root, full);
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  return full;
}

/** True when a URL path names a file or folder inside `root` (hidden files never count). */
export async function existsInside(root: string, urlPath: string): Promise<boolean> {
  const full = resolveInside(root, urlPath);
  if (full === null) return false;
  try {
    await stat(full);
    return true;
  } catch {
    return false;
  }
}

export type ByteRange = { start: number; end: number };

/**
 * Parses a single `Range: bytes=…` header. Returns null to send the whole file
 * (no header, or a form we don't support, such as several ranges), or
 * 'unsatisfiable' for a range outside the file.
 */
export function parseRange(header: string | undefined, size: number): ByteRange | 'unsatisfiable' | null {
  if (!header) return null;
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/.exec(header);
  if (!m) return null;
  const [, a = '', b = ''] = m;
  if (a === '' && b === '') return null;
  let start: number;
  let end: number;
  if (a === '') {
    const suffix = Number(b);
    if (suffix === 0) return 'unsatisfiable';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(a);
    end = b === '' ? size - 1 : Math.min(Number(b), size - 1);
  }
  if (start >= size || start > end) return 'unsatisfiable';
  return { start, end };
}

export interface StaticOptions {
  /** Absolute folder to serve. */
  root: string;
  /** The decoded path inside the folder, starting with '/'. */
  path: string;
  /** The request's path as sent (still encoded), used for redirects. */
  rawPath: string;
  /** The query string with its '?', kept on redirects. */
  search: string;
}

export type StaticResult = 'served' | 'not-found' | 'forbidden';

/** Serves one request from a folder. Returns what happened, after the response is sent. */
export async function serveStatic(req: IncomingMessage, res: ServerResponse, opts: StaticOptions): Promise<StaticResult> {
  const full = resolveInside(opts.root, opts.path);
  if (full === null) {
    sendText(res, 404, 'Not found\n');
    return 'forbidden';
  }
  let st: Stats;
  try {
    st = await stat(full);
  } catch {
    sendText(res, 404, `Not found: ${opts.path}\n`);
    return 'not-found';
  }

  if (st.isDirectory()) {
    if (!opts.rawPath.endsWith('/')) {
      // Relative links in index.html only work from a URL that ends with '/'.
      // One leading slash only: '//host/…' would send the phone to another site.
      const location = '/' + opts.rawPath.replace(/^\/+/, '') + '/' + opts.search;
      res.writeHead(301, { Location: location, 'Cache-Control': NO_STORE });
      res.end();
      return 'served';
    }
    const index = join(full, 'index.html');
    let indexStat: Stats | null = null;
    try {
      indexStat = await stat(index);
    } catch {
      indexStat = null;
    }
    if (indexStat?.isFile()) return sendFile(req, res, index, indexStat);
    await sendListing(req, res, full, opts.path);
    return 'served';
  }

  if (!st.isFile()) {
    sendText(res, 404, `Not found: ${opts.path}\n`);
    return 'not-found';
  }
  return sendFile(req, res, full, st);
}

async function sendFile(req: IncomingMessage, res: ServerResponse, file: string, st: Stats): Promise<StaticResult> {
  const size = st.size;
  const headers: Record<string, string | number> = {
    'Content-Type': mimeType(file),
    'Cache-Control': NO_STORE,
    'Accept-Ranges': 'bytes',
  };
  const range = parseRange(req.headers.range, size);
  if (range === 'unsatisfiable') {
    res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` });
    res.end();
    return 'served';
  }
  let start = 0;
  let end = size - 1;
  if (range) {
    ({ start, end } = range);
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
  } else {
    res.writeHead(200, { ...headers, 'Content-Length': size });
  }
  if (req.method === 'HEAD' || size === 0) {
    res.end();
    return 'served';
  }
  try {
    await pipeline(createReadStream(file, { start, end }), res);
  } catch {
    // The phone went away mid-file, or the file changed under us: nothing to tell.
    res.destroy();
  }
  return 'served';
}

async function sendListing(req: IncomingMessage, res: ServerResponse, dir: string, urlPath: string): Promise<void> {
  const entries = (await readdir(dir, { withFileTypes: true }))
    .filter((e) => !e.name.startsWith('.'))
    .map((e) => ({ name: e.name, dir: e.isDirectory() }))
    .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
  const items = entries
    .map((e) => {
      const href = encodeURIComponent(e.name) + (e.dir ? '/' : '');
      return `<li><a href="${href}">${escapeHtml(e.name)}${e.dir ? '/' : ''}</a></li>`;
    })
    .join('\n');
  const up = urlPath === '/' ? '' : '<li><a href="../">../</a></li>\n';
  const body = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(urlPath)}</title>
<style>
  :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
  body { margin: 0 auto; max-width: 40rem; padding: 1rem; line-height: 1.4; }
  h1 { font-size: 1.1rem; overflow-wrap: anywhere; }
  ul { list-style: none; padding: 0; }
  a { display: block; padding: 0.75rem 0.5rem; min-height: 44px; box-sizing: border-box; border-bottom: 1px solid #8884; overflow-wrap: anywhere; }
  p { opacity: 0.75; font-size: 0.9rem; }
</style>
</head>
<body>
<h1>${escapeHtml(urlPath)}</h1>
<p>There is no index.html in this folder, so here are its files.</p>
<ul>
${up}${items || '<li>(empty folder)</li>'}
</ul>
</body>
</html>
`;
  sendHtml(res, 200, body, req.method === 'HEAD');
}

export function sendText(res: ServerResponse, status: number, text: string, extra: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': NO_STORE, ...extra });
  res.end(text);
}

export function sendHtml(res: ServerResponse, status: number, html: string, headOnly = false): void {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': NO_STORE,
    'Content-Length': Buffer.byteLength(html),
  });
  res.end(headOnly ? undefined : html);
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}
