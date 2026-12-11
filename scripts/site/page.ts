/** The HTML shell shared by the generated pages of the site (docs). site/index.html follows the same layout by hand. */
import { escapeHtml } from './markdown.js';

export const REPO_URL = 'https://github.com/ecal-dxd/blueprint-sound';

export interface PageOptions {
  title: string;
  /** HTML of the main content. */
  body: string;
  /** Relative path from the page to the site root, e.g. '../'. */
  root: string;
  /** Repository path of the source, for the "Edit on GitHub" link. */
  source?: string;
  description?: string;
}

export function page({ title, body, root, source, description }: PageOptions): string {
  const edit = source ? `<a href="${REPO_URL}/blob/main/${escapeHtml(source)}">Edit this page on GitHub</a> · ` : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${escapeHtml(title)} · Blueprint Sound</title>
${description ? `  <meta name="description" content="${escapeHtml(description)}">\n` : ''}  <link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="${root}style.css">
</head>
<body>
  <a class="skip" href="#content">Skip to content</a>
  <header class="site-header">
    <a class="brand" href="${root}">Blueprint Sound</a>
    <nav aria-label="Site">
      <a href="${root}player/">Player</a>
      <a href="${root}bridge/">Bridge</a>
      <a href="${root}docs/">Docs</a>
    </nav>
  </header>
  <main id="content" class="doc">
${body}
  </main>
  <footer class="site-footer">
    <p>${edit}<a href="${REPO_URL}">Source on GitHub</a> · Code MIT · Sounds CC0</p>
  </footer>
</body>
</html>
`;
}
