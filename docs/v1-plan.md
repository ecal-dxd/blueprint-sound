# v1 plan (decided with Martial, 11 December 2026)

Students of ECAL's Master Digital Experience Design start a semester project on **Friday 18 December 2026**. Each student runs SimData on their own laptop and turns its simulated body into sound, in the browser on a laptop or a phone, or on a keyboard with built-in sounds.

## What ships in v1

| Piece | What it does | Ticket |
|---|---|---|
| Web package `blueprint-sound` | Connects to SimData, smooths signals, derives events (heartbeat, breath in and out, EDA burst, state change), reports signal lost. Works the same on a phone as on a laptop, in the player or inside a student's own project. | T01 core, T02 audio and phones |
| Instruments | Heart & Breath, Band Choir, Mood Pad, Drone Pack. | T03, T04 |
| Mappings and Scenes | Mappings drive instruments; a Scene is a saved set of mappings, downloaded and loaded as a `.json` file. | T05 |
| Player | The ready-made page: hear the four instruments, change mappings, save Scenes. Laptop and phone. | T06 |
| Bridge page (Chrome) | MIDI out with learn mode, plus the General MIDI profile for keyboards with built-in sounds. | T07 |
| Serve command | `npx blueprint-sound serve` serves the player, or a student's own folder, over plain http on the Wi-Fi with a QR code, so phones get live data (ADR 0003). | T08 |
| Starter drone pack | Our own synthesised CC0 pack for the Drone Pack. | T09 |
| Release, site, CI | GitHub Pages site, CI, package build and release checks. | T10 |
| Quickstart and glossary | For students: Mac first, plus Windows; Node; phones; router; keyboards. | T11 |
| Four recipe cards | Week 2, not part of this sprint. | later |

## Dates

- **Sat 12 – Sun 13 Dec**: each ticket opens its pull request.
- **Mon 14 Dec**: integration on `main`; Martial reviews.
- **Tue 15 Dec**: the repository goes public, the pages go live on GitHub Pages (`ecal-dxd.github.io/blueprint-sound`), version 1.0.0 is ready for Martial to publish on npm.
- **Wed 16 Dec**: 30-minute test on Martial's Mac with SimData, Chrome, a keyboard, an iPhone, an Android phone and the classroom router.
- **Fri 18 Dec**: kickoff. Week 1 is Listen and Tweak (player on laptops and phones, bridge page). Code starts in week 2.

## Decisions that shape the code

- **SimData 1.3.0 stays unchanged** (ADR 0001). Read its WebSocket as it is; fill the gaps in the toolkit. Never copy the schema in SimData's `examples/web-client/README.md`: it is wrong. The real protocol is in `docs/simdata-protocol.md`.
- **Public code, public npm package** (ADR 0002). Students load major version `@1`: no breaking changes during the semester. Nothing secret or personal in the repository.
- **Phones load pages over plain http from the student's laptop** (ADR 0003). So browser code must work in a non-secure context: no AudioWorklet, no reliance on Screen Wake Lock or service workers, and it must work on iPhone Safari and Android Chrome.
- **Signal lost**: when SimData pauses, a sensor detaches or the connection drops, the affected voices fade out over about 2 seconds, the heartbeat stops while paused, and the player says why. Nothing jumps to silence or to a zero pitch.
- **`focus` keeps its name**, but it measures activation (highest under Stress). Say so wherever students meet it.
- **Not in v1**: VCV Rack, Ableton, OSC, a desktop bridge, boards and other devices, real sensors.
- **Sounds**: only our own synthesised sounds or CC0 files go in the repository.
