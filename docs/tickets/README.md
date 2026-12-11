# v1 tickets

One thread per ticket, all in parallel. Every ticket builds against `packages/blueprint-sound/src/contracts.ts` and the fake SimData, so none has to wait for another to start. Each brief lists the paths it owns; stay inside them (see `CLAUDE.md`).

| Ticket | What | Owns | Integrates with |
|---|---|---|---|
| [T01](T01-core.md) | Core: `connect()`, signals, events, signal lost | `packages/blueprint-sound/src/core/` | everyone (the core thread also does integration on Mon 14 Dec) |
| [T02](T02-audio-phones.md) | Audio start, master bus, phone survival | `packages/blueprint-sound/src/audio/` | T05, T06 |
| [T03](T03-instruments-heart-choir.md) | Instruments: Heart & Breath, Band Choir | `src/instruments/heart-breath.ts`, `band-choir.ts` | T05, T06 |
| [T04](T04-instruments-pad-drone.md) | Instruments: Mood Pad, Drone Pack, pack loader | `src/instruments/mood-pad.ts`, `drone-pack.ts`, `src/packs/` | T09, T06 |
| [T05](T05-scenes-mappings.md) | Mappings, Scenes, `play()` | `packages/blueprint-sound/src/scene/` | T01, T03, T04, T06 |
| [T06](T06-player.md) | The player page | `apps/player/` | T01–T05, T08, T10 |
| [T07](T07-bridge-midi.md) | MIDI bridge and the bridge page | `packages/blueprint-sound/src/midi/`, `apps/bridge/` | T01, T10 |
| [T08](T08-serve.md) | `npx blueprint-sound serve` | `packages/blueprint-sound/bin/`, `src/node/` | T06, T10 |
| [T09](T09-starter-pack.md) | Starter drone pack (synthesised, CC0) | `packs/drone-starter/` | T04, T10 |
| [T10](T10-release-site-ci.md) | Build pipeline, GitHub Pages site, release checks | `.github/`, `site/`, `scripts/`, package `scripts/` | everyone |
| [T11](T11-student-docs.md) | Quickstart and glossary for students | `docs/students/` | everyone |

Target: every pull request open by **Sunday 13 December**, integration on **Monday 14**, public release **Tuesday 15**.

Not in this sprint: the four recipe cards (week 2), VCV Rack, Ableton, OSC, devices.
