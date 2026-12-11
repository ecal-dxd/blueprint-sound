/**
 * A small Markdown renderer for the student docs (ticket T10). No dependencies.
 *
 * Covers what docs/students/ uses: headings with GitHub-style ids, paragraphs,
 * bullet and numbered lists (nested, with code blocks inside items), fenced
 * code, inline code, bold, italic, strikethrough, links, images, bare URLs,
 * blockquotes and GitHub alerts (> [!NOTE]), pipe tables, horizontal rules and
 * HTML comments (dropped). Any other HTML is shown as text, except a few inline
 * tags such as <kbd>.
 */

export interface RenderOptions {
  /** Rewrite the URL of a link or an image (e.g. guide.md → guide.html). */
  rewriteUrl?: (url: string, kind: 'link' | 'image') => string;
}

export interface Heading {
  level: number;
  text: string;
  id: string;
}

export interface Rendered {
  html: string;
  /** Text of the first level-1 heading. */
  title: string | null;
  /** Text of the first paragraph, for summaries. */
  summary: string | null;
  headings: Heading[];
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Plain text of an HTML fragment. */
export function textOf(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

/** GitHub's heading ids: lowercase, punctuation dropped, each space a hyphen. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

export function renderMarkdown(source: string, options: RenderOptions = {}): Rendered {
  const r = new Renderer(options);
  const lines = source.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const html = r.blocks(lines, false);
  return { html, title: r.title, summary: r.summary, headings: r.headings };
}

// ---------------------------------------------------------------------------

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*$/;
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const QUOTE = /^ {0,3}>/;
const COMMENT = /^ {0,3}<!--/;
const LIST_ITEM = /^( *)([-*+]|\d{1,9}[.)])( +|$)(.*)$/;
const TABLE_RULE = /^ {0,3}\|?(?: *:?-+:? *\|)+(?: *:?-+:? *)?\|? *$|^ {0,3}\|? *:?-+:? *\| *$/;
const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i;

const isBlank = (line: string) => line.trim() === '';
const indentOf = (line: string) => line.length - line.trimStart().length;

function isListItem(line: string): RegExpExecArray | null {
  if (RULE.test(line)) return null;
  return LIST_ITEM.exec(line);
}

function startsBlock(line: string): boolean {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || COMMENT.test(line) || isListItem(line) !== null;
}

function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

class Renderer {
  title: string | null = null;
  summary: string | null = null;
  headings: Heading[] = [];
  private ids = new Map<string, number>();
  private stash: string[] = [];

  constructor(private options: RenderOptions) {}

  /**
   * Renders block-level Markdown. `tight` drops <p> around paragraphs (tight
   * list items); `depth` counts the lists and quotes around these lines.
   */
  blocks(lines: string[], tight: boolean, depth = 0): string {
    const out: string[] = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i]!;
      if (isBlank(line)) {
        i++;
        continue;
      }

      const fence = FENCE.exec(line);
      if (fence) {
        const marker = fence[1]!;
        const indent = indentOf(line);
        const body: string[] = [];
        i++;
        while (i < lines.length) {
          const l = lines[i]!;
          if (new RegExp(`^ {0,3}${marker[0] === '`' ? '`' : '~'}{${marker.length},}\\s*$`).test(l)) {
            i++;
            break;
          }
          body.push(l.slice(Math.min(indent, indentOf(l))));
          i++;
        }
        const lang = fence[2] ? ` class="language-${escapeHtml(fence[2])}"` : '';
        out.push(`<pre><code${lang}>${escapeHtml(body.join('\n'))}</code></pre>`);
        continue;
      }

      if (COMMENT.test(line)) {
        while (i < lines.length && !lines[i]!.includes('-->')) i++;
        i++;
        continue;
      }

      const heading = HEADING.exec(line);
      if (heading) {
        const level = heading[1]!.length;
        const inner = this.inline((heading[2] ?? '').replace(/\s+#+$/, ''));
        const text = textOf(inner);
        const id = this.uniqueId(slugify(text));
        if (level === 1 && this.title === null) this.title = text;
        this.headings.push({ level, text, id });
        out.push(`<h${level} id="${escapeHtml(id)}">${inner}</h${level}>`);
        i++;
        continue;
      }

      if (RULE.test(line)) {
        out.push('<hr>');
        i++;
        continue;
      }

      if (QUOTE.test(line)) {
        const inner: string[] = [];
        while (i < lines.length && QUOTE.test(lines[i]!)) {
          inner.push(lines[i]!.replace(/^ {0,3}> ?/, ''));
          i++;
        }
        const alert = inner.length > 0 ? ALERT.exec(inner[0]!.trim()) : null;
        if (alert) {
          const kind = alert[1]!.toLowerCase();
          const label = kind[0]!.toUpperCase() + kind.slice(1);
          out.push(`<div class="callout callout-${kind}"><p class="callout-title">${label}</p>${this.blocks(inner.slice(1), false, depth + 1)}</div>`);
        } else {
          out.push(`<blockquote>${this.blocks(inner, false, depth + 1)}</blockquote>`);
        }
        continue;
      }

      if (line.includes('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]!) && lines[i + 1]!.includes('-')) {
        const header = splitRow(line);
        const aligns = splitRow(lines[i + 1]!).map((cell) =>
          cell.startsWith(':') && cell.endsWith(':') ? 'center' : cell.endsWith(':') ? 'right' : cell.startsWith(':') ? 'left' : '',
        );
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && !isBlank(lines[i]!) && lines[i]!.includes('|')) {
          rows.push(splitRow(lines[i]!));
          i++;
        }
        const cell = (tag: string, text: string, col: number) => {
          const align = aligns[col] ? ` style="text-align: ${aligns[col]}"` : '';
          return `<${tag}${align}>${this.inline(text)}</${tag}>`;
        };
        const head = `<tr>${header.map((h, c) => cell('th', h, c)).join('')}</tr>`;
        const body = rows.map((row) => `<tr>${header.map((_, c) => cell('td', row[c] ?? '', c)).join('')}</tr>`).join('\n');
        out.push(`<div class="table-scroll"><table>\n<thead>${head}</thead>\n<tbody>\n${body}\n</tbody>\n</table></div>`);
        continue;
      }

      if (isListItem(line)) {
        const [html, next] = this.list(lines, i, depth);
        out.push(html);
        i = next;
        continue;
      }

      // Paragraph.
      const para: string[] = [];
      while (i < lines.length && !isBlank(lines[i]!) && (para.length === 0 || !startsBlock(lines[i]!))) {
        para.push(lines[i]!.trimStart());
        i++;
      }
      const html = this.inline(para.join('\n'));
      if (this.summary === null && depth === 0) this.summary = textOf(html).replace(/\s+/g, ' ').trim();
      out.push(tight ? html : `<p>${html}</p>`);
    }
    return out.join('\n');
  }

  private list(lines: string[], start: number, depth: number): [string, number] {
    const first = isListItem(lines[start]!)!;
    const baseIndent = first[1]!.length;
    const ordered = /\d/.test(first[2]!);
    const marker = ordered ? first[2]!.slice(-1) : first[2]!;
    const sameList = (m: RegExpExecArray | null): m is RegExpExecArray =>
      m !== null && m[1]!.length === baseIndent && (ordered ? /\d/.test(m[2]!) && m[2]!.endsWith(marker) : m[2] === marker);

    const items: string[][] = [];
    let loose = false;
    let i = start;
    while (i < lines.length) {
      const m = isListItem(lines[i]!);
      if (!sameList(m)) break;
      const gap = m[3]!.length;
      const contentIndent = m[1]!.length + m[2]!.length + (gap === 0 || gap > 4 ? 1 : gap);
      const item: string[] = [m[4]!];
      i++;
      while (i < lines.length) {
        const l = lines[i]!;
        if (isBlank(l)) {
          item.push('');
          i++;
          continue;
        }
        if (indentOf(l) >= contentIndent) {
          item.push(l.slice(contentIndent));
          i++;
          continue;
        }
        // Lazy continuation of the item's paragraph.
        if (item[item.length - 1] !== '' && !startsBlock(l)) {
          item.push(l.trimStart());
          i++;
          continue;
        }
        break;
      }
      let trailingBlank = false;
      while (item.length > 0 && item[item.length - 1] === '') {
        item.pop();
        trailingBlank = true;
      }
      if (item.includes('') && hasBlankBetweenBlocks(item)) loose = true;
      if (trailingBlank && i < lines.length && sameList(isListItem(lines[i]!))) loose = true;
      items.push(item);
      if (trailingBlank && !(i < lines.length && sameList(isListItem(lines[i]!)))) break;
    }

    const tag = ordered ? 'ol' : 'ul';
    const startNumber = ordered ? Number.parseInt(first[2]!, 10) : 1;
    const startAttr = ordered && startNumber !== 1 ? ` start="${startNumber}"` : '';
    const body = items.map((item) => `<li>${this.blocks(item, !loose, depth + 1)}</li>`).join('\n');
    return [`<${tag}${startAttr}>\n${body}\n</${tag}>`, i];
  }

  private uniqueId(base: string): string {
    const seen = this.ids.get(base);
    this.ids.set(base, (seen ?? 0) + 1);
    return seen === undefined ? base : `${base}-${seen}`;
  }

  // -------------------------------------------------------------------------
  // Inline

  inline(text: string): string {
    this.stash = [];
    let s = this.inlineRaw(text);
    const token = /\u0000(\d+)\u0000/g;
    while (token.test(s)) s = s.replace(token, (_, n: string) => this.stash[Number(n)]!);
    return s;
  }

  private put(html: string): string {
    return `\u0000${this.stash.push(html) - 1}\u0000`;
  }

  private url(raw: string, kind: 'link' | 'image'): string {
    const url = this.options.rewriteUrl ? this.options.rewriteUrl(raw, kind) : raw;
    return /^\s*(javascript|vbscript|data):/i.test(url) && kind === 'link' ? '#' : url;
  }

  private inlineRaw(text: string): string {
    let s = text;
    // Hard line breaks: two spaces or a backslash at the end of a line.
    s = s.replace(/(?: {2,}|\\)\n/g, () => this.put('<br>\n'));
    // Backslash escapes.
    s = s.replace(/\\([\\`*_{}[\]()#+\-.!|<>~])/g, (_, c: string) => this.put(escapeHtml(c)));
    // Code spans.
    s = s.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_, _ticks: string, code: string) => {
      const trimmed = code.length > 2 && code.startsWith(' ') && code.endsWith(' ') ? code.slice(1, -1) : code;
      return this.put(`<code>${escapeHtml(trimmed)}</code>`);
    });
    // Autolinks.
    s = s.replace(/<(https?:\/\/[^\s<>]+)>/g, (_, url: string) => this.put(`<a href="${escapeHtml(this.url(url, 'link'))}">${escapeHtml(url)}</a>`));
    // A few inline HTML tags.
    s = s.replace(/<\/?(?:kbd|br|sup|sub|small|mark|abbr)(?:\s[^<>]*)?\/?>/gi, (tag) => this.put(tag));
    // Images, then links.
    s = s.replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)/g, (_, alt: string, src: string, title?: string) =>
      this.put(
        `<img src="${escapeHtml(this.url(src, 'image'))}" alt="${escapeHtml(textOf(alt))}"${title ? ` title="${escapeHtml(title)}"` : ''} loading="lazy">`,
      ),
    );
    s = s.replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)/g, (_, label: string, href: string, title?: string) =>
      this.put(
        `<a href="${escapeHtml(this.url(href, 'link'))}"${title ? ` title="${escapeHtml(title)}"` : ''}>${this.inlineRaw(label)}</a>`,
      ),
    );
    // Bare URLs.
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<>\u0000]*[^\s<>\u0000.,;:!?)'"\]])/g, (_, before: string, url: string) =>
      before + this.put(`<a href="${escapeHtml(this.url(url, 'link'))}">${escapeHtml(url)}</a>`),
    );

    s = escapeHtml(s);
    s = s.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>');
    s = s.replace(/(^|[^*\w])\*(?=[^\s*])([^*]*?[^\s*])\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^_\w])_(?=[^\s_])([^_]*?[^\s_])_(?![_\w])/g, '$1<em>$2</em>');
    s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');
    return s;
  }
}

/** True when an item has a blank line between two of its blocks (not only inside a code fence). */
function hasBlankBetweenBlocks(item: string[]): boolean {
  let inFence: string | null = null;
  for (let i = 0; i < item.length; i++) {
    const line = item[i]!;
    const fence = FENCE.exec(line);
    if (fence) {
      if (inFence === null) inFence = fence[1]!;
      else if (line.trim().startsWith(inFence)) inFence = null;
      continue;
    }
    if (inFence === null && line === '' && i > 0 && i < item.length - 1) return true;
  }
  return false;
}
