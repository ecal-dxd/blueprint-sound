import { describe, expect, it } from 'vitest';
import type { BioStatus, SignalName } from 'blueprint-sound';
import { SIGNALS } from 'blueprint-sound';
import { connectionText, learnText, lostText } from '../src/text.js';
import { isRouteLost, loadSettings, saveSetting } from '../src/settings.js';

const status = (patch: Partial<BioStatus> = {}): BioStatus => ({
  connection: 'live',
  source: 'simdata',
  url: 'ws://127.0.0.1:8081',
  paused: false,
  detached: false,
  lost: {},
  ...patch,
});

describe('bridge page words', () => {
  it('says where the data comes from', () => {
    expect(connectionText(status())).toBe('Live: SimData at ws://127.0.0.1:8081.');
    expect(connectionText(status({ connection: 'disconnected' }))).toContain('Can’t reach SimData');
    expect(connectionText(status({ source: 'demo', url: 'demo:stress' }))).toBe('Demo: the built-in fake SimData (stress).');
  });

  it('explains Signal lost in plain words, and says nothing when all is live', () => {
    expect(lostText(status())).toBe('');
    const all = Object.fromEntries(SIGNALS.map((s) => [s, 'paused'])) as BioStatus['lost'];
    expect(lostText(status({ lost: all }))).toContain('SimData is paused.');
    expect(lostText(status({ lost: { alpha: 'detached' } }))).toContain('A sensor is detached: EEG and EDA are lost.');
    expect(lostText(status({ lost: { alpha: 'detached' } }))).not.toContain('0');
  });

  it('tells software users how to learn and keyboard users what they hear', () => {
    expect(learnText('alpha', 'CC 22 · ch 1', 'map')).toContain('MIDI learn');
    expect(learnText('heartbeat', 'Kick, note 36 · ch 10', 'gm')).toContain('you hear only heartbeat');
  });
});

describe('bridge page settings', () => {
  it('remembers profile, channel and output, and ignores bad values', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(loadSettings(storage)).toEqual({ profile: 'map', channel: 1, outputId: '', outputName: '' });
    saveSetting(storage, 'profile', 'gm');
    saveSetting(storage, 'channel', '5');
    saveSetting(storage, 'outputName', 'IAC Driver Bus 1');
    expect(loadSettings(storage)).toMatchObject({ profile: 'gm', channel: 5, outputName: 'IAC Driver Bus 1' });
    saveSetting(storage, 'channel', '42');
    expect(loadSettings(storage).channel).toBe(1);
    expect(loadSettings(null).profile).toBe('map');
  });

  it('marks a row lost when its signal, or the signal its event comes from, is lost', () => {
    const lost: BioStatus['lost'] = { alpha: 'detached', 'eda.phasic': 'detached' };
    const bio = { status: status({ lost }), lost: (n: SignalName) => lost[n] ?? null };
    expect(isRouteLost(bio, 'alpha')).toBe(true);
    expect(isRouteLost(bio, 'bpm')).toBe(false);
    expect(isRouteLost(bio, 'eda.burst')).toBe(true);
    expect(isRouteLost(bio, 'heartbeat')).toBe(false);
    expect(isRouteLost(bio, 'state.change')).toBe(false);
  });
});
