// The connection bar: live / demo / connecting, the address, Signal lost in
// plain words, the Demo switch, and the master volume.
import type { BioStatus } from 'blueprint-sound';
import type { Player } from '../player.js';
import { describeStatus } from '../logic/status-text.js';
import { byId } from './dom.js';

/** "192.168.1.20:8081" → "ws://192.168.1.20:8081". Empty stays empty (default address). */
export function normaliseAddress(input: string): string {
  const v = input.trim();
  if (!v) return '';
  if (/^wss?:\/\//i.test(v)) return v;
  if (/^https?:\/\//i.test(v)) return v.replace(/^http/i, 'ws');
  return `ws://${v}`;
}

export function mountConnection(player: Player) {
  const pill = byId('conn-pill');
  const url = byId('conn-url');
  const message = byId('conn-message');
  const demoSwitch = byId<HTMLButtonElement>('demo-switch');
  const form = byId<HTMLFormElement>('address-form');
  const address = byId<HTMLInputElement>('address');
  const addressError = byId('address-error');
  const volume = byId<HTMLInputElement>('volume');

  let lastRealUrl = '';

  const render = (status: BioStatus) => {
    const view = describeStatus(status, { securePage: location.protocol === 'https:' });
    pill.textContent = view.pillText;
    pill.dataset.pill = view.pill;
    const demo = status.source === 'demo';
    url.textContent = demo ? 'fake SimData in this page' : status.url;
    message.textContent = view.message ?? '';
    message.dataset.tone = view.tone;
    message.hidden = !view.message;
    demoSwitch.setAttribute('aria-checked', String(demo));
    if (!demo) lastRealUrl = status.url;
    if (document.activeElement !== address) address.value = lastRealUrl;
  };

  player.on('status', render);
  render(player.bio.status);

  demoSwitch.addEventListener('click', () => {
    const on = demoSwitch.getAttribute('aria-checked') !== 'true';
    player.connectTo(on ? { demo: true } : lastRealUrl ? { url: lastRealUrl } : {});
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const value = normaliseAddress(address.value);
    try {
      if (value) new URL(value);
    } catch {
      addressError.textContent = `"${address.value}" is not an address. Try ws://127.0.0.1:8081.`;
      return;
    }
    addressError.textContent = '';
    player.connectTo(value ? { url: value } : {});
  });

  volume.value = String(player.prefs.volume);
  volume.addEventListener('input', () => player.setVolume(Number(volume.value)));
}
