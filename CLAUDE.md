# blueprint-sound: notes for agents

A toolkit that lets ECAL Master Digital Experience Design students turn the body simulated by **SimData** into sound, on laptops and phones. v1 must be public and working on **Tuesday 15 December 2026**; students start on Friday 18 December. Several Claude threads build it in parallel, one ticket each.

## Read first

1. `CONTEXT.md`: the glossary. Use its words in code, UI text and docs (Signal, Event, Signal lost, Instrument, Mapping, Scene, Pack, Player, Bridge, Preset = a SimData body state only).
2. `docs/v1-plan.md` and `docs/adr/`: scope, dates and the decisions behind them.
3. `packages/blueprint-sound/src/contracts.ts`: the shared types every ticket builds against.
4. Your brief in `docs/tickets/`.
5. `docs/simdata-protocol.md` when you touch SimData's data.

## Rules

- **Stay inside the paths your ticket owns.** If you need a change elsewhere, above all in `contracts.ts`, `bio-schema.json`, `src/index.ts`, the instrument registry or root configs, do not make it. Write it under "Contract change request" in your pull request description, and work around it locally in your own files until it lands.
- **Browser code has no runtime dependencies.** Plain Web Audio, no Tone.js inside the package. One exception (ADR 0004): the optional add-on in `src/tonejs/` works with a Tone.js the student loads and passes in; it never imports Tone.js, and `tone` stays an optional peer dependency.
- **Plain http on phones** (ADR 0003): no AudioWorklet, no reliance on Screen Wake Lock or service workers. Test assumptions against iPhone Safari and Android Chrome. Start audio only from a tap or click.
- **SimData 1.3.0 stays unchanged** (ADR 0001). Never copy the schema in SimData's `examples/web-client/README.md`.
- **Signal lost** never jumps to silence or to a zero pitch: fade the affected voices over about 2 seconds.
- **`focus` measures activation**, not good concentration. Say so wherever students see it.
- **Sounds**: only our own synthesised sounds or CC0 files in the repository.
- **English** everywhere. Student-facing text is short and plain.
- The repository becomes public on 15 December: nothing secret or personal.

## Working

- `npm install`, then `npm run check` (type check and tests) and `npm run build` must pass before a pull request.
- No SimData in your container? Run `npm run fake-simdata` (a fake SimData on ws://127.0.0.1:8081), or use `FakeSimDataSocket` / `connect({ demo: true })` in code.
- Tests use Vitest; put them in `packages/blueprint-sound/test/` or `apps/<app>/test/`, named after your ticket's module.
- Git: branch `tNN-short-name` from `main`, open a pull request to `main` titled `TNN: …`. Martial reviews; do not merge your own pull request. Rebase on `main` when other tickets land.
