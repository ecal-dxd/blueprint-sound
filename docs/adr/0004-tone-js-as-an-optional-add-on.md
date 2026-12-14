# Tone.js comes as an optional add-on that students pass in

The core package is plain Web Audio with no runtime dependencies. Students, though, often know [Tone.js](https://tonejs.github.io/) and want its synths and effects moved by the body. We decided (14 December 2026, Martial: "yess add it") to ship a small add-on at `blueprint-sound/tonejs` (`dist/tonejs.js`, and `dist/tonejs.iife.js` for a script tag). It shares the toolkit's AudioContext with Tone.js (`useTone`), drives Tone.js parameters from signals (`mapSignal`) and plays Tone.js instruments on Events and Crossings (`mapEvent`).

The add-on never imports Tone.js. Students load Tone.js themselves and pass the `Tone` namespace in, and the add-on describes the few parts it touches as plain types. `tone` is an optional peer dependency (`^14.7.0 || ^15.0.0`), so installing `blueprint-sound` alone installs no Tone.js, and pages that don't load the add-on load nothing more.

## Considered options

- **Tone.js inside the core**: every page would load about 350 kB (80 kB gzipped) it may not use, and the core would follow Tone.js's release pace.
- **A separate npm package**: a second name to publish and keep in step for a handful of functions. A subpath of the same package ships with the same version.
- **Import Tone.js in the add-on (a bundled copy)**: two copies of Tone.js on one page when a student also loads their own, each with its own AudioContext.
- **Only a docs page with code to copy**: students would each copy the context sharing, the Signal lost fades and the timing fixes, and get them slightly wrong.

## Consequences

- The rule "no runtime dependencies, no Tone.js inside the package" still holds for the core (`src/` outside `src/tonejs/`). Only `src/tonejs/` may touch Tone.js, and only through what the student passes in.
- The add-on reuses the core's mapping math and Signal lost timings, so a mapping sounds the same in a Scene and in Tone.js code.
- Some Tone.js nodes are built on AudioWorklet and fail on plain http (ADR 0003): Freeverb, JCReverb, PluckSynth, BitCrusher, FeedbackCombFilter, LowpassCombFilter. The add-on says so in the console, and the docs point to `Tone.Reverb`.
- `Tone.Transport`, `Tone.Destination` and `Tone.context` stay on Tone's first AudioContext. The docs tell students to use `Tone.getTransport()`, `Tone.getDestination()` and `Tone.getContext()`.
- The docs and the example pin the Tone.js CDN script to one version (15.1.22), so a Tone.js release does not change a sketch during the semester.
- The add-on ships in 1.1.0, after 1.0.0.
