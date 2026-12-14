/**
 * Builds the GitHub Pages site into site/dist/ (ticket T10). Run `npm run build` first.
 *
 *   site/*             → /            landing page, style, icon
 *   apps/player/dist/  → /player/
 *   apps/bridge/dist/  → /bridge/
 *   docs/students/*.md → /docs/*.html (student docs, T11), plus /docs/index.html
 *   docs/students/examples/<name>/ → /docs/examples/<name>/ and /docs/examples/<name>.zip
 *
 * Then checks every relative link and #anchor. Broken links are warnings (they
 * show on the pull request in CI), because pages from other tickets land
 * during the sprint; `--strict` makes them errors.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCS_SOURCE, type DocPage, docsIndex, orderDocs, renderDoc } from './site/docs.js';
import { zipExamples } from './site/examples.js';
import { checkLinks } from './site/links.js';

const repoDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const siteSrc = join(repoDir, 'site');
const out = join(siteSrc, 'dist');
const strict = process.argv.includes('--strict');
const inCi = process.env.GITHUB_ACTIONS === 'true';

const errors: string[] = [];
const warnings: string[] = [];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1. Landing page and shared files.
for (const entry of readdirSync(siteSrc)) {
  if (entry === 'dist') continue;
  cpSync(join(siteSrc, entry), join(out, entry), { recursive: true });
}

// 2. The apps.
for (const app of ['player', 'bridge']) {
  const built = join(repoDir, 'apps', app, 'dist');
  if (existsSync(join(built, 'index.html'))) cpSync(built, join(out, app), { recursive: true });
  else errors.push(`apps/${app}/dist/index.html is missing: run npm run build first.`);
}

// 3. Student docs.
const docsSrc = join(repoDir, DOCS_SOURCE);
const docsOut = join(out, 'docs');
mkdirSync(docsOut, { recursive: true });
const topLevel: DocPage[] = [];
let readme: DocPage | undefined;
const walk = (dir: string): void => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const from = join(dir, entry.name);
    const rel = relative(docsSrc, from).split(sep).join('/');
    if (entry.isDirectory()) {
      walk(from);
    } else if (entry.name.endsWith('.md')) {
      const doc = renderDoc(readFileSync(from, 'utf8'), rel);
      if (rel.toLowerCase() === 'readme.md') {
        readme = doc;
        continue;
      }
      mkdirSync(dirname(join(docsOut, doc.path)), { recursive: true });
      writeFileSync(join(docsOut, doc.path), doc.html);
      if (!rel.includes('/')) topLevel.push(doc);
    } else {
      mkdirSync(dirname(join(docsOut, rel)), { recursive: true });
      cpSync(from, join(docsOut, rel));
    }
  }
};
if (existsSync(docsSrc)) walk(docsSrc);
else warnings.push(`${DOCS_SOURCE}/ is not in the repository yet (T11): docs/ only has an index page.`);
const order = orderDocs(topLevel.map((d) => d.path.replace(/\.html$/, '')));
const ordered = order.map((name) => topLevel.find((d) => d.path === `${name}.html`)!);
writeFileSync(join(docsOut, 'index.html'), docsIndex(ordered, readme));
const zips = existsSync(docsSrc) ? zipExamples(docsSrc, docsOut) : [];

// 4. Links.
const broken = checkLinks(out);
(strict ? errors : warnings).push(...broken.map((b) => `Broken link: ${b}`));

// Report.
const count = (dir: string): number =>
  readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(join(dir, e.name)) : 1), 0);
console.log(`site: built site/dist/ (${count(out)} files; docs: ${ordered.map((d) => d.path).join(', ') || 'none yet'}; example downloads: ${zips.length})`);
for (const w of warnings) {
  console.warn(`site: warning: ${w}`);
  if (inCi) console.log(`::warning title=Site build::${w}`);
}
for (const e of errors) {
  console.error(`site: error: ${e}`);
  if (inCi) console.log(`::error title=Site build::${e}`);
}
if (errors.length > 0) process.exit(1);
