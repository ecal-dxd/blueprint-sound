/**
 * Loading packs: pack.json, then the sound files it names.
 */
import type { LoadedPackRef, PackManifest } from '../contracts.js';
import { parsePack } from './parse.js';

/** The page's own address, to resolve relative pack URLs such as 'packs/my-pack/'. */
function pageUrl(): string | undefined {
  if (typeof document !== 'undefined' && document.baseURI) return document.baseURI;
  if (typeof location !== 'undefined' && location.href) return location.href;
  return undefined;
}

/**
 * Turn what a student types into the URL of the pack's folder, ending with '/'.
 * Accepts the folder ('packs/my-pack', 'packs/my-pack/') or pack.json itself.
 */
export function packFolderUrl(url: string): string {
  let u = url.trim();
  if (u === '') throw new Error('loadPack() needs the address of a pack folder, like "packs/my-pack/".');
  if (/(^|\/)pack\.json([?#].*)?$/.test(u)) u = u.replace(/pack\.json([?#].*)?$/, '');
  if (!u.endsWith('/')) u += '/';
  const base = pageUrl();
  try {
    return base ? new URL(u, base).href : new URL(u).href;
  } catch {
    return u; // relative and no page to resolve against (Node): fetch will say what is wrong
  }
}

/** The absolute URL of a file named in pack.json. */
export function packFileUrl(pack: LoadedPackRef, file: string): string {
  try {
    return new URL(file, pack.baseUrl).href;
  } catch {
    return pack.baseUrl + file;
  }
}

async function fetchOrExplain(url: string, what: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new Error(
      `Could not load ${what} from ${url}. Check the address, and open the page from a server ` +
        `(for example npx blueprint-sound serve), not as a file. (${(error as Error).message})`,
    );
  }
  if (!response.ok) {
    const hint = response.status === 404 ? ' (not found: check the folder name and that the file is there)' : '';
    throw new Error(`Could not load ${what} from ${url}: HTTP ${response.status}${hint}.`);
  }
  return response;
}

/**
 * Fetch `pack.json` from a pack folder and check it.
 *
 *   const pack = await loadPack('packs/my-pack/');
 *   const drone = await instruments['drone-pack'].create(audio.ctx, { pack });
 */
export async function loadPack(baseUrl: string): Promise<LoadedPackRef> {
  const folder = packFolderUrl(baseUrl);
  const url = folder + 'pack.json';
  const response = await fetchOrExplain(url, 'the pack');
  let json: unknown;
  try {
    json = JSON.parse(await response.text());
  } catch (error) {
    throw new Error(`The pack.json at ${url} is not valid JSON: ${(error as Error).message}`);
  }
  let manifest: PackManifest;
  try {
    manifest = parsePack(json);
  } catch (error) {
    throw new Error(`${(error as Error).message}\n(in ${url})`);
  }
  return { manifest, baseUrl: folder };
}

/** Fetch and decode one sound file of a pack. */
export async function loadPackSound(ctx: BaseAudioContext, pack: LoadedPackRef, file: string): Promise<AudioBuffer> {
  const url = packFileUrl(pack, file);
  const response = await fetchOrExplain(url, `the sound file '${file}' of the pack '${pack.manifest.id}'`);
  const data = await response.arrayBuffer();
  try {
    return await ctx.decodeAudioData(data);
  } catch (error) {
    throw new Error(
      `The browser could not decode '${file}' (${url}). Use WAV files (16-bit PCM). ` +
        `(${(error as Error | undefined)?.message ?? 'decode error'})`,
    );
  }
}
