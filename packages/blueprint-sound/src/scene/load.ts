// Load Scene files in a student's own page: from a URL next to the page, a
// File from an <input type="file">, or an object already in the code.
//
//   const calm = await loadScene('calm.scene.json');
//   const both = await loadScenes({ calm: 'calm.scene.json', storm: 'storm.scene.json' });
//
// Other formats plug in with registerSceneLoader(): the Layers mode uses it
// for Scenes saved as a .zip with their sounds. This module never imports
// them, so they can import from scene/ without a cycle.
import type { AudioKit, Bio, Instrument, InstrumentOptions, Scene, SceneRunner } from '../contracts.js';
import { parseScene, SCENE_FORMAT } from './parse.js';

/** What plays one loaded Scene, when play() can't run it itself. */
export interface ScenePlayback {
  instrument: Instrument;
  runner: SceneRunner;
  stop(): void;
}

/** A Scene ready to play, with what it needs besides its mappings. */
export interface LoadedScene {
  scene: Scene;
  /** Passed to play() as its options (for example a Drone Pack's pack). */
  options?: InstrumentOptions;
  /**
   * For Scenes play() can't run (a Layers Scene with its sounds): plays the
   * Scene into `audio.input` and returns what plays. playScenes() calls this
   * instead of play() when it is there.
   */
  play?: (bio: Bio, audio: AudioKit) => Promise<ScenePlayback>;
}

/** Opens a kind of Scene file that loadScene() does not know by itself. */
export interface SceneLoader {
  /** Shown in errors, e.g. 'Layers Scene (.zip)'. */
  label: string;
  /**
   * Whether this loader opens the file. `head` is its first 16 bytes; `json`
   * is the parsed file when it is JSON (or the object given to loadScene).
   */
  accepts(head: Uint8Array, name: string, json?: unknown): boolean;
  load(blob: Blob, name: string): Promise<LoadedScene>;
}

/** Anything loadScene() takes. A string is a URL, relative to the page. */
export type SceneSource = string | URL | Blob | Scene | LoadedScene;

const loaders: SceneLoader[] = [];

/** Teach loadScene() a new kind of Scene file. Loaders added later are tried first. */
export function registerSceneLoader(loader: SceneLoader): void {
  if (!loaders.includes(loader)) loaders.unshift(loader);
}

/** For tests: forget a loader. */
export function unregisterSceneLoader(loader: SceneLoader): void {
  const i = loaders.indexOf(loader);
  if (i >= 0) loaders.splice(i, 1);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isBlob = (v: unknown): v is Blob => typeof Blob !== 'undefined' && v instanceof Blob;

function isLoaded(v: unknown): v is LoadedScene {
  return isObject(v) && !('format' in v) && isObject(v.scene);
}

/** The file name at the end of a URL, for messages. */
function nameOfUrl(url: string): string {
  const path = url.split(/[?#]/)[0] ?? url;
  const last = path.split('/').filter(Boolean).pop() ?? url;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function openedAsFile(): boolean {
  return typeof location !== 'undefined' && location.protocol === 'file:';
}

async function fetchBlob(url: string, name: string): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error(
      openedAsFile()
        ? `Could not load "${name}": the page is open as a file, and browsers block that. ` +
            'Run `npx blueprint-sound serve` in your folder and open the address it shows.'
        : `Could not load "${name}". Check the address, and that the server is running.`,
    );
  }
  if (!res.ok) {
    const why = res.status === 404 ? 'it is not there (404)' : `the server answered ${res.status} ${res.statusText}`.trim();
    throw new Error(`Could not load "${name}": ${why}. Check the file name, and that the file is in your page's folder.`);
  }
  return res.blob();
}

function zipHint(head: Uint8Array): boolean {
  return head[0] === 0x50 && head[1] === 0x4b; // "PK"
}

function parseJson(text: string, name: string): unknown {
  const clean = text.replace(/^\uFEFF/, '');
  try {
    return JSON.parse(clean);
  } catch (err) {
    if (/^\s*</.test(clean)) {
      throw new Error(`"${name}" is a web page, not a Scene file. Is the file name right?`);
    }
    throw new Error(`"${name}" is not a Scene file: its JSON has a mistake (${(err as Error).message}).`);
  }
}

function sceneFrom(json: unknown, name: string): LoadedScene {
  try {
    return { scene: parseScene(json) };
  } catch (err) {
    throw new Error(`"${name}" can't be loaded. ${(err as Error).message}`);
  }
}

async function fromBlob(blob: Blob, name: string): Promise<LoadedScene> {
  const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const zip = zipHint(head);
  let json: unknown;
  if (!zip) json = parseJson(await blob.text(), name);
  const loader = loaders.find((l) => l.accepts(head, name, json));
  if (loader) return loader.load(blob, name);
  if (zip) {
    throw new Error(
      `"${name}" is a .zip: a Scene saved with its sounds. This version of blueprint-sound can't open it. ` +
        'Use a .scene.json file instead.',
    );
  }
  return sceneFrom(json, name);
}

async function fromObject(json: Record<string, unknown>): Promise<LoadedScene> {
  const name = typeof json.name === 'string' && json.name ? json.name : 'scene';
  if (loaders.length) {
    const text = JSON.stringify(json);
    const head = new TextEncoder().encode(text.slice(0, 16));
    const loader = loaders.find((l) => l.accepts(head, name, json));
    if (loader) return loader.load(new Blob([text], { type: 'application/json' }), name);
  }
  return sceneFrom(json, name);
}

/**
 * Load one Scene and check it.
 *
 * - a string or URL: a file next to your page (`'calm.scene.json'`) or any address;
 * - a File from `<input type="file">`, or a Blob;
 * - a Scene object already in your code.
 *
 * Errors say what to fix: a wrong file name, a page opened as a file, a
 * mistake in the Scene. Other kinds of Scene files work once a loader for
 * them is registered (registerSceneLoader).
 */
export async function loadScene(source: SceneSource): Promise<LoadedScene> {
  if (isLoaded(source)) return source;
  if (typeof source === 'string' || source instanceof URL) {
    const url = String(source);
    const name = nameOfUrl(url);
    return fromBlob(await fetchBlob(url, name), name);
  }
  if (isBlob(source)) {
    const name = typeof (source as File).name === 'string' && (source as File).name ? (source as File).name : 'scene';
    let blob = source;
    try {
      // Read it once now: a File picked on a phone can't always be read twice.
      blob = new Blob([await source.arrayBuffer()], { type: source.type });
    } catch {
      throw new Error(`Could not read "${name}".`);
    }
    return fromBlob(blob, name);
  }
  if (isObject(source)) return fromObject(source);
  throw new Error(
    `loadScene() needs a file name such as 'calm.scene.json', a File, or a Scene object (a "format": "${SCENE_FORMAT}" object). ` +
      `It got ${source === null ? 'null' : typeof source}.`,
  );
}

/**
 * Load several Scenes at once. Give an array, or an object whose keys are the
 * names you want to use (they become the names in playScenes()):
 *
 *   const scenes = await loadScenes({ calm: 'calm.scene.json', storm: 'storm.scene.json' });
 */
export function loadScenes(sources: readonly SceneSource[]): Promise<LoadedScene[]>;
export function loadScenes<K extends string>(sources: Record<K, SceneSource>): Promise<Record<K, LoadedScene>>;
export async function loadScenes(
  sources: readonly SceneSource[] | Record<string, SceneSource>,
): Promise<LoadedScene[] | Record<string, LoadedScene>> {
  if (Array.isArray(sources)) return Promise.all(sources.map((s) => loadScene(s)));
  if (!isObject(sources)) {
    throw new Error("loadScenes() needs an array of files, or an object such as { calm: 'calm.scene.json' }.");
  }
  const entries = Object.entries(sources);
  const loaded = await Promise.all(entries.map(([, s]) => loadScene(s)));
  return Object.fromEntries(entries.map(([key], i) => [key, loaded[i]!]));
}
