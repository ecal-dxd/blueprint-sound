/**
 * The laptop's addresses on the local network, best first, so the QR code
 * points at the Wi-Fi (or the classroom router) and not at Docker or a VPN.
 */
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';

export interface LanAddress {
  address: string;
  /** The network interface's name, e.g. en0, Wi-Fi, wlan0. */
  name: string;
  /** False for addresses phones are unlikely to reach (virtual machines, Docker, VPNs). */
  likely: boolean;
}

/** Interfaces that belong to virtual machines, containers, VPNs or Apple's private links. */
const VIRTUAL = /^(docker|br-|veth|virbr|vboxnet|vmnet|vnic|utun|tun|tap|tailscale|zt|wg|llw|awdl|ham|anpi|bridge|gif|stf)|virtual|vmware|vethernet|hyper-v|wsl|loopback|bluetooth|npcap/i;
/** Interfaces that are usually the Wi-Fi or a cable. */
const PREFERRED = /^(en\d|eth|wl|wlan|wlp|enp|eno|ens)|^wi-?fi|^wlan|^ethernet|^local area connection|^wireless/i;

function isPrivate(ip: string): boolean {
  const [a = 0, b = 0] = ip.split('.').map(Number);
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

function isCarrierGrade(ip: string): boolean {
  // 100.64.0.0/10: Tailscale and other overlay networks.
  const [a = 0, b = 0] = ip.split('.').map(Number);
  return a === 100 && b >= 64 && b <= 127;
}

/**
 * IPv4 addresses phones could use to reach this laptop, best first. Leaves out
 * loopback and link-local (169.254.x.x, a network that gave no address).
 */
export function lanAddresses(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces()): LanAddress[] {
  const found: { a: LanAddress; score: number; order: number }[] = [];
  let order = 0;
  for (const [name, infos] of Object.entries(interfaces)) {
    for (const info of infos ?? []) {
      // Node 18.0–18.3 reported family as a number.
      const family = info.family as string | number;
      if ((family !== 'IPv4' && family !== 4) || info.internal) continue;
      const ip = info.address;
      if (ip.startsWith('169.254.') || ip.startsWith('127.')) continue;
      const virtual = VIRTUAL.test(name) || isCarrierGrade(ip);
      let score = 0;
      if (isPrivate(ip)) score += 2;
      if (PREFERRED.test(name)) score += 1;
      if (virtual) score -= 4;
      found.push({ a: { address: ip, name, likely: !virtual }, score, order: order++ });
    }
  }
  found.sort((x, y) => y.score - x.score || x.order - y.order);
  return found.map((f) => f.a);
}

/** `http://<ip>:<port>` for an address, with an optional path ('/' adds nothing). */
export function urlFor(address: string, port: number, path = ''): string {
  return `http://${address}:${port}${path === '/' ? '' : path}`;
}
