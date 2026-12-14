/**
 * Last step of the root `npm run build`: copies what the package ships besides
 * its own code.
 *
 *   apps/player/dist/        → dist/player/               (for `npx blueprint-sound serve`, T08)
 *   packs/drone-starter/     → dist/packs/drone-starter/  (the Drone Pack's default, T04)
 *
 * The player's own copy of the pack (apps/player/dist/packs/) is left out, so
 * the tarball carries the pack once: `serve` answers /packs/… from dist/packs/
 * when the served folder has no such file. The Pages site keeps the player's copy.
 *
 * Only a pack's web files are copied: pack.json, the files it names, and its
 * licence or credits. Generators, tests and masters stay in the repository.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACK_NOTICE_FILE, SHIPPED_PACKS, licenceProblem, packFiles } from './release-rules.js';

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(pkgDir, '../..');
const dist = join(pkgDir, 'dist');

const problems: string[] = [];

if (!existsSync(join(dist, 'index.js'))) {
  problems.push('dist/index.js is missing: build the package first (npm run build at the repository root).');
}

// The player.
const playerSrc = join(repoDir, 'apps/player/dist');
rmSync(join(dist, 'player'), { recursive: true, force: true });
if (existsSync(join(playerSrc, 'index.html'))) {
  const playerPacks = join(playerSrc, 'packs');
  cpSync(playerSrc, join(dist, 'player'), {
    recursive: true,
    filter: (src) => src !== playerPacks && !src.startsWith(playerPacks + sep),
  });
  console.log('assets: apps/player/dist → dist/player/ (without packs/: serve takes them from dist/packs/)');
} else {
  problems.push('apps/player/dist/index.html is missing: build the player first (npm run build at the repository root).');
}

// The packs. Only each shipped pack's own folder is replaced: dist/packs/ also
// holds the type declarations of src/packs/ (index.d.ts, load.d.ts…).
for (const id of SHIPPED_PACKS) {
  rmSync(join(dist, 'packs', id), { recursive: true, force: true });
  const src = join(repoDir, 'packs', id);
  if (!existsSync(join(src, 'pack.json'))) {
    console.warn(`assets: packs/${id}/pack.json is not in the repository yet, so dist/packs/${id}/ is skipped.`);
    continue;
  }
  let manifest: unknown;
  try {
    manifest = JSON.parse(readFileSync(join(src, 'pack.json'), 'utf8'));
  } catch (err) {
    problems.push(`packs/${id}/pack.json is not valid JSON: ${(err as Error).message}`);
    continue;
  }
  const licence = licenceProblem(`packs/${id}/pack.json`, (manifest as { license?: unknown }).license);
  if (licence) problems.push(licence);
  const { files, problems: packProblems } = packFiles(manifest);
  problems.push(...packProblems.map((p) => `packs/${id}/pack.json: ${p}`));
  const notices = readdirSync(src).filter((f) => PACK_NOTICE_FILE.test(f));
  let copied = 0;
  for (const file of [...files, ...notices]) {
    const from = join(src, file);
    if (!existsSync(from)) {
      problems.push(`packs/${id}/pack.json names ${file}, but packs/${id}/${file} does not exist.`);
      continue;
    }
    const to = join(dist, 'packs', id, file);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to);
    copied++;
  }
  console.log(`assets: packs/${id}/ → dist/packs/${id}/ (${copied} files)`);
}

if (problems.length > 0) {
  for (const p of problems) console.error(`assets: ${p}`);
  process.exit(1);
}
