// Test fixtures for the Layers module: a tiny SoundFont and a deflated .zip,
// both made here byte by byte (no third-party sound files in the repository).
import { deflateRawSync } from 'node:zlib';
import { crc32 } from '../src/layers/zip.js';
import { encodeWav } from './instruments-t04-fake-audio.js';

class Bytes {
  private parts: Uint8Array[] = [];
  u8(v: number) {
    this.parts.push(Uint8Array.of(v & 0xff));
    return this;
  }
  i8(v: number) {
    return this.u8(v < 0 ? 256 + v : v);
  }
  u16(v: number) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v, true);
    this.parts.push(b);
    return this;
  }
  i16(v: number) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setInt16(0, v, true);
    this.parts.push(b);
    return this;
  }
  u32(v: number) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v, true);
    this.parts.push(b);
    return this;
  }
  text(s: string, length: number) {
    const b = new Uint8Array(length);
    for (let i = 0; i < Math.min(s.length, length); i++) b[i] = s.charCodeAt(i);
    this.parts.push(b);
    return this;
  }
  raw(b: Uint8Array) {
    this.parts.push(b);
    return this;
  }
  get bytes(): Uint8Array {
    const out = new Uint8Array(this.parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
}

function chunk(id: string, body: Uint8Array): Uint8Array {
  const b = new Bytes().text(id, 4).u32(body.length).raw(body);
  if (body.length & 1) b.u8(0);
  return b.bytes;
}

function list(type: string, ...chunks: Uint8Array[]): Uint8Array {
  const body = new Bytes().text(type, 4);
  for (const c of chunks) body.raw(c);
  return chunk('LIST', body.bytes);
}

type Gen = [op: number, amount: number] | [op: 43 | 44, lo: number, hi: number];

function gens(list: Gen[][]): { bags: Uint8Array; gens: Uint8Array } {
  const bags = new Bytes();
  const g = new Bytes();
  let n = 0;
  for (const zone of list) {
    bags.u16(n).u16(0);
    for (const gen of zone) {
      g.u16(gen[0]);
      if (gen.length === 3) g.u8(gen[1]).u8(gen[2]);
      else if (gen[0] === 41 || gen[0] === 53 || gen[0] === 54) g.u16(gen[1]);
      else g.i16(gen[1]);
      n++;
    }
  }
  bags.u16(n).u16(0); // terminal bag
  g.u16(0).u16(0); // terminal generator
  return { bags: bags.bytes, gens: g.bytes };
}

export const SF2_RATE = 22050;
/** 441 Hz (A4, almost) for 2200 frames: exactly 44 cycles. */
export const SF2_FRAMES = 2200;

/**
 * A SoundFont with one sample, one instrument (two zones) and two presets:
 * "Test Sine" (bank 0, program 5: pan +250 at preset level, keys 0–100) and
 * "Drums" (bank 128, program 0: coarse tune +12 at preset level).
 */
export function tinySoundFont(): ArrayBuffer {
  const smpl = new Bytes();
  for (let i = 0; i < SF2_FRAMES; i++) smpl.i16(Math.round(16000 * Math.sin((2 * Math.PI * 441 * i) / SF2_RATE)));
  for (let i = 0; i < 46; i++) smpl.i16(0); // the spec's 46 zero samples after each sample

  const presetZones = gens([
    [[17, 250]], // global: pan
    [[43, 0, 100], [41, 0]],
    [[51, 12], [41, 0]],
  ]);
  const phdr = new Bytes()
    .text('Test Sine', 20).u16(5).u16(0).u16(0).u32(0).u32(0).u32(0)
    .text('Drums', 20).u16(0).u16(128).u16(2).u32(0).u32(0).u32(0)
    .text('EOP', 20).u16(0).u16(0).u16(3).u32(0).u32(0).u32(0);
  const instZones = gens([
    [[34, -1200]], // global: attack 0.5 s
    [[43, 0, 71], [58, 69], [54, 1], [53, 0]],
    [[43, 72, 127], [52, 50], [53, 0]],
  ]);
  const inst = new Bytes().text('Sine', 20).u16(0).text('EOI', 20).u16(3);
  const shdr = new Bytes()
    .text('sine441', 20).u32(0).u32(SF2_FRAMES).u32(200).u32(SF2_FRAMES).u32(SF2_RATE).u8(69).i8(0).u16(0).u16(1)
    .text('EOS', 20).u32(0).u32(0).u32(0).u32(0).u32(0).u8(0).i8(0).u16(0).u16(0);
  const mod = new Uint8Array(10);

  const body = new Bytes()
    .text('sfbk', 4)
    .raw(list('INFO', chunk('ifil', new Bytes().u16(2).u16(1).bytes), chunk('INAM', new Bytes().text('Tiny Test Font', 16).bytes)))
    .raw(list('sdta', chunk('smpl', smpl.bytes)))
    .raw(
      list(
        'pdta',
        chunk('phdr', phdr.bytes),
        chunk('pbag', presetZones.bags),
        chunk('pmod', mod),
        chunk('pgen', presetZones.gens),
        chunk('inst', inst.bytes),
        chunk('ibag', instZones.bags),
        chunk('imod', mod),
        chunk('igen', instZones.gens),
        chunk('shdr', shdr.bytes),
      ),
    ).bytes;
  const file = chunk('RIFF', body);
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
}

/** A .zip whose entries are deflated (what macOS and Windows make), written by hand with Node's zlib. */
export function deflatedZip(files: Record<string, Uint8Array | string>): Blob {
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const enc = new TextEncoder();
  for (const [path, content] of Object.entries(files)) {
    const data = typeof content === 'string' ? enc.encode(content) : content;
    const packed = new Uint8Array(deflateRawSync(data));
    const name = enc.encode(path);
    const crc = crc32(data);
    const head = new Bytes().u32(0x04034b50).u16(20).u16(0x0800).u16(8).u16(0).u16(0).u32(crc).u32(packed.length).u32(data.length).u16(name.length).u16(0).raw(name).raw(packed).bytes;
    central.push(
      new Bytes().u32(0x02014b50).u16(20).u16(20).u16(0x0800).u16(8).u16(0).u16(0).u32(crc).u32(packed.length).u32(data.length)
        .u16(name.length).u16(0).u16(0).u16(0).u16(0).u32(0).u32(offset).raw(name).bytes,
    );
    local.push(head);
    offset += head.length;
  }
  const dir = new Bytes();
  for (const c of central) dir.raw(c);
  const end = new Bytes().u32(0x06054b50).u16(0).u16(0).u16(central.length).u16(central.length).u32(dir.bytes.length).u32(offset).u16(0).bytes;
  return new Blob([...local, dir.bytes, end] as Uint8Array<ArrayBuffer>[]);
}

/** A short WAV: a sine at `hz` for `seconds`. */
export function sineWav(hz: number, seconds: number, rate = 8000, level = 0.5): Uint8Array {
  const n = Math.round(seconds * rate);
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = level * Math.sin((2 * Math.PI * hz * i) / rate);
  return new Uint8Array(encodeWav([d], rate));
}
