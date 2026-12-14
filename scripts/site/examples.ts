/**
 * Boilerplate examples (docs/students/examples/<name>/): each folder is a
 * small project students copy. The site gets each one twice: its files, so
 * the page opens live, and docs/examples/<name>.zip, a one-click download
 * that unzips to a folder called <name>.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { crc32 } from 'node:zlib';

/** Where the examples live, inside the student docs. */
export const EXAMPLES_DIR = 'examples';

/** Files never worth shipping in a download. */
const JUNK = new Set(['.DS_Store', 'Thumbs.db', 'node_modules', 'dist']);

/** The example folders, by name. */
export function exampleNames(docsSrc: string): string[] {
  try {
    return readdirSync(join(docsSrc, EXAMPLES_DIR), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

/** Every file of one example, as [path inside the zip, absolute path], sorted. */
export function exampleFiles(folder: string, name: string): [string, string][] {
  const files: [string, string][] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (JUNK.has(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else files.push([`${name}/${relative(folder, path).split(sep).join('/')}`, path]);
    }
  };
  walk(folder);
  return files.sort(([a], [b]) => a.localeCompare(b));
}

/**
 * A .zip of these files, stored (not compressed: most of the bytes are
 * sounds). Fixed dates, so the same files always make the same zip.
 */
export function zipFiles(files: [string, Uint8Array][]): Buffer {
  const DOS_TIME = 0; // 00:00
  const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 15; // 15 December 2026
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [path, bytes] of files) {
    const name = Buffer.from(path, 'utf8');
    const crc = crc32(bytes);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4); // version needed: 2.0
    head.writeUInt16LE(0x0800, 6); // names are UTF-8
    head.writeUInt16LE(0, 8); // stored
    head.writeUInt16LE(DOS_TIME, 10);
    head.writeUInt16LE(DOS_DATE, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(bytes.length, 18);
    head.writeUInt32LE(bytes.length, 22);
    head.writeUInt16LE(name.length, 26);
    parts.push(head, name, Buffer.from(bytes));

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4); // made by: 2.0
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(DOS_TIME, 12);
    entry.writeUInt16LE(DOS_DATE, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(bytes.length, 20);
    entry.writeUInt32LE(bytes.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += head.length + name.length + bytes.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

/** Writes docs/examples/<name>.zip for every example. Returns the zip paths, relative to docsOut. */
export function zipExamples(docsSrc: string, docsOut: string): string[] {
  const written: string[] = [];
  for (const name of exampleNames(docsSrc)) {
    const files = exampleFiles(join(docsSrc, EXAMPLES_DIR, name), name);
    const zip = zipFiles(files.map(([inZip, path]) => [inZip, new Uint8Array(readFileSync(path))]));
    mkdirSync(join(docsOut, EXAMPLES_DIR), { recursive: true });
    const out = `${EXAMPLES_DIR}/${name}.zip`;
    writeFileSync(join(docsOut, out), new Uint8Array(zip));
    written.push(out);
  }
  return written;
}
