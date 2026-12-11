/** Student docs (docs/students/, ticket T11) → docs/ on the site. */
import { posix } from 'node:path';
import { escapeHtml, renderMarkdown } from './markdown.js';
import { REPO_URL, page } from './page.js';

export const DOCS_SOURCE = 'docs/students';

/** The order of the docs index; other pages follow alphabetically. */
export const DOC_ORDER = ['quickstart', 'troubleshooting', 'glossary', 'first-sketch'];

/**
 * Rewrites a URL found in `fromFile` (a repository path inside docs/students/):
 * links to other docs become .html pages, files next to the docs stay relative,
 * and anything else in the repository becomes a link to GitHub.
 */
export function rewriteDocUrl(url: string, fromFile: string): string {
  if (url === '' || url.startsWith('#') || url.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  const hashAt = url.indexOf('#');
  const path = hashAt < 0 ? url : url.slice(0, hashAt);
  const hash = hashAt < 0 ? '' : url.slice(hashAt);
  if (path === '') return url;

  const fromDir = posix.dirname(fromFile);
  const resolved = path.startsWith('/') ? posix.normalize(path.slice(1)) : posix.normalize(posix.join(fromDir, path));
  if (resolved.startsWith('..')) return url;

  const root = `${DOCS_SOURCE}/`;
  if (resolved.startsWith(root) || resolved === DOCS_SOURCE) {
    let rel = posix.relative(fromDir, resolved) || '.';
    if (path.endsWith('/') && !rel.endsWith('/')) rel += '/';
    rel = rel.replace(/(^|\/)README\.md$/i, '$1index.html').replace(/\.md$/i, '.html');
    return rel + hash;
  }
  const kind = path.endsWith('/') ? 'tree' : 'blob';
  return `${REPO_URL}/${kind}/main/${resolved.replace(/\/$/, '')}${hash}`;
}

/** Doc names (without .md) in index order. */
export function orderDocs(names: string[]): string[] {
  const rank = (n: string) => {
    const i = DOC_ORDER.indexOf(n);
    return i < 0 ? DOC_ORDER.length : i;
  };
  return [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export interface DocPage {
  /** Output path relative to the site's docs/ folder, e.g. 'quickstart.html'. */
  path: string;
  title: string;
  summary: string | null;
  html: string;
}

/** Renders one Markdown file of docs/students/ (relPath relative to it) into a full page. */
export function renderDoc(markdown: string, relPath: string): DocPage {
  const source = `${DOCS_SOURCE}/${relPath}`;
  const rendered = renderMarkdown(markdown, { rewriteUrl: (url) => rewriteDocUrl(url, source) });
  const depth = relPath.split('/').length - 1;
  const root = '../'.repeat(depth + 1);
  const fallback = posix.basename(relPath, '.md').replace(/[-_]/g, ' ');
  const title = rendered.title ?? fallback[0]!.toUpperCase() + fallback.slice(1);
  const path = relPath.replace(/(^|\/)README\.md$/i, '$1index.html').replace(/\.md$/i, '.html');
  return {
    path,
    title,
    summary: rendered.summary,
    html: page({ title, body: rendered.html, root, source, description: rendered.summary ?? undefined }),
  };
}

/** docs/index.html: an optional README first, then the list of pages. */
export function docsIndex(pages: DocPage[], readme?: DocPage): string {
  const list = pages
    .map((p) => `<li><a href="${escapeHtml(p.path)}">${escapeHtml(p.title)}</a>${p.summary ? `<br><span class="muted">${escapeHtml(shorten(p.summary))}</span>` : ''}</li>`)
    .join('\n');
  const intro = readme
    ? readme.html.slice(readme.html.indexOf('<main'), readme.html.indexOf('</main>')).replace(/^<main[^>]*>/, '')
    : '<h1>Student docs</h1>';
  const body = pages.length > 0 ? `<ul class="doc-list">\n${list}\n</ul>` : '<p>The student docs are on their way.</p>';
  return page({ title: readme?.title ?? 'Student docs', body: `${intro}\n${body}`, root: '../', source: readme ? `${DOCS_SOURCE}/README.md` : undefined });
}

function shorten(text: string, max = 160): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}
