# T07 · MIDI bridge and the bridge page

## Goal
Send the stream as MIDI from Chrome: to software (with our MIDI map and a learn mode) and to keyboards with built-in sounds (with the General MIDI profile). v1's bridge is a Chrome page; no desktop app.

## Read first
`CLAUDE.md`, `CONTEXT.md` (Bridge, Signal, Event, Signal lost), `contracts.ts`, `bio-schema.json` → `midi` (the map), `docs/gm-profile.md` (the GM profile).

## You own
`packages/blueprint-sound/src/midi/**`, `apps/bridge/**`, `packages/blueprint-sound/test/midi*.test.ts`. Keep the exported names in the current stub (`createMidiBridge`, `MidiBridge`, `MidiSink`, `MidiProfile`, `MidiBridgeOptions`).

## createMidiBridge(bio, output, options)
- **'map' profile:** CCs from `bio.n()` scaled to 0–127, sent at most 30 times per second and only when the value changes; notes for events (note on, note off 100 ms later; heartbeat velocity from `strength`); program change on `state.change` for state ids 0–3. Channel from options (default 1).
- **'gm' profile:** as in `docs/gm-profile.md`: kick on channel 10 for heartbeats, a held pad chord on channel 1 with CC 11 from breath, a new chord on each `breath.out` (quantised to a scale), CC 91 from calm, CC 74 and CC 1 from beta, a detuned copy on channel 2 with pitch bend from coherence, program changes per state, crash on EDA bursts.
- **Solo (learn mode):** `solo(name)` sends only that signal or event so a DAW or keyboard's MIDI learn grabs the right one; `solo(null)` sends everything again.
- **Signal lost:** stop sending a lost signal's CC (do not send 0); release held notes when everything is lost; heartbeats stop by themselves while paused (core).
- `stop()` sends all notes off and reset controllers on the channels used.
- Timestamps: use the event `time` mapped to `performance.now()` for `send(data, timestamp)` when possible, so beats stay tight.

## The bridge page (`apps/bridge`)
Chrome and Edge on a computer only: Safari and iOS have no Web MIDI, so say so plainly there. Output picker (refresh on device change), profile switch (Software map / Keyboard GM), channel, a list of signals and events each with a live meter and a "Learn" (solo) button, a panic button, connection status with Signal lost in plain words, and short help: on a Mac, GarageBand and DAWs listen through the IAC Driver bus (Audio MIDI Setup); on Windows, a loopMIDI port. Same phone-first, accessible style as the player, relative URLs (`base: './'`).

## Done when
- Tests with a fake `Bio` and a fake `MidiSink`: CC scaling and rate limit, note on/off pairs, program changes, GM profile messages, solo, lost behaviour, stop.
- Manual check notes in the PR for a real keyboard if you can't test one (Martial tests on Wednesday).
- `npm run check` and `npm run build` pass. PR `T07: MIDI bridge`.
