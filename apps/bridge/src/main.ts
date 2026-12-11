// The bridge page: SimData → MIDI from Chrome or Edge on a computer (ticket T07).
import { connect, createMidiBridge, describeMidiProfile, midiPanic, EVENTS } from 'blueprint-sound';
import type { Bio, BioStatus, EventName, MidiBridge, MidiProfile, MidiRoute, SignalName, Unsubscribe } from 'blueprint-sound';
import { ABOUT, PROFILE_HINT, connectionText, learnText, lostText } from './text.js';
import { isRouteLost, loadSettings, saveSetting } from './settings.js';

type Name = SignalName | EventName;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const els = {
  noMidi: $('no-midi'),
  connection: $('connection'),
  lost: $('lost'),
  demo: $<HTMLInputElement>('demo'),
  enable: $<HTMLButtonElement>('enable'),
  controls: $('midi-controls'),
  output: $<HTMLSelectElement>('output'),
  profileHint: $('profile-hint'),
  channel: $<HTMLSelectElement>('channel'),
  sending: $<HTMLButtonElement>('sending'),
  panic: $<HTMLButtonElement>('panic'),
  midiStatus: $('midi-status'),
  learn: $('learn'),
  routes: $('routes'),
};
const profileRadios = [...document.querySelectorAll<HTMLInputElement>('input[name="profile"]')];

interface Row {
  route: MidiRoute;
  li: HTMLLIElement;
  bar: HTMLElement | null;
  pulse: HTMLElement | null;
  led: HTMLElement;
  learn: HTMLButtonElement;
}

const settings = loadSettings(localStorageOrNull());
const state = {
  bio: null as Bio | null,
  bioSubscriptions: [] as Unsubscribe[],
  access: null as MIDIAccess | null,
  output: null as MIDIOutput | null,
  bridge: null as MidiBridge | null,
  profile: settings.profile,
  channel: settings.channel,
  solo: null as Name | null,
  sending: true,
  /** Why there is no output, shown until the student picks one. */
  outputNote: '',
};
const rows = new Map<Name, Row>();
const sentAt = new Map<Name, number>();
const firedAt = new Map<Name, number>();

// ------------------------------------------------------------------ SimData

function startBio(demo: boolean): void {
  for (const unsubscribe of state.bioSubscriptions) unsubscribe();
  state.bioSubscriptions = [];
  stopBridge();
  state.bio?.close();
  state.bio = null;
  try {
    state.bio = connect(demo ? { demo: true } : {});
  } catch (error) {
    els.connection.textContent = `Can’t start: ${(error as Error).message}`;
    return;
  }
  const bio = state.bio;
  state.bioSubscriptions.push(bio.onStatus(renderStatus));
  for (const name of EVENTS) state.bioSubscriptions.push(bio.on(name, () => firedAt.set(name, performance.now())));
  renderStatus(bio.status);
  startBridge();
}

function renderStatus(status: BioStatus): void {
  els.connection.textContent = connectionText(status);
  els.connection.classList.toggle('is-live', status.connection === 'live');
  const lost = lostText(status);
  els.lost.textContent = lost;
  els.lost.hidden = lost === '';
}

// ------------------------------------------------------------------ MIDI

function checkMidiSupport(): boolean {
  if (!('requestMIDIAccess' in navigator)) {
    showNoMidi('This browser can’t send MIDI. Open this page in Chrome or Edge on a computer. Safari, iPhone and iPad have no Web MIDI. You can still watch the signals below.');
    return false;
  }
  if (!window.isSecureContext) {
    showNoMidi('Web MIDI only works on a secure page. Open the bridge from its https address, or from http://localhost on this computer.');
    return false;
  }
  return true;
}

function showNoMidi(text: string): void {
  els.noMidi.textContent = text;
  els.noMidi.hidden = false;
  els.enable.disabled = true;
}

async function enableMidi(): Promise<void> {
  els.enable.disabled = true;
  els.midiStatus.textContent = 'Asking Chrome for your MIDI devices…';
  try {
    state.access = await navigator.requestMIDIAccess({ sysex: false });
  } catch {
    els.enable.disabled = false;
    els.midiStatus.textContent = 'MIDI is blocked for this page. Click the icon left of the address, allow MIDI devices, then press Turn on MIDI again.';
    return;
  }
  els.enable.hidden = true;
  els.controls.hidden = false;
  state.access.onstatechange = () => refreshOutputs();
  refreshOutputs();
}

/** Fill the Output picker; follow devices that come and go. */
function refreshOutputs(): void {
  const access = state.access;
  if (!access) return;
  const outputs = [...access.outputs.values()].filter((o) => o.state !== 'disconnected');

  if (state.output && !outputs.some((o) => o.id === state.output!.id)) {
    const gone = state.output.name ?? 'The output';
    stopBridge();
    state.output = null;
    state.outputNote = `${gone} was disconnected. Choose an Output.`;
  }
  if (!state.output) {
    const saved = outputs.find((o) => o.id === settings.outputId) ?? outputs.find((o) => settings.outputName && o.name === settings.outputName);
    if (saved) useOutput(saved);
  }

  const placeholder = new Option(outputs.length ? 'Choose an output' : 'No MIDI outputs', '');
  els.output.replaceChildren(placeholder, ...outputs.map((o) => new Option(o.name ?? o.id, o.id)));
  els.output.value = state.output?.id ?? '';
  if (!outputs.length) {
    state.outputNote = 'No MIDI outputs yet. On a Mac, turn on the IAC Driver. On Windows, create a loopMIDI port. Or plug in a keyboard. See Help below.';
  }
  renderMidiStatus();
}

function useOutput(output: MIDIOutput | null): void {
  if (output?.id === state.output?.id) return;
  stopBridge();
  state.output = output;
  state.outputNote = '';
  if (output) {
    settings.outputId = output.id;
    settings.outputName = output.name ?? '';
    saveSetting(localStorageOrNull(), 'outputId', output.id);
    saveSetting(localStorageOrNull(), 'outputName', output.name ?? '');
  }
  startBridge();
}

function startBridge(): void {
  stopBridge();
  if (state.bio && state.output && state.sending) {
    state.bridge = createMidiBridge(state.bio, state.output, {
      profile: state.profile,
      channel: state.channel,
      onSend: (name) => sentAt.set(name, performance.now()),
    });
    if (state.solo) state.bridge.solo(state.solo);
  }
  renderMidiStatus();
}

function stopBridge(): void {
  state.bridge?.stop();
  state.bridge = null;
}

function renderMidiStatus(): void {
  els.sending.textContent = state.sending ? 'Stop sending' : 'Start sending';
  let text: string;
  if (!state.output) text = state.outputNote || 'Choose an Output.';
  else if (!state.sending) text = `Not sending to ${state.output.name}. Press Start sending.`;
  else if (!state.bio) text = 'Waiting for SimData.';
  else text = `Sending to ${state.output.name}.`;
  els.midiStatus.textContent = text;
}

function panic(): void {
  stopBridge();
  state.sending = false;
  if (state.output) midiPanic(state.output);
  renderMidiStatus();
  els.midiStatus.textContent = state.output
    ? 'Panic: every channel is silent and sending stopped. Press Start sending to go on.'
    : 'Nothing to silence: choose an Output first.';
}

// ------------------------------------------------------------------ signals and events

function buildRoutes(): void {
  rows.clear();
  const items = describeMidiProfile(state.profile, state.channel).map((route) => {
    const row = makeRow(route);
    rows.set(route.name, row);
    return row.li;
  });
  els.routes.replaceChildren(...items);
  els.profileHint.textContent = PROFILE_HINT[state.profile];
  renderLearn();
}

function makeRow(route: MidiRoute): Row {
  const li = document.createElement('li');
  li.className = 'route';
  if (route.name === 'focus') li.classList.add('is-focus');

  const name = document.createElement('div');
  name.className = 'route-name';
  const led = document.createElement('span');
  led.className = 'led';
  led.title = 'Lights when MIDI goes out';
  const code = document.createElement('code');
  code.textContent = route.name;
  name.append(led, code);

  const meter = document.createElement('div');
  meter.className = 'route-meter';
  let bar: HTMLElement | null = null;
  let pulse: HTMLElement | null = null;
  if (route.kind === 'signal') {
    const track = document.createElement('div');
    track.className = 'meter';
    bar = document.createElement('span');
    track.append(bar);
    meter.append(track);
  } else {
    pulse = document.createElement('div');
    pulse.className = 'pulse';
    meter.append(pulse);
  }
  meter.setAttribute('aria-hidden', 'true');

  const about = document.createElement('div');
  about.className = 'route-about';
  const msg = document.createElement('span');
  msg.className = 'msg';
  msg.textContent = route.message;
  about.append(`${ABOUT[route.name]} · `, msg);

  const learn = document.createElement('button');
  learn.type = 'button';
  learn.className = 'route-learn';
  learn.textContent = 'Learn';
  learn.setAttribute('aria-label', `Learn ${route.name}`);
  learn.setAttribute('aria-pressed', 'false');
  learn.addEventListener('click', () => setSolo(state.solo === route.name ? null : route.name));

  li.append(name, meter, about, learn);
  return { route, li, bar, pulse, led, learn };
}

function setSolo(name: Name | null): void {
  state.solo = name;
  state.bridge?.solo(name);
  renderLearn();
}

function renderLearn(): void {
  for (const [name, row] of rows) row.learn.setAttribute('aria-pressed', String(name === state.solo));
  const row = state.solo ? rows.get(state.solo) : undefined;
  els.learn.hidden = !row;
  els.learn.textContent = row ? learnText(row.route.name, row.route.message, state.profile) : '';
}

/** Meters, event pulses and MIDI lights, once per display frame. */
function draw(): void {
  const bio = state.bio;
  const now = performance.now();
  for (const [name, row] of rows) {
    const lost = bio ? isRouteLost(bio, name) : true;
    row.li.classList.toggle('is-lost', lost);
    if (row.bar && bio) row.bar.style.width = `${(bio.n(name as SignalName) * 100).toFixed(1)}%`;
    if (row.pulse) row.pulse.classList.toggle('is-on', now - (firedAt.get(name) ?? -Infinity) < 150);
    row.led.classList.toggle('is-on', now - (sentAt.get(name) ?? -Infinity) < 150);
  }
  requestAnimationFrame(draw);
}

// ------------------------------------------------------------------ wiring

function localStorageOrNull(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function init(): void {
  for (let ch = 1; ch <= 16; ch++) els.channel.append(new Option(ch === 10 ? '10 (drums in GM)' : String(ch), String(ch)));
  els.channel.value = String(state.channel);
  for (const radio of profileRadios) radio.checked = radio.value === state.profile;

  els.channel.addEventListener('change', () => {
    state.channel = Number(els.channel.value);
    saveSetting(localStorageOrNull(), 'channel', String(state.channel));
    buildRoutes();
    startBridge();
  });
  for (const radio of profileRadios) {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      state.profile = radio.value as MidiProfile;
      saveSetting(localStorageOrNull(), 'profile', state.profile);
      state.solo = null;
      state.bridge?.setProfile(state.profile);
      buildRoutes();
    });
  }
  els.output.addEventListener('change', () => {
    const output = els.output.value ? state.access?.outputs.get(els.output.value) ?? null : null;
    useOutput(output);
  });
  els.sending.addEventListener('click', () => {
    state.sending = !state.sending;
    if (state.sending) startBridge();
    else {
      stopBridge();
      renderMidiStatus();
    }
  });
  els.panic.addEventListener('click', panic);
  els.enable.addEventListener('click', () => void enableMidi());
  els.demo.addEventListener('change', () => startBio(els.demo.checked));

  buildRoutes();
  renderMidiStatus();
  const params = new URLSearchParams(location.search);
  els.demo.checked = params.has('demo');
  startBio(els.demo.checked);
  requestAnimationFrame(draw);

  if (checkMidiSupport()) {
    // Chrome remembers the MIDI permission: when it is already granted, skip the button.
    navigator.permissions
      ?.query({ name: 'midi' as PermissionName })
      .then((permission) => {
        if (permission.state === 'granted') void enableMidi();
      })
      .catch(() => undefined);
  }
}

init();
