// Plain words for the connection bar (CONTEXT.md: Signal lost).
import type { BioStatus, SignalName } from 'blueprint-sound';

export type Pill = 'live' | 'demo' | 'connecting' | 'offline';
export type Tone = 'ok' | 'warn' | 'error';

export interface StatusView {
  pill: Pill;
  pillText: string;
  /** One or two short sentences, or null when everything is live. */
  message: string | null;
  tone: Tone;
}

const EEG: SignalName[] = ['delta', 'theta', 'alpha', 'smr', 'beta', 'gamma'];
const EDA: SignalName[] = ['eda.tonic', 'eda.phasic'];

/** "EEG and EDA", "EEG, calm and focus", "bpm". Whole groups read as one word. */
export function lostNames(names: SignalName[]): string {
  const set = new Set(names);
  const parts: string[] = [];
  if (EEG.every((n) => set.has(n))) {
    parts.push('EEG');
    EEG.forEach((n) => set.delete(n));
  }
  if (EDA.every((n) => set.has(n))) {
    parts.push('EDA');
    EDA.forEach((n) => set.delete(n));
  }
  parts.push(...set);
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export interface DescribeOptions {
  /** The page is https: browsers may block a plain ws:// connection to SimData. */
  securePage?: boolean;
}

export function describeStatus(status: BioStatus, options: DescribeOptions = {}): StatusView {
  const demo = status.source === 'demo';
  const where = demo ? 'the demo' : `SimData at ${status.url}`;

  if (status.connection === 'connecting') {
    return {
      pill: 'connecting',
      pillText: 'Connecting',
      message: demo ? 'Starting the demo…' : `Connecting to ${where}…`,
      tone: 'warn',
    };
  }

  if (status.connection === 'disconnected') {
    let message = demo
      ? 'The demo stopped. Switch Demo off and on again.'
      : `Can't reach SimData at ${status.url}. Open SimData on this computer, or switch on Demo.`;
    if (!demo && options.securePage) {
      message += ' This page is https, which can block SimData: run "npx blueprint-sound serve" and open the address it prints.';
    }
    return { pill: 'offline', pillText: demo ? 'Demo stopped' : 'No SimData', message, tone: 'error' };
  }

  const pill: Pill = demo ? 'demo' : 'live';
  const pillText = demo ? 'Demo' : 'Live';

  if (status.paused) {
    return {
      pill,
      pillText,
      message: `${demo ? 'The demo' : 'SimData'} is paused. Sounds fade out until it plays again.`,
      tone: 'warn',
    };
  }

  const lost = Object.keys(status.lost) as SignalName[];
  if (status.detached) {
    // calm and focus are computed from EEG, so the sentence names the sensors.
    const extra = lost.filter((n) => status.lost[n] === 'detached' && !EEG.includes(n) && !EDA.includes(n));
    const also = extra.length ? ` (so ${extra.length === 1 ? 'is' : 'are'} ${lostNames(extra)})` : '';
    return {
      pill,
      pillText,
      message: `A sensor is detached: EEG and EDA are lost${also}. Press Normalize to reattach it.`,
      tone: 'warn',
    };
  }
  if (lost.length) {
    return { pill, pillText, message: `Signal lost: ${lostNames(lost)}.`, tone: 'warn' };
  }
  return { pill, pillText, message: null, tone: 'ok' };
}
