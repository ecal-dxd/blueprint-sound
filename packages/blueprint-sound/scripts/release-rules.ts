/**
 * Release rules for the npm package (ticket T10), shared by scripts/assets.ts
 * (which copies packs into dist/) and scripts/release-check.ts (which checks
 * the tarball `npm pack` would publish). Pure functions: no file system here,
 * so tests can feed them made-up tarballs.
 */

export type Level = 'ok' | 'info' | 'warning' | 'error';

export interface Finding {
  level: Level;
  message: string;
}

export interface RequiredFile {
  /** Path inside the tarball. */
  path: string;
  /** What to do when it is missing. */
  hint?: string;
  /**
   * Repository path of the source this file is built from. While that source
   * does not exist yet (its ticket has not landed), `--allow-pending` turns
   * the missing file into a warning.
   */
  source?: string;
  ticket?: string;
}

export const REQUIRED_FILES: readonly RequiredFile[] = [
  { path: 'package.json' },
  { path: 'LICENSE' },
  { path: 'dist/index.js', hint: 'Run npm run build at the repository root.' },
  { path: 'dist/index.d.ts', hint: 'Run npm run build at the repository root.' },
  { path: 'dist/blueprint-sound.iife.js', hint: 'Run npm run build at the repository root.' },
  { path: 'dist/bio-schema.json', hint: 'Run npm run build at the repository root.' },
  { path: 'dist/player/index.html', hint: 'Run npm run build at the repository root: it builds the player and copies it.' },
  {
    path: 'dist/packs/drone-starter/pack.json',
    hint: 'Run npm run build at the repository root: it copies packs/drone-starter/.',
    source: 'packs/drone-starter/pack.json',
    ticket: 'T09',
  },
  {
    path: 'dist/node/cli.js',
    hint: 'Run npm run build at the repository root: it builds src/node/cli.ts.',
    source: 'packages/blueprint-sound/src/node/cli.ts',
    ticket: 'T08',
  },
  { path: 'bin/blueprint-sound.js' },
  // The optional Tone.js add-on (blueprint-sound/tonejs).
  { path: 'dist/tonejs.js', hint: 'Run npm run build at the repository root: it builds src/tonejs/.' },
  { path: 'dist/tonejs/index.d.ts', hint: 'Run npm run build at the repository root: it builds src/tonejs/.' },
  { path: 'dist/tonejs.iife.js', hint: 'Run npm run build at the repository root: it builds src/tonejs/.' },
];

/** Packs copied into dist/packs/ by the build. */
export const SHIPPED_PACKS: readonly string[] = ['drone-starter'];

/** Warn when the gzipped tarball is bigger than this. */
export const SIZE_WARNING_BYTES = 10_000_000;

/** Sound and MIDI files: each must sit in a pack whose licence passed. */
export const SOUND_FILE = /\.(wav|wave|mp3|ogg|oga|opus|flac|aif|aiff|aifc|m4a|aac|caf|webm|mid|midi)$/i;

/** Files kept next to pack.json when a pack is copied: licence and credits. */
export const PACK_NOTICE_FILE = /^(licen[cs]e|copying|credits|attribution|readme)(\.(txt|md))?$/i;

// ---------------------------------------------------------------------------
// Licences (ADR 0002: only CC0 or CC-BY sounds are published)
// ---------------------------------------------------------------------------

const CC0 = /^CC0(-1\.0)?$/;
const CC_BY = /^CC-BY(-[1-4]\.0)?$/;

export type LicenceKind = 'cc0' | 'cc-by';

/** 'cc0', 'cc-by', or null when the licence may not be published. */
export function licenceKind(licence: unknown): LicenceKind | null {
  if (typeof licence !== 'string') return null;
  const id = licence.trim().toUpperCase().replace(/\s+/g, '-');
  if (CC0.test(id)) return 'cc0';
  if (CC_BY.test(id)) return 'cc-by';
  return null;
}

export function licenceProblem(where: string, licence: unknown): string | null {
  if (licenceKind(licence) !== null) return null;
  const shown = typeof licence === 'string' ? `"${licence}"` : 'no licence';
  return `${where} has ${shown}. Only CC0 (CC0-1.0) or CC-BY (e.g. CC-BY-4.0) sounds may be published (ADR 0002).`;
}

// ---------------------------------------------------------------------------
// Pack manifests
// ---------------------------------------------------------------------------

export interface PackFiles {
  /** Paths relative to the pack folder: pack.json and every file it names. */
  files: string[];
  problems: string[];
}

function safeRelativePath(p: string): boolean {
  if (p === '' || p.startsWith('/') || p.includes('\\') || /^[a-z]+:/i.test(p)) return false;
  return !p.split('/').some((part) => part === '..' || part === '');
}

/** The files a pack needs on the web, read from its pack.json. */
export function packFiles(manifest: unknown): PackFiles {
  const problems: string[] = [];
  const files = new Set<string>(['pack.json']);
  const add = (value: unknown, where: string) => {
    if (typeof value !== 'string') {
      problems.push(`${where} must be a file path.`);
    } else if (!safeRelativePath(value)) {
      problems.push(`${where} "${value}" must be a path inside the pack folder (no "..", no leading "/").`);
    } else {
      files.add(value);
    }
  };

  if (typeof manifest !== 'object' || manifest === null) {
    return { files: [...files], problems: ['pack.json must be a JSON object.'] };
  }
  const m = manifest as Record<string, unknown>;
  if (m.format !== 'blueprint-sound/pack') problems.push('pack.json "format" must be "blueprint-sound/pack".');
  if (!Array.isArray(m.layers) || m.layers.length === 0) {
    problems.push('pack.json needs at least one layer.');
  } else {
    m.layers.forEach((layer, i) => add((layer as { file?: unknown } | null)?.file, `layers[${i}].file`));
  }
  if (m.oneshots !== undefined) {
    if (typeof m.oneshots !== 'object' || m.oneshots === null) {
      problems.push('pack.json "oneshots" must map event names to lists of files.');
    } else {
      for (const [event, list] of Object.entries(m.oneshots)) {
        if (!Array.isArray(list)) problems.push(`oneshots["${event}"] must be a list of files.`);
        else list.forEach((f, i) => add(f, `oneshots["${event}"][${i}]`));
      }
    }
  }
  return { files: [...files], problems };
}

// ---------------------------------------------------------------------------
// The tarball check
// ---------------------------------------------------------------------------

export interface TarballFile {
  path: string;
  size: number;
}

export interface ReleaseInput {
  name: string;
  version: string;
  /** From `npm pack --dry-run --json`. */
  files: TarballFile[];
  /** Gzipped size in bytes. */
  size: number;
  unpackedSize: number;
  /** Reads a file of the tarball (from the package folder). */
  readFile(path: string): string;
  /** Hash of a file of the tarball, to spot duplicates. Optional. */
  hashFile?(path: string): string;
  /** Does this repository path exist? (pending checks) */
  repoHas(path: string): boolean;
  /** packs/<id>/pack.json files in the repository. */
  repoPacks: { path: string; text: string }[];
  /** Missing files whose source has not landed yet become warnings. */
  allowPending?: boolean;
  /** Extra rules for `npm publish`: version 1 or more, a README. */
  publish?: boolean;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(1)} kB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function dirOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i + 1);
}

function parseJson(text: string): { value?: unknown; error?: string } {
  try {
    return { value: JSON.parse(text) };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

/** The script tag build (global `BlueprintSound`). */
export const CDN_SCRIPT = 'dist/blueprint-sound.iife.js';

/** Every script tag build: the package, and the Tone.js add-on (global `BlueprintSoundToneJs`). */
export const CDN_SCRIPTS: readonly string[] = [CDN_SCRIPT, 'dist/tonejs.iife.js'];

/** Up to five non-ASCII characters in `text`, as U+XXXX, each once. */
export function nonAscii(text: string): string[] {
  const found = new Set<string>();
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code > 0x7f) found.add(`U+${code.toString(16).toUpperCase().padStart(4, '0')}`);
    if (found.size === 5) break;
  }
  return [...found];
}

/** Relative module paths a declaration file imports or re-exports ('./packs/index.js'). */
export function relativeImports(text: string): string[] {
  const found = new Set<string>();
  const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm;
  for (const match of text.matchAll(pattern)) found.add(match[1]!);
  return [...found];
}

/** Join a relative module path to the folder of the file that imports it. */
function joinPath(fromFile: string, spec: string): string | null {
  const parts = dirOf(fromFile).split('/').filter(Boolean);
  for (const part of spec.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join('/');
}

/** Tarball paths where TypeScript looks for the declarations of `spec`, imported from `fromFile`. */
export function declarationCandidates(fromFile: string, spec: string): string[] {
  const path = joinPath(fromFile, spec);
  if (path === null) return [];
  if (/\.json$/.test(path)) return [path];
  if (/\.(m|c)?js$/.test(path)) return [path.replace(/\.(m|c)?js$/, (ext) => `.d.${ext.slice(1, -2)}ts`)];
  return [`${path}.d.ts`, `${path}/index.d.ts`];
}

export function checkRelease(input: ReleaseInput): Finding[] {
  const out: Finding[] = [];
  const ok = (message: string) => out.push({ level: 'ok', message });
  const info = (message: string) => out.push({ level: 'info', message });
  const warn = (message: string) => out.push({ level: 'warning', message });
  const fail = (message: string) => out.push({ level: 'error', message });

  const inTarball = new Set(input.files.map((f) => f.path));

  // 1. Required files.
  let present = 0;
  for (const req of REQUIRED_FILES) {
    if (inTarball.has(req.path)) {
      present++;
      continue;
    }
    const pending = req.source !== undefined && !input.repoHas(req.source);
    if (pending && input.allowPending && !input.publish) {
      warn(`Pending (${req.ticket}): ${req.path} is not in the tarball because ${req.source} is not in the repository yet.`);
    } else {
      fail(`Missing from the tarball: ${req.path}.${req.hint ? ` ${req.hint}` : ''}`);
    }
  }
  if (present === REQUIRED_FILES.length) ok(`All ${present} required files are in the tarball.`);

  // 1b. The CDN script loads with a plain <script> tag, often on a page with no
  // charset, where the browser reads it as Latin-1: any non-ASCII byte (a raw ♯ or
  // a BOM in a regex) then changes meaning or breaks the global. Write \u escapes.
  for (const script of CDN_SCRIPTS) {
    if (!inTarball.has(script)) continue;
    const bad = nonAscii(input.readFile(script));
    if (bad.length > 0) fail(`${script} has non-ASCII text (${bad.join(', ')}). Write it as \\u escapes in the source.`);
    else ok(`${script} is plain ASCII.`);
  }

  // 1c. Type declarations: every relative import in a .d.ts must reach a file
  // in the tarball. When one does not (a build step deleted dist/packs/*.d.ts),
  // TypeScript drops those exports without a word and students get
  // "has no exported member 'loadPack'".
  const declarations = input.files.filter((f) => /\.d\.(m|c)?ts$/.test(f.path));
  if (declarations.length > 0) {
    const broken: string[] = [];
    let imports = 0;
    for (const file of declarations) {
      for (const spec of relativeImports(input.readFile(file.path))) {
        imports++;
        const candidates = declarationCandidates(file.path, spec);
        if (!candidates.some((c) => inTarball.has(c))) broken.push(`${file.path} imports ${spec}, but ${candidates[0] ?? spec} is not in the tarball`);
      }
    }
    if (broken.length > 0) {
      const more = broken.length > 3 ? ` (and ${broken.length - 3} more)` : '';
      fail(`Type declarations point to missing files, so TypeScript users would miss exports: ${broken.slice(0, 3).join('; ')}${more}. Check that the build does not delete them.`);
    } else {
      ok(`Type declarations are complete: ${declarations.length} files, ${imports} imports between them.`);
    }
  }

  // 2. Packs in the tarball: licence, readable manifest, every file present.
  const packDirs = new Map<string, boolean>(); // folder → licence passed
  const packSummaries: string[] = [];
  let licenceErrors = 0;
  for (const file of input.files) {
    if (!file.path.endsWith('/pack.json') && file.path !== 'pack.json') continue;
    const dir = dirOf(file.path);
    const parsed = parseJson(input.readFile(file.path));
    if (parsed.error !== undefined) {
      fail(`${file.path} is not valid JSON: ${parsed.error}`);
      packDirs.set(dir, false);
      continue;
    }
    const manifest = parsed.value as { id?: unknown; license?: unknown };
    const problem = licenceProblem(file.path, manifest?.license);
    if (problem) {
      fail(problem);
      licenceErrors++;
    }
    packDirs.set(dir, problem === null);
    const { files, problems } = packFiles(manifest);
    for (const p of problems) fail(`${file.path}: ${p}`);
    for (const f of files) {
      if (!inTarball.has(dir + f)) fail(`${file.path} names ${f}, but ${dir + f} is not in the tarball.`);
    }
    if (problem === null) packSummaries.push(`${file.path} (${String(manifest.license)})`);
    if (licenceKind(manifest?.license) === 'cc-by' && !input.files.some((f) => dirOf(f.path) === dir && PACK_NOTICE_FILE.test(f.path.slice(dir.length)))) {
      warn(`${file.path} is CC-BY: add a LICENSE.txt or CREDITS.md next to it that credits the authors.`);
    }
  }

  // 3. Packs in the repository (packs/*/pack.json), shipped or not.
  for (const pack of input.repoPacks) {
    const parsed = parseJson(pack.text);
    if (parsed.error !== undefined) {
      fail(`${pack.path} is not valid JSON: ${parsed.error}`);
      continue;
    }
    const licence = (parsed.value as { license?: unknown } | null)?.license;
    const problem = licenceProblem(pack.path, licence);
    if (problem) {
      fail(problem);
      licenceErrors++;
    } else {
      packSummaries.push(`${pack.path} (${String(licence)})`);
    }
  }
  if (packSummaries.length > 0 && licenceErrors === 0) {
    ok(`Licences are CC0 or CC-BY: ${packSummaries.join(', ')}.`);
  }

  // 4. Every sound file belongs to a pack whose licence passed.
  for (const file of input.files) {
    if (!SOUND_FILE.test(file.path)) continue;
    if (packFolderOf(file.path, packDirs) === undefined) fail(`${file.path} is a sound file outside any pack: put it in a pack with a CC0 or CC-BY pack.json, or leave it out.`);
  }

  // 5. Version and README.
  const major = Number(input.version.split('.')[0]);
  if (!(major >= 1)) {
    const message = `Version is ${input.version}. Set it to 1.0.0 before publishing (docs/release.md).`;
    if (input.publish) fail(message);
    else info(message);
  }
  if (!inTarball.has('README.md')) {
    const message = 'README.md is missing from the tarball, so the npm page would be empty.';
    if (input.publish) fail(message);
    else warn(message);
  }

  // 6. Size, with a breakdown and duplicates.
  const sizeLine = `Tarball ${formatBytes(input.size)} (unpacked ${formatBytes(input.unpackedSize)}, ${input.files.length} files).`;
  if (input.size > SIZE_WARNING_BYTES) warn(`${sizeLine} That is above ${formatBytes(SIZE_WARNING_BYTES)}: every npx run downloads it.`);
  else info(sizeLine);
  const folders = sizeByFolder(input.files);
  const shown = folders.slice(0, 5).map(([dir, bytes]) => `${dir} ${formatBytes(bytes)}`);
  const rest = folders.slice(5).reduce((sum, [, bytes]) => sum + bytes, 0);
  if (rest > 0) shown.push(`other ${formatBytes(rest)}`);
  info(`Unpacked, by folder: ${shown.join(', ')}.`);

  if (input.hashFile) {
    const dupes = duplicates(input.files, input.hashFile);
    if (dupes.wasted > 0) {
      const extra = dupes.groups.reduce((n, g) => n + g.length - 1, 0);
      warn(`${extra} files are exact copies of others (${formatBytes(dupes.wasted)} extra), e.g. ${dupes.groups[0]!.join(' = ')}.`);
    }
  }
  return out;
}

/** The pack folder holding this path: true if its licence passed, undefined if none. */
function packFolderOf(path: string, packDirs: Map<string, boolean>): boolean | undefined {
  let dir = dirOf(path);
  for (;;) {
    if (packDirs.has(dir)) return packDirs.get(dir);
    if (dir === '') return undefined;
    dir = dirOf(dir.slice(0, -1));
  }
}

/** Unpacked bytes per folder, two levels deep (dist/player/, dist/packs/, …); dist/* = files directly in dist/. */
export function sizeByFolder(files: TarballFile[]): [string, number][] {
  const sizes = new Map<string, number>();
  for (const f of files) {
    const parts = f.path.split('/');
    const key = parts.length === 1 ? './*' : parts.length === 2 ? `${parts[0]}/*` : `${parts[0]}/${parts[1]}/`;
    sizes.set(key, (sizes.get(key) ?? 0) + f.size);
  }
  return [...sizes].sort((a, b) => b[1] - a[1]);
}

const DUPLICATE_MIN_BYTES = 10_000;

export function duplicates(files: TarballFile[], hashFile: (path: string) => string): { groups: string[][]; wasted: number } {
  const bySize = new Map<number, TarballFile[]>();
  for (const f of files) {
    if (f.size < DUPLICATE_MIN_BYTES) continue;
    bySize.set(f.size, [...(bySize.get(f.size) ?? []), f]);
  }
  const groups: string[][] = [];
  let wasted = 0;
  for (const same of bySize.values()) {
    if (same.length < 2) continue;
    const byHash = new Map<string, string[]>();
    for (const f of same) {
      const h = hashFile(f.path);
      byHash.set(h, [...(byHash.get(h) ?? []), f.path]);
    }
    for (const paths of byHash.values()) {
      if (paths.length < 2) continue;
      groups.push(paths.sort());
      wasted += same[0]!.size * (paths.length - 1);
    }
  }
  groups.sort((a, b) => a[0]!.localeCompare(b[0]!));
  return { groups, wasted };
}
