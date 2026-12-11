/**
 * The /qr page: open it on the laptop, scan it with a phone. It shows one QR
 * code per network address of the laptop, best first.
 */
import { escapeHtml } from './static-files.js';
import type { LanAddress } from './network.js';
import { urlFor } from './network.js';
import { qrSvg } from './qr.js';
import type { SimDataState } from './simdata-status.js';

export interface QrPageOptions {
  addresses: LanAddress[];
  port: number;
  /** The page the phone should open. Default '/'. */
  path?: string | null;
  /** The last SimData check, if any. */
  simdata?: SimDataState | null;
}

/** Keeps `?path=` to a path on this server. */
export function cleanPath(path: string | null | undefined): string {
  if (!path || !path.startsWith('/') || path.startsWith('//')) return '/';
  return path;
}

export function simDataLine(s: SimDataState | null | undefined): string {
  if (!s) return 'Checking SimData…';
  if (s.running) return s.paused ? 'SimData is paused.' : s.fake ? 'Fake SimData is running.' : 'SimData is running.';
  if (s.reason === 'not-simdata') return 'Something else answers on SimData’s port.';
  return 'SimData is not running: open the SimData app.';
}

export function qrPage(opts: QrPageOptions): string {
  const path = cleanPath(opts.path);
  const shown = opts.addresses.filter((a) => a.likely);
  const list = shown.length ? shown : opts.addresses;
  const codes = list
    .map((a, i) => {
      const url = urlFor(a.address, opts.port, path);
      const label = `QR code for ${url}`;
      return `<figure${i > 0 ? ' class="other"' : ''}>
  <div class="code">${qrSvg(url, { title: label })}</div>
  <figcaption><a href="${escapeHtml(url)}">${escapeHtml(url)}</a>${list.length > 1 ? ` <small>(${escapeHtml(a.name)})</small>` : ''}</figcaption>
</figure>`;
    })
    .join('\n');
  const none = `<p class="warn">This laptop has no network address yet. Connect it to the Wi-Fi or the classroom router, then reload this page.</p>`;
  const more = list.length > 1 ? '<p>More than one network: try the first code, then the others.</p>' : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open on your phone · blueprint-sound</title>
<style>
  :root { color-scheme: light dark; font-family: system-ui, sans-serif; line-height: 1.4; }
  body { margin: 0 auto; max-width: 44rem; padding: 1rem 1.25rem 2rem; }
  h1 { font-size: 1.5rem; margin: 0.5rem 0 0.25rem; }
  .codes { display: flex; flex-wrap: wrap; gap: 1.5rem; margin: 1rem 0; }
  figure { margin: 0; }
  .code { width: min(24rem, 85vw); background: #fff; padding: 0; border-radius: 0.5rem; overflow: hidden; }
  .other .code { width: min(12rem, 60vw); }
  svg { display: block; width: 100%; height: auto; }
  figcaption { margin-top: 0.5rem; font-size: 1.1rem; overflow-wrap: anywhere; }
  a { color: inherit; }
  .warn { font-weight: 600; }
  ul { padding-left: 1.2rem; }
  li { margin: 0.25rem 0; }
</style>
</head>
<body>
<h1>Open on your phone</h1>
<p>Scan the code with your phone’s camera. Phone and laptop must be on the same Wi-Fi.</p>
<div class="codes">
${codes || none}
</div>
${more}
<p>${escapeHtml(simDataLine(opts.simdata))}</p>
<ul>
  <li>Phones can’t connect? Your Wi-Fi may block devices: use the classroom router.</li>
  <li>If the laptop asked to allow incoming connections for “node”, choose Allow.</li>
</ul>
</body>
</html>
`;
}
