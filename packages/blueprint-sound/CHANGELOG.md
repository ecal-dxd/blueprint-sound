# Changelog

Versions follow [semantic versioning](https://semver.org): in 1.x, fixes and new features never break your code. Load `blueprint-sound@1` to get them automatically.

## 1.1.0 (14 December 2026)

### With Tone.js (optional)

- `blueprint-sound/tonejs` (CDN: `dist/tonejs.js`, or `dist/tonejs.iife.js` for a script tag, global `BlueprintSoundToneJs`): use [Tone.js](https://tonejs.github.io/) 14.7 or later with the toolkit. The package never loads Tone.js, so nothing changes for pages without it; `tone` is an optional peer dependency.
- `useTone(Tone, audio)`: Tone.js plays through the toolkit's AudioContext, volume and limiter, on the same clock as SimData's events.
- `mapSignal(bio, 'calm', filter.frequency, { outRange: [300, 3000] })`: a signal drives a Tone.js parameter, with a mapping's options (part of the signal, curve, invert, smoothing, contrast). When the signal is lost, a volume fades out over about 2 seconds and other parameters hold.
- `mapEvent(bio, 'heartbeat', kick, { note: 'D1' })`: an event or a crossing (`{ level: 0.7 }`) plays a Tone.js instrument or Player at the event's own time.
- Student guide "Tone.js in your sketch", with a starter page and three recipes: Heart and breath, Calm pad and bells, Heart tempo (Tone's Transport follows the heart rate).

### Tools

- The Player: a playlist started in SimData's own window shows all its steps' names and lengths at once, not "Step 2" until each step has played.

## 1.0.0 (14 December 2026)

The first version, for the Master Digital Experience Design course at ECAL.

### In your page

- `connect()` reads SimData 1.3.0: every signal in its own unit (`bio.value('bpm')`) and from 0 to 1 (`bio.n('breath')`), lightly smoothed. `bio.send()` controls SimData (preset, pause, speed, artifacts).
- Events the toolkit finds in the signals: `heartbeat`, `breath.in`, `breath.out`, `eda.burst`, `state.change`, `stage.change`, `artifact.on` and `artifact.off`.
- Crossings: `bio.onCross('calm', 0.7, callback)` runs each time a signal passes a level, going up, down or both. A signal that wobbles around the level counts once.
- Signal lost: when SimData pauses, a sensor detaches or the connection drops, sounds fade out over about 2 seconds, and come back with the signal.
- `connect({ demo: true })`: a built-in fake SimData, for working without it.
- `startAudio()`: sound starts from one tap or click, and keeps going on iPhone and Android.
- Playlists: `playlistOf(bio)` says which step of a SimData playlist plays (its name, number, time and length), `onPlaylistStep(bio, callback)` runs when a step starts. `startPlaylist()`, `seekPlaylistStep()`, `nextPlaylistStep()` and `prevPlaylistStep()` move SimData; `listPlaylists(bio)` lists SimData's playlists.
- The demo body (`connect({ demo: true })`) plays playlists too, with two of its own.
- Own sound per playlist step: a mapping or event mapping with `"steps": ["Stress"]` plays only in those steps of a SimData playlist (by name). In the other steps its sound fades out over about 2 seconds and its events stay silent. `stepsOf`, `playsInStep` and `withSteps` read and set it.
- Background: a Scene's `"background"` list holds sounds at a volume, with no data, in every step or in the steps given (`{ "to": "rain", "volume": 0.6, "steps": ["Rest"] }`). It keeps playing when signals are lost. `backgroundOf` and `withBackground` read and set it.

### Sound

- Four instruments: Heart & Breath, Band Choir, Mood Pad and Drone Pack (with the starter drone pack, CC0).
- Layers: your own sounds, one per mapping: audio files, SoundFonts (`.sf2`), SFZ, built-in tones or tones you make, with pitch, brightness, pan and space that signals can move.
- Made tones: a tone built from a short recipe (character, brightness, thickness, movement, octave, fades), rendered in the browser with no sound file. `toneRecipe()`, `madeToneSound()` and `describeRecipe()` build and describe them.
- Scenes: mappings from signals and events to an instrument, saved as `.scene.json` (or `.zip` with your own sounds). A mapping can use only part of a signal, bend it with a curve, flip it, smooth it, and add contrast so small changes become audible. An event mapping can play on a crossing.
- `play()` plays one Scene, with `pause()`, `resume()` and `stop()`.
- `playScenes()` plays several Scenes together (a Mix): volume, mute, solo, pause, crossfades, and crossfades that follow the body's state.
- `loadScene()` loads Scene files, with errors that say what to fix.

### MIDI

- `createMidiBridge()` sends signals and events as MIDI to software or to keyboards with built-in sounds (General MIDI), in Chrome and Edge.

### Tools

- The Player: build Scenes by ear, in the browser, on a laptop or a phone. In New mapping, a Crossing plays a sound each time a signal passes a level: drag the level on the live trace and pick Up, Down or Both. **Create a tone** opens its own window to make a tone by ear, with a live preview that follows the signal.
- The Player's **Copy code**, next to Save Scene: the code that plays your Scene in your own page, to paste. A list picks a whole page, a page with a canvas for your visuals (`draw()` reads the Scene's signals, each event and crossing has its hook), or only the code for a page you already have. The code shows before you copy it. Sound files you added come from the Scene's `.zip` next to your page.
- The Player: **Playlist**, next to the body buttons, starts one of SimData's playlists. Its steps show above the Scene: tap one to go there, and **Loop** a step, or drag across steps to loop them, while you make your Scene.
- The Player: **Plays in** on each mapping and in **New mapping** chooses the playlist steps it plays in; the Scene lists mappings under their steps. **Background** in New mapping adds a sound that plays with no data, at a volume.
- `npx blueprint-sound serve`: serves the Player or your own folder to phones on the same Wi-Fi, with a QR code and SimData's live data, and the toolkit itself so your pages work with no internet.
- `npx blueprint-sound serve` passes SimData's list of playlists on to phones (`/simdata/api/playlists`).
- The CDN script: `<script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1"></script>` gives `window.BlueprintSound`.
- TypeScript types for everything above.
