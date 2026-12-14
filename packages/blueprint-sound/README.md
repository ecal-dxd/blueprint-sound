# blueprint-sound

Turn the body simulated by [SimData](https://github.com/ecal-mid/datastreamer) (breath, heartbeat, EEG bands, skin conductance, calm and focus) into sound, in the browser on a laptop or a phone. Made for ECAL's Master Digital Experience Design.

**Site, player and bridge page:** https://ecal-dxd.github.io/blueprint-sound/

## In a page (no install)

```html
<script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1"></script>
<button id="start">Start sound</button>
<script>
  const bio = BlueprintSound.connect();   // SimData on this laptop, or the laptop that served this page
  bio.on('heartbeat', (beat) => console.log('beat at', beat.bpm, 'BPM'));
  document.getElementById('start').onclick = async () => {
    const audio = await BlueprintSound.startAudio({ bio });   // needs a tap or click
    await BlueprintSound.play('mood-pad', bio, audio);
  };
</script>
```

No SimData at hand? `BlueprintSound.connect({ demo: true })` uses a built-in fake.

## With a bundler

```sh
npm install blueprint-sound
```

```js
import { connect, startAudio, play } from 'blueprint-sound';
```

## On a phone

iPhones block live data on secure (https) pages, so phones load your page from your laptop:

```sh
npx blueprint-sound serve            # serves the player
npx blueprint-sound serve my-sketch  # or your own folder
```

Scan the QR code with the phone. Laptop and phone must be on the same Wi-Fi.

## What you get

- `connect()`: every signal in its own unit (`bio.value('bpm')`) and 0–1 (`bio.n('breath')`), events (`heartbeat`, `breath.in`, `breath.out`, `eda.burst`, `state.change`…), and Signal lost when SimData pauses, a sensor detaches or the connection drops.
- `bio.onCross('calm', 0.7, callback)`: your own event, each time a signal passes a level (up, down or both).
- Playlists: `playlistOf(bio)` and `onPlaylistStep(bio, callback)` follow SimData's playlists, and a mapping can play only in the steps you choose.
- `startAudio()`: sound that starts from one tap and keeps going on phones.
- Four instruments: Heart & Breath, Band Choir, Mood Pad, Drone Pack. `play()` starts one with its default Scene.
- Layers: your own sounds (audio files, SoundFonts, SFZ, built-in tones or tones you make in the player), one per mapping. Save a Layers Scene from the player as a `.zip` with its sounds, and play it in your page with `playScenes()` or `loadScene()`.
- Scenes: mappings from signals to instrument inputs, saved as `.scene.json` files. A mapping can use only part of a signal, bend it with a curve, smooth it, and add contrast so small changes become audible. `play()` returns `pause()`, `resume()` and `stop()`.
- `playScenes()`: several Scenes together in your own page, with volume, mute, solo, pause, crossfades, and crossfades that follow SimData's state (`mix.follow({ stress: 'tension', default: 'calm' })`). `loadScene()` loads `.scene.json` files with errors that say what to fix.
- `createMidiBridge()`: the stream as MIDI, for software or keyboards with built-in sounds (Chrome and Edge).

A note on `focus`: it measures activation, not good concentration. It is highest under Stress.

## With Tone.js (optional)

`blueprint-sound/tonejs` connects [Tone.js](https://tonejs.github.io/) (14.7 or later) to the body. The package never loads Tone.js: you load it and pass it in, so pages without it load nothing more.

```html
<script src="https://cdn.jsdelivr.net/npm/tone@15.1.22/build/Tone.js"></script>
<script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1"></script>
<script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/tonejs.iife.js"></script>
<script>
  const { useTone, mapSignal, mapEvent } = BlueprintSoundToneJs;
  const bio = BlueprintSound.connect();
  document.getElementById('start').onclick = async () => {
    const audio = await BlueprintSound.startAudio({ bio });
    useTone(Tone, audio);   // Tone.js plays through the toolkit's AudioContext, volume and limiter
    const level = new Tone.Gain(0).toDestination();
    const filter = new Tone.Filter(800, 'lowpass').connect(level);
    new Tone.PolySynth().connect(filter).triggerAttack(['D3', 'A3', 'E4']);
    mapSignal(bio, 'calm', level.gain, { outRange: [0.3, 0.8] });   // a volume: fades out while calm is lost
    mapSignal(bio, 'calm', filter.frequency, { outRange: [300, 3000], curve: 'exp' });
    mapEvent(bio, 'heartbeat', new Tone.MembraneSynth().toDestination(), { note: 'D1' });
    mapEvent(bio, 'calm', new Tone.FMSynth().toDestination(), { level: 0.7, note: 'A5' });   // calm rises past 0.7
  };
</script>
```

With a bundler: `npm install tone`, then `import * as Tone from 'tone'` and `import { useTone, mapSignal, mapEvent } from 'blueprint-sound/tonejs'`.

- `mapSignal()` takes a mapping's options (`inRange`, `outRange` in the parameter's own unit, `curve`, `invert`, `smoothing`, `contrast`). When the signal is lost, a volume fades out over about 2 seconds; other parameters hold.
- `mapEvent()` plays a Tone.js instrument or Player on an event, or on a crossing (`level`, `direction`), at the event's own time. Two notes on one instrument never share a start time (Tone.js would throw).
- On plain http (phones), Tone.js nodes built on AudioWorklet don't run: Freeverb, JCReverb, PluckSynth, BitCrusher, FeedbackCombFilter, LowpassCombFilter. For space, use Tone.Reverb.
- `Tone.Transport`, `Tone.Destination` and `Tone.context` keep Tone's first AudioContext. After `useTone()`, use `Tone.getTransport()`, `Tone.getDestination()` and `Tone.getContext()`.

Guide and starter with three recipes: https://ecal-dxd.github.io/blueprint-sound/docs/tonejs.html

## Versions

Load major version `@1` (as above): you get fixes automatically, and nothing in 1.x breaks your code. What changed in each version: [CHANGELOG.md](https://github.com/ecal-dxd/blueprint-sound/blob/main/packages/blueprint-sound/CHANGELOG.md).

Code: MIT. The starter drone pack: CC0.
