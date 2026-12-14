# blueprint-sound

Turn the body simulated by [SimData](https://github.com/ecal-mid/datastreamer) (breath, heartbeat, EEG bands, skin conductance, calm and focus) into sound, in the browser on a laptop or a phone, or on a keyboard with built-in sounds. Made for ECAL's Master Digital Experience Design.

> **Status:** on npm as [`blueprint-sound`](https://www.npmjs.com/package/blueprint-sound) since 14 December 2026. What each version brings: the [changelog](packages/blueprint-sound/CHANGELOG.md).

## For students

```html
<script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1"></script>
<button id="start">Start sound</button>
<script>
  const bio = BlueprintSound.connect();          // SimData on this laptop, or the laptop that served this page
  bio.on('heartbeat', (beat) => console.log('beat', beat.bpm));
  document.getElementById('start').onclick = async () => {
    const audio = await BlueprintSound.startAudio({ bio });
    await BlueprintSound.play('mood-pad', bio, audio);
  };
</script>
```

On a phone: run `npx blueprint-sound serve` on your laptop and scan the QR code.

## Repository

| Path | What |
|---|---|
| `packages/blueprint-sound` | The npm package: core, audio, instruments, scenes, MIDI, the fake SimData and the `serve` command |
| `apps/player` | The player page |
| `apps/bridge` | The bridge page (MIDI, Chrome) |
| `packs/drone-starter` | The starter drone pack (CC0) |
| `docs/` | Plan, decision records, SimData protocol, tickets |
| `CONTEXT.md` | Glossary |

```sh
npm install
npm run fake-simdata   # a fake SimData on ws://127.0.0.1:8081
npm run dev:player     # the player, on http://<your-ip>:5173
npm run check          # type check and tests
npm run build
```

Code: MIT. Sounds: see each pack's licence.
