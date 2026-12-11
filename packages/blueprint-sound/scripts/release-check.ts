/**
 * Checks what `npm publish` would upload, before it is too late to take back.
 *
 *   npm run release:check                     the full check (run it before publishing)
 *   npm run release:check -- --allow-pending  CI during the sprint: files whose ticket
 *                                             has not landed yet are warnings
 *   --publish                                 run by `npm publish` (prepublishOnly):
 *                                             also needs version >= 1.0.0 and a README
 *
 * Run `npm run build` at the repository root first. Rules: scripts/release-rules.ts.
 */
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRelease, type Finding, type TarballFile } from './release-rules.js';

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = resolve(pkgDir, '../..');
const args = process.argv.slice(2);
const allowPending = args.includes('--allow-pending');
const publish = args.includes('--publish');

interface PackResult {
  name: string;
  version: string;
  size: number;
  unpackedSize: number;
  files: TarballFile[];
}

function dryRunPack(): PackResult {
  // --ignore-scripts: never run prepack/prepublish hooks from inside the check.
  const stdout = execSync('npm pack --dry-run --json --ignore-scripts', {
    cwd: pkgDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const start = stdout.indexOf('[');
  const parsed = JSON.parse(stdout.slice(start)) as PackResult[];
  const result = parsed[0];
  if (!result) throw new Error('npm pack --dry-run returned nothing.');
  return result;
}

function repoPacks(): { path: string; text: string }[] {
  const packsDir = join(repoDir, 'packs');
  if (!existsSync(packsDir)) return [];
  return readdirSync(packsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(packsDir, d.name, 'pack.json')))
    .map((d) => ({ path: `packs/${d.name}/pack.json`, text: readFileSync(join(packsDir, d.name, 'pack.json'), 'utf8') }));
}

const SYMBOL: Record<Finding['level'], string> = { ok: '✓', info: '·', warning: '!', error: '✗' };

function report(findings: Finding[]): void {
  const inCi = process.env.GITHUB_ACTIONS === 'true';
  for (const f of findings) {
    console.log(`  ${SYMBOL[f.level]} ${f.message}`);
    if (inCi && (f.level === 'warning' || f.level === 'error')) console.log(`::${f.level} title=Release check::${f.message}`);
  }
}

const pack = dryRunPack();
const mode = publish ? ' (before npm publish)' : allowPending ? ' (pending tickets allowed)' : '';
console.log(`Release check for ${pack.name}@${pack.version}${mode}`);

const findings = checkRelease({
  name: pack.name,
  version: pack.version,
  files: pack.files,
  size: pack.size,
  unpackedSize: pack.unpackedSize,
  readFile: (p) => readFileSync(join(pkgDir, p), 'utf8'),
  hashFile: (p) => createHash('sha256').update(readFileSync(join(pkgDir, p))).digest('hex'),
  repoHas: (p) => existsSync(join(repoDir, p)),
  repoPacks: repoPacks(),
  allowPending,
  publish,
});
report(findings);

const errors = findings.filter((f) => f.level === 'error').length;
const warnings = findings.filter((f) => f.level === 'warning').length;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
if (errors > 0) {
  console.log(`\nRelease check failed: ${plural(errors, 'problem')}${warnings ? `, ${plural(warnings, 'warning')}` : ''}. Do not publish.`);
  process.exit(1);
}
console.log(`\nRelease check passed${warnings ? ` with ${plural(warnings, 'warning')}` : ''}.`);
