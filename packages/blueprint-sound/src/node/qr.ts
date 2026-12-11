/**
 * QR codes for `blueprint-sound serve`: one for the terminal, one (SVG) for the
 * /qr page. Encoding comes from `uqr`; drawing is ours.
 */
import { encode } from 'uqr';

/** The QR code's modules, `true` for dark, without a quiet zone. */
export function qrMatrix(text: string): boolean[][] {
  return encode(text, { ecc: 'M', border: 0 }).data;
}

export interface TerminalQrOptions {
  /**
   * Force black on white with ANSI colours, so the code scans on dark and light
   * terminals alike. Without colours, dark modules are drawn as █ (right on a
   * light background). Default true.
   */
  color?: boolean;
  /** Quiet zone in modules. Default 2. */
  margin?: number;
  /** Spaces before each line. Default 2. */
  indent?: number;
}

/** A QR code drawn with half blocks: two rows of modules per line of text. */
export function qrTerminal(text: string, opts: TerminalQrOptions = {}): string {
  const color = opts.color ?? true;
  const margin = opts.margin ?? 2;
  const indent = ' '.repeat(opts.indent ?? 2);
  const grid = qrMatrix(text);
  const size = grid.length + margin * 2;
  const dark = (x: number, y: number) => grid[y - margin]?.[x - margin] === true;

  const lines: string[] = [];
  for (let y = 0; y < size; y += 2) {
    let line = '';
    for (let x = 0; x < size; x++) {
      const top = dark(x, y);
      const bottom = y + 1 < size && dark(x, y + 1);
      line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ';
    }
    // Black foreground on bright white background, then reset.
    lines.push(color ? `${indent}\x1b[30;107m${line}\x1b[0m` : indent + line);
  }
  return lines.join('\n');
}

export interface SvgQrOptions {
  /** Quiet zone in modules. Default 4 (the standard). */
  margin?: number;
  /** Accessible label. */
  title?: string;
}

/** A QR code as an SVG element, black on white, that scales to its container. */
export function qrSvg(text: string, opts: SvgQrOptions = {}): string {
  const margin = opts.margin ?? 4;
  const grid = qrMatrix(text);
  const size = grid.length + margin * 2;
  let d = '';
  grid.forEach((row, y) =>
    row.forEach((on, x) => {
      if (on) d += `M${x + margin} ${y + margin}h1v1h-1z`;
    }),
  );
  const title = opts.title ? `<title>${escapeXml(opts.title)}</title>` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img">` +
    `${title}<rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`
  );
}

function escapeXml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
}
