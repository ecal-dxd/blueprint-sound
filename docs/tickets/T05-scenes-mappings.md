# T05 · Mappings, Scenes and play()

## Goal
The engine that connects the stream to instruments: a Scene's mappings run live, can be edited live, and are saved and loaded as `.json` files that students hand in and share.

## Read first
`CLAUDE.md`, `CONTEXT.md` (Mapping, Scene, Signal lost, Preset ≠ Scene), `contracts.ts` (`Mapping`, `EventMapping`, `Scene`, `SceneRunner`, `Bio`, `Instrument`, `AudioKit`).

## You own
`packages/blueprint-sound/src/scene/**` and `packages/blueprint-sound/test/scene*.test.ts`. Keep the exported names in the current stub (`runScene`, `parseScene`, `sceneToJSON`, `downloadScene`, `loadSceneFile`, `play`, `Playing`).

## Behaviour
- **runScene(bio, instrument, scene):** on every frame (`bio.onFrame`), for each enabled mapping read `bio.n(from)`, apply `inRange` (rescale and clamp), `curve` (`linear`, `exp` = x², `log` = √x, `smooth` = smoothstep), `invert`, then `outRange`, optional extra `smoothing`, and call `instrument.set(to, value, bio.clock())`. Inputs not driven by any mapping stay at their `default`.
- **Events:** each enabled `EventMapping` subscribes with `bio.on(from, e => instrument.trigger(to, e.time, strength))`; strength is `e.strength` for heartbeats, 1 otherwise.
- **Signal lost:** when a mapping's source is lost (`bio.lost(name)`; derived names follow their source: `heart.phase` ← bpm, `breath.*` ← breath), call `instrument.setLost(to, true)` once; call it with `false` when the signal returns. Hold the last value meanwhile.
- `update(scene)` swaps mappings live without recreating the instrument; `stop()` unsubscribes everything.
- **parseScene(json):** validate `format`, `version`, instrument id, every signal, event, input and trigger name (names against `SIGNALS`, `DERIVED`, `EVENTS`), ranges inside 0–1; throw an `Error` whose message a student understands ("Mapping 3 reads 'hart', which is not a signal. Signals are: …"). Unknown extra fields are ignored. Input and trigger names are checked against the instrument when `runScene` starts (warn in the console, skip the mapping).
- **sceneToJSON** (2-space JSON), **downloadScene** (`<name>.scene.json` via a Blob link), **loadSceneFile** (`File` → `parseScene`).
- **play(id, bio, audio, scene?):** create the instrument from the registry (`instruments[id].create(audio.ctx)`), connect `output` to `audio.input`, run `scene ?? defaultScene`, return `{ instrument, runner, stop() }` (stop disconnects and disposes).
- Scene `volume` scales the instrument output through a gain you create in `play`.

## Done when
- Tests with a fake `Bio` and a fake `Instrument` (write them in your test helpers): curves and ranges, live update, events, lost/return calls, parse errors, JSON round trip.
- `npm run check` and `npm run build` pass. PR `T05: mappings and scenes`.
