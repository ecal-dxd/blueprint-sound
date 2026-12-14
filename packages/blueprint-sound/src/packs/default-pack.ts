/**
 * Where the starter pack lives (ticket T09 makes it, T10 copies it into
 * dist/packs/drone-starter/ next to the package's scripts).
 */
import type { LoadedPackRef } from '../contracts.js';
import { loadPack } from './load.js';

/** The starter pack on the public CDN, for pages that load the package from npm. */
export const STARTER_PACK_CDN_URL = 'https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/packs/drone-starter/';

const STARTER_PATH = 'packs/drone-starter/';

/**
 * The address of the script that loaded this package, captured once at load
 * time: `import.meta.url` in the ESM build, `document.currentScript.src` in the
 * CDN script (the IIFE build has no import.meta). Only http(s) addresses count.
 */
function scriptUrl(): string | null {
  const web = (u: unknown): u is string => typeof u === 'string' && /^https?:/i.test(u);
  let meta: unknown;
  try {
    // A variable, not `new URL('…', import.meta.url)`, so bundlers do not try to inline the folder.
    meta = (import.meta as { url?: string }).url;
  } catch {
    meta = undefined;
  }
  if (web(meta)) return meta;
  if (typeof document !== 'undefined') {
    const script = document.currentScript as HTMLScriptElement | null;
    if (script && web(script.src)) return script.src;
  }
  return null;
}

/**
 * The starter pack next to a script file, or null when the address is not a
 * script file. The short CDN address (cdn.jsdelivr.net/npm/blueprint-sound@1,
 * the one the docs use) names the package, not a file in dist/: a pack next
 * to it would be /npm/packs/drone-starter/, a 404 in every student's console.
 */
export function starterPackNextTo(script: string | null): string | null {
  if (!script) return null;
  let url: URL;
  try {
    url = new URL(script);
  } catch {
    return null;
  }
  if (!/\.m?js$/i.test(url.pathname)) return null;
  return new URL(STARTER_PATH, url).href;
}

/** The starter pack next to the loaded script, or null when that is unknown. */
export const LOCAL_STARTER_PACK_URL: string | null = starterPackNextTo(scriptUrl());

/**
 * Where the Drone Pack looks for its pack when none is given: the starter pack
 * next to the loaded script when the package was loaded from a web address,
 * else the CDN copy. loadDefaultPack() tries the CDN copy too if the first fails.
 */
export const DEFAULT_PACK_URL: string = LOCAL_STARTER_PACK_URL ?? STARTER_PACK_CDN_URL;

let chosen: string | LoadedPackRef | null = null;
let cached: Promise<LoadedPackRef> | null = null;

/**
 * Choose the pack a Drone Pack plays when it is created without one, for
 * example from play('drone-pack', ...). Pass a folder URL (relative to the
 * page) or a pack you already loaded; null goes back to the starter pack.
 *
 *   setDefaultPack('packs/drone-starter/'); // the player ships its own copy
 */
export function setDefaultPack(pack: string | LoadedPackRef | null): void {
  chosen = pack;
  cached = null;
}

/** The places the default pack may be, in the order they are tried. */
export function defaultPackUrls(): string[] {
  const first = typeof chosen === 'string' ? chosen : null;
  return [...new Set([first, LOCAL_STARTER_PACK_URL, STARTER_PACK_CDN_URL].filter((u): u is string => !!u))];
}

/**
 * Load the default pack: the one chosen with setDefaultPack(), else the
 * starter pack next to the loaded script, else the starter pack on the CDN.
 * The result is shared by every Drone Pack on the page.
 */
export function loadDefaultPack(): Promise<LoadedPackRef> {
  if (chosen && typeof chosen !== 'string') return Promise.resolve(chosen);
  if (!cached) {
    const attempt = (async () => {
      const errors: string[] = [];
      for (const url of defaultPackUrls()) {
        try {
          return await loadPack(url);
        } catch (error) {
          errors.push((error as Error).message);
        }
      }
      throw new Error(
        'Could not find the drone pack. Pass one with { pack: await loadPack("packs/my-pack/") }, ' +
          'or choose it with setDefaultPack("packs/my-pack/").\n' +
          errors.join('\n'),
      );
    })();
    attempt.catch(() => {
      if (cached === attempt) cached = null; // try again next time (for example once the network is back)
    });
    cached = attempt;
  }
  return cached;
}
