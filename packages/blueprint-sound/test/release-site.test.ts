import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { orderDocs, renderDoc, rewriteDocUrl } from '../../../scripts/site/docs.js';
import { checkLinks } from '../../../scripts/site/links.js';
import { renderMarkdown, slugify } from '../../../scripts/site/markdown.js';

const html = (md: string) => renderMarkdown(md).html;

describe('site Markdown renderer (T10)', () => {
  it('gives headings GitHub-style ids, unique per page', () => {
    const r = renderMarkdown("# Quickstart\n\n## No sound\n\n## Can't reach SimData?\n\n## No sound\n\n## Step 1 — Install `serve`");
    expect(r.title).toBe('Quickstart');
    expect(r.headings.map((h) => h.id)).toEqual(['quickstart', 'no-sound', 'cant-reach-simdata', 'no-sound-1', 'step-1--install-serve']);
    expect(slugify('Signal lost')).toBe('signal-lost');
  });

  it('renders paragraphs and inline formatting, and escapes HTML', () => {
    expect(html('Use **Chrome**, *not* Safari, and `npx blueprint-sound serve`.')).toBe(
      '<p>Use <strong>Chrome</strong>, <em>not</em> Safari, and <code>npx blueprint-sound serve</code>.</p>',
    );
    expect(html('a <script>alert(1)</script> & snake_case_name, 2 * 3 * 4')).toBe(
      '<p>a &lt;script&gt;alert(1)&lt;/script&gt; &amp; snake_case_name, 2 * 3 * 4</p>',
    );
    expect(html('Press <kbd>Ctrl</kbd> + <kbd>C</kbd>')).toBe('<p>Press <kbd>Ctrl</kbd> + <kbd>C</kbd></p>');
    expect(html('`<b>` stays code')).toBe('<p><code>&lt;b&gt;</code> stays code</p>');
  });

  it('renders links, images and bare URLs', () => {
    expect(html('[**Player**](https://ecal-dxd.github.io/blueprint-sound/player/)')).toBe(
      '<p><a href="https://ecal-dxd.github.io/blueprint-sound/player/"><strong>Player</strong></a></p>',
    );
    expect(html('See https://nodejs.org/.')).toBe('<p>See <a href="https://nodejs.org/">https://nodejs.org/</a>.</p>');
    expect(html('![The player](img/player.png)')).toBe('<p><img src="img/player.png" alt="The player" loading="lazy"></p>');
    expect(html('[x](javascript:alert(1))')).toContain('href="#"');
  });

  it('renders numbered steps with nested bullets and code inside items', () => {
    const out = html(['1. Download SimData.', '2. On macOS:', '   - right-click → **Open**, or', '   - run:', '', '     ```sh', '     xattr -cr /Applications/SimData.app', '     ```', '', '3. Allow incoming connections.'].join('\n'));
    expect(out).toMatch(/^<ol>\n<li><p>Download SimData.<\/p><\/li>/);
    expect(out).toContain('<ul>\n<li><p>right-click → <strong>Open</strong>, or</p></li>');
    expect(out).toContain('<pre><code class="language-sh">xattr -cr /Applications/SimData.app</code></pre>');
    expect(out).toContain('<li><p>Allow incoming connections.</p></li>\n</ol>');
    expect(out.match(/<ol>/g)).toHaveLength(1);
  });

  it('keeps tight lists tight and honours the start number', () => {
    expect(html('- one\n- two')).toBe('<ul>\n<li>one</li>\n<li>two</li>\n</ul>');
    expect(html('3. three\n4. four')).toBe('<ol start="3">\n<li>three</li>\n<li>four</li>\n</ol>');
  });

  it('renders code blocks, quotes, GitHub alerts, tables and rules, and drops comments', () => {
    expect(html('```js\nif (a < b) {}\n```')).toBe('<pre><code class="language-js">if (a &lt; b) {}</code></pre>');
    expect(html('> quoted')).toBe('<blockquote><p>quoted</p></blockquote>');
    expect(html('> [!WARNING]\n> `focus` measures activation.')).toBe(
      '<div class="callout callout-warning"><p class="callout-title">Warning</p><p><code>focus</code> measures activation.</p></div>',
    );
    const table = html('| Signal | Range |\n|---|--:|\n| `calm` | 0–1 |');
    expect(table).toContain('<th>Signal</th><th style="text-align: right">Range</th>');
    expect(table).toContain('<td><code>calm</code></td><td style="text-align: right">0–1</td>');
    expect(html('a\n\n---\n\nb')).toBe('<p>a</p>\n<hr>\n<p>b</p>');
    expect(html('<!-- screenshot: the player -->\nText')).toBe('<p>Text</p>');
    expect(html('<!--\nmulti\nline\n-->\n\nText')).toBe('<p>Text</p>');
  });
});

describe('student docs on the site (T10)', () => {
  const from = 'docs/students/quickstart.md';

  it('turns links between docs into .html pages and keeps anchors', () => {
    expect(rewriteDocUrl('glossary.md', from)).toBe('glossary.html');
    expect(rewriteDocUrl('troubleshooting.md#no-sound', from)).toBe('troubleshooting.html#no-sound');
    expect(rewriteDocUrl('#step-2', from)).toBe('#step-2');
    expect(rewriteDocUrl('img/player.png', from)).toBe('img/player.png');
    expect(rewriteDocUrl('../glossary.md', 'docs/students/recipes/one.md')).toBe('../glossary.html');
  });

  it('turns links to other repository files into GitHub links', () => {
    expect(rewriteDocUrl('../simdata-protocol.md', from)).toBe('https://github.com/ecal-dxd/blueprint-sound/blob/main/docs/simdata-protocol.md');
    expect(rewriteDocUrl('../../packs/drone-starter/', from)).toBe('https://github.com/ecal-dxd/blueprint-sound/tree/main/packs/drone-starter');
    expect(rewriteDocUrl('https://nodejs.org/', from)).toBe('https://nodejs.org/');
  });

  it('orders the docs index: quickstart, troubleshooting, glossary, first sketch, then the rest', () => {
    expect(orderDocs(['zebra', 'glossary', 'first-sketch', 'apple', 'quickstart', 'troubleshooting'])).toEqual([
      'quickstart',
      'troubleshooting',
      'glossary',
      'first-sketch',
      'apple',
      'zebra',
    ]);
  });

  it('renders a full page with the site header and an edit link', () => {
    const doc = renderDoc('# Glossary\n\nWords we use.', 'glossary.md');
    expect(doc.path).toBe('glossary.html');
    expect(doc.title).toBe('Glossary');
    expect(doc.html).toContain('<title>Glossary · Blueprint Sound</title>');
    expect(doc.html).toContain('href="../style.css"');
    expect(doc.html).toContain('href="../player/"');
    expect(doc.html).toContain('blob/main/docs/students/glossary.md');
  });
});

describe('site link check (T10)', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('finds missing files and anchors, and ignores external links', () => {
    dir = mkdtempSync(join(tmpdir(), 'bps-site-'));
    mkdirSync(join(dir, 'docs'));
    mkdirSync(join(dir, 'player'));
    writeFileSync(join(dir, 'player', 'index.html'), '<p>player</p>');
    writeFileSync(join(dir, 'docs', 'glossary.html'), '<h2 id="signal-lost">Signal lost</h2>');
    writeFileSync(
      join(dir, 'index.html'),
      [
        '<a href="player/">ok</a>',
        '<a href="docs/glossary.html#signal-lost">ok</a>',
        '<a href="https://example.com/">external</a>',
        '<a href="docs/glossary.html#focus">missing anchor</a>',
        '<a href="docs/quickstart.html">missing file</a>',
        '<a href="#top">missing local anchor</a>',
        '<img src="../outside.png">',
      ].join('\n'),
    );
    expect(checkLinks(dir).sort()).toEqual([
      'index.html → #top: no such anchor',
      'index.html → ../outside.png: points outside the site',
      'index.html → docs/glossary.html#focus: no such anchor',
      'index.html → docs/quickstart.html: no such file',
    ]);
  });
});
