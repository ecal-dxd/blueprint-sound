import type { ConnectOptions, PresetKey } from '../contracts.js';
import { PRESETS } from '../contracts.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '']);

/**
 * Which address to use for SimData, following ConnectOptions.url:
 * explicit option → `?simdata=` → `ws://<page host>/simdata` on an http page
 * from another machine (a phone on `npx blueprint-sound serve`) → this computer.
 */
export function resolveUrl(options: ConnectOptions = {}, where: Location | undefined = globalThis.location): string {
  if (options.demo) {
    const preset: PresetKey = options.demo === true ? 'baseline' : options.demo;
    return `demo:${preset}`;
  }
  if (options.url) return options.url;
  if (where) {
    const fromQuery = new URLSearchParams(where.search).get('simdata');
    if (fromQuery) return fromQuery;
    if (where.protocol === 'http:' && !LOCAL_HOSTS.has(where.hostname)) return `ws://${where.host}/simdata`;
  }
  return 'ws://127.0.0.1:8081';
}

/** The preset in a `demo:<preset>` URL, or null when the URL is not a demo. */
export function demoPreset(url: string): PresetKey | null {
  if (!url.startsWith('demo:')) return null;
  const p = url.slice(5) as PresetKey;
  return PRESETS.includes(p) ? p : 'baseline';
}
