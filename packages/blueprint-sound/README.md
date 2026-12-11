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
- `startAudio()`: sound that starts from one tap and keeps going on phones.
- Four instruments: Heart & Breath, Band Choir, Mood Pad, Drone Pack. `play()` starts one with its default Scene.
- Scenes: mappings from signals to instrument inputs, saved as `.json` files. `play()` returns `pause()`, `resume()` and `stop()`.
- `playScenes()`: several Scenes together in your own page, with volume, mute, solo, pause, crossfades, and crossfades that follow SimData's state (`mix.follow({ stress: 'tension', default: 'calm' })`). `loadScene()` loads `.scene.json` files with errors that say what to fix.
- `createMidiBridge()`: the stream as MIDI, for software or keyboards with built-in sounds (Chrome and Edge).

A note on `focus`: it measures activation, not good concentration. It is highest under Stress.

Code: MIT. The starter drone pack: CC0.
