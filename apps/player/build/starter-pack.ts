// Vite plugin: serve and copy the repository's starter pack (packs/drone-starter/,
// ticket T09) next to the player, at ./packs/drone-starter/, so the Drone Pack
// loads it from the same place on GitHub Pages, from `serve`, and in dev.
// Only pack.json, the licence and the files pack.json names are copied: the
// generator, masters and tests stay out of the build.
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, relative, sep } from 'node:path';
import type { Plugin } from 'vite';

export const PACK_URL_PATH = 'packs/drone-starter/';

/** The files of a pack folder that belong in a web build, relative to the folder. */
export function packWebFiles(manifest: unknown, existing: (file: string) => boolean = () => true): string[] {
  const m = manifest as { layers?: { file?: unknown }[]; oneshots?: Record<string, unknown> } | null;
  const files = new Set<string>(['pack.json']);
  for (const layer of m?.layers ?? []) if (typeof layer.file === 'string') files.add(layer.file);
  for (const list of Object.values(m?.oneshots ?? {})) {
    if (Array.isArray(list)) for (const f of list) if (typeof f === 'string') files.add(f);
  }
  for (const licence of ['LICENSE.txt', 'LICENSE', 'LICENSE.md']) if (existing(licence)) files.add(licence);
  // Never let a manifest reach outside its folder.
  return [...files].filter((f) => {
    const n = normalize(f);
    return !n.startsWith('..') && !n.startsWith(sep) && !/^[a-z]+:/i.test(f);
  });
}

const MIME: Record<string, string> = {
  '.json': 'application/json',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

export function starterPack(packDir: string): Plugin {
  const manifestPath = join(packDir, 'pack.json');
  const list = () => {
    if (!existsSync(manifestPath)) return null;
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as unknown;
    return packWebFiles(manifest, (f) => existsSync(join(packDir, f)));
  };

  return {
    name: 'blueprint-sound-starter-pack',

    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = decodeURIComponent((req.url ?? '').split('?')[0] ?? '');
        const at = url.indexOf(`/${PACK_URL_PATH}`);
        if (at < 0) return next();
        const file = url.slice(at + PACK_URL_PATH.length + 1);
        const files = list();
        if (!files || !files.includes(file)) return next();
        const path = join(packDir, file);
        if (relative(packDir, path).startsWith('..')) return next();
        res.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream');
        res.end(await readFile(path));
      });
    },

    generateBundle() {
      const files = list();
      if (!files) {
        this.warn(`No starter pack at ${packDir} yet (ticket T09): the build has no ${PACK_URL_PATH}.`);
        return;
      }
      for (const file of files) {
        const path = join(packDir, file);
        if (!existsSync(path)) {
          this.warn(`The starter pack names ${file}, which is missing.`);
          continue;
        }
        this.emitFile({ type: 'asset', fileName: `${PACK_URL_PATH}${file}`, source: readFileSync(path) });
      }
    },
  };
}
