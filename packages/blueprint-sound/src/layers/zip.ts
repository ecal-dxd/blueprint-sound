/**
 * Read and write .zip files in the browser, with no library: a pack or a Scene
 * with its sounds travels as one file, which is also the only easy way to hand
 * a folder to a phone.
 *
 * Reading handles "stored" and "deflated" entries (what macOS, Windows and
 * every zip tool make), using the browser's DecompressionStream. Writing only
 * stores (sound files do not shrink anyway), so it needs nothing.
 */

/** Files by path inside the zip, with '/' between folders. */
export type ZipEntries = Map<string, Blob>;

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** Folders and files that zip tools add and nobody wants: __MACOSX/, .DS_Store, Thumbs.db. */
export function isJunkPath(path: string): boolean {
  return /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)/i.test(path) || /(^|\/)\._/.test(path);
}

function findEnd(view: DataView): number {
  const min = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let i = view.byteLength - 22; i >= min; i--) if (view.getUint32(i, true) === EOCD) return i;
  return -1;
}

async function inflate(data: Blob): Promise<Blob> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot open compressed .zip files. Update it, or unzip the file and choose the folder instead.');
  }
  const stream = data.stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).blob();
}

/**
 * Read a .zip file. Returns its files by path (folders and junk such as
 * __MACOSX/ left out). Throws an Error a student can act on.
 */
export async function readZip(zip: Blob | ArrayBuffer, name = 'This file'): Promise<ZipEntries> {
  const blob = zip instanceof Blob ? zip : new Blob([zip]);
  const buffer = zip instanceof Blob ? await zip.arrayBuffer() : zip;
  const view = new DataView(buffer);
  const end = findEnd(view);
  if (end < 0) throw new Error(`${name} is not a .zip file (or it is damaged).`);
  const count = view.getUint16(end + 10, true);
  const dirOffset = view.getUint32(end + 16, true);
  if (dirOffset === 0xffffffff || count === 0xffff) {
    throw new Error(`${name} is too large (zip64). Keep packs and Scenes under 4 GB.`);
  }
  const names = new TextDecoder('utf-8');
  const files: ZipEntries = new Map();
  let p = dirOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > view.byteLength || view.getUint32(p, true) !== CENTRAL) {
      throw new Error(`${name} is damaged: its list of files cannot be read.`);
    }
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compressed = view.getUint32(p + 20, true);
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const path = names.decode(new Uint8Array(buffer, p + 46, nameLength)).replace(/\\/g, '/');
    p += 46 + nameLength + extraLength + commentLength;

    if (path.endsWith('/') || isJunkPath(path)) continue;
    if (flags & 1) throw new Error(`${name} is protected with a password. Zip it again without one.`);
    if (view.getUint32(local, true) !== LOCAL) throw new Error(`${name} is damaged near "${path}".`);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = blob.slice(start, start + compressed);
    if (method === 0) files.set(path, data);
    else if (method === 8) files.set(path, await inflate(data));
    else throw new Error(`${name} uses a kind of compression browsers cannot open ("${path}"). Zip it again with your computer's own zip.`);
  }
  return files;
}

// ----------------------------------------------------------------- writing

let crcTable: Uint32Array | null = null;

/** CRC-32, as zip files need it. */
export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTime(date: Date): { time: number; date: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/**
 * Make a .zip from files (stored, not compressed). Paths use '/' between
 * folders. Text is saved as UTF-8.
 */
export async function writeZip(files: Iterable<[string, Blob | ArrayBuffer | Uint8Array | string]>, now = new Date()): Promise<Blob> {
  const encoder = new TextEncoder();
  const { time, date } = dosTime(now);
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  let count = 0;
  for (const [path, content] of files) {
    const bytes =
      typeof content === 'string'
        ? encoder.encode(content)
        : content instanceof Uint8Array
          ? content
          : new Uint8Array(content instanceof Blob ? await content.arrayBuffer() : content);
    const name = encoder.encode(path.replace(/\\/g, '/').replace(/^\/+/, ''));
    const crc = crc32(bytes);

    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, LOCAL, true);
    head.setUint16(4, 20, true); // version needed: 2.0
    head.setUint16(6, 0x0800, true); // names are UTF-8
    head.setUint16(8, 0, true); // stored
    head.setUint16(10, time, true);
    head.setUint16(12, date, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, bytes.length, true);
    head.setUint32(22, bytes.length, true);
    head.setUint16(26, name.length, true);
    head.setUint16(28, 0, true);
    parts.push(head.buffer as ArrayBuffer, name as Uint8Array<ArrayBuffer>, bytes as Uint8Array<ArrayBuffer>);

    const entry = new DataView(new ArrayBuffer(46 + name.length));
    entry.setUint32(0, CENTRAL, true);
    entry.setUint16(4, 20, true); // made by: 2.0
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint16(10, 0, true);
    entry.setUint16(12, time, true);
    entry.setUint16(14, date, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, bytes.length, true);
    entry.setUint32(24, bytes.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    new Uint8Array(entry.buffer).set(name, 46);
    central.push(new Uint8Array(entry.buffer));

    offset += 30 + name.length + bytes.length;
    count++;
  }
  const dirSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, EOCD, true);
  end.setUint16(8, count, true);
  end.setUint16(10, count, true);
  end.setUint32(12, dirSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...(central as Uint8Array<ArrayBuffer>[]), end.buffer as ArrayBuffer], { type: 'application/zip' });
}
