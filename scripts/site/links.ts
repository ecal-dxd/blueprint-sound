/** Finds broken relative links and missing #anchors in a built site. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

export function htmlFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(path);
    return entry.name.endsWith('.html') ? [path] : [];
  });
}

/** Values of href and src attributes. */
export function refsOf(html: string): string[] {
  const refs: string[] = [];
  const attr = /\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (let m = attr.exec(html); m; m = attr.exec(html)) refs.push((m[1] ?? m[2] ?? '').replace(/&amp;/g, '&'));
  return refs;
}

export function hasId(html: string, id: string): boolean {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\sid\\s*=\\s*["']${escaped}["']`).test(html);
}

/** One message per broken link, e.g. "docs/quickstart.html → glossary.html#signal-lost: no such anchor". */
export function checkLinks(siteDir: string): string[] {
  const root = resolve(siteDir);
  const cache = new Map<string, string>();
  const read = (path: string) => {
    if (!cache.has(path)) cache.set(path, readFileSync(path, 'utf8'));
    return cache.get(path)!;
  };
  const problems: string[] = [];

  for (const file of htmlFiles(root)) {
    const from = relative(root, file).split(sep).join('/');
    for (const ref of new Set(refsOf(read(file)))) {
      if (ref === '' || ref.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(ref)) continue;
      const [beforeHash = '', hash = ''] = ref.split('#', 2);
      const path = beforeHash.split('?')[0]!;
      let target = file;
      if (path !== '') {
        let decoded: string;
        try {
          decoded = decodeURIComponent(path);
        } catch {
          problems.push(`${from} → ${ref}: not a valid URL`);
          continue;
        }
        target = path.startsWith('/') ? join(root, decoded) : resolve(dirname(file), decoded);
        if (target !== root && !target.startsWith(root + sep)) {
          problems.push(`${from} → ${ref}: points outside the site`);
          continue;
        }
        if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
        if (!existsSync(target)) {
          problems.push(`${from} → ${ref}: no such file`);
          continue;
        }
      }
      if (hash !== '' && target.endsWith('.html') && !hasId(read(target), decodeURIComponent(hash))) {
        problems.push(`${from} → ${ref}: no such anchor`);
      }
    }
  }
  return problems;
}
