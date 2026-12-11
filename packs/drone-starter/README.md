# Starter drones in D

The pack the **Drone Pack** instrument plays by default: four loops in the key of D that sound good alone and in any mix, plus three sounds for EDA bursts. Every sound is synthesised by `generate.mjs`, so the whole folder is free to use, change and share (CC0, see `LICENSE.txt`).

## The layers

Each layer is a seamless loop. The data decides how loud each one is.

| Layer | What you hear | Driven by (default) |
|---|---|---|
| `sub` (20 s) | A deep, round D (D1 and D2) that swells slowly. A second D2, a hair higher, beats with it about every 10 s. Phone speakers can't play this low: on a phone you hear its upper harmonics as a soft hum. | `theta` (drowsiness) |
| `body` (18 s) | A warm pad of open fifths and octaves (D and A, from D2 to A4). Each note breathes at its own pace, with a gentle chorus and a little reverb. | `calm` |
| `air` (16 s) | High, glassy harmonics of D (D, A and E, from D5 up) that twinkle in and out over a soft breath of high noise, in a long reverb. The reward layer. | `coherence` |
| `tension` (17 s) | A buzzing, rough cluster around D3 (C#, D, Eb and G#), a little distorted, with a fluttering hiss and sparse crackle. | `beta` |

The layers have different lengths, so the mix of all four only repeats after hours.

## The one-shots (`eda.burst`)

| File | What you hear |
|---|---|
| `burst_01_gust.wav` | A gust of wind that swells to its peak after 1.2 s, about when the skin-conductance response peaks, with a faint whistle on D and A. |
| `burst_02_metal.wav` | A bright struck metal bar on A: short and clangy. |
| `burst_03_gong.wav` | A low struck plate on D, like a small gong. It rings for about 3 s and bends slightly down. |

## Make your own pack

Copy this folder, replace the sounds and edit `pack.json`. Keep these rules so your layers mix well:

- **One key** for every layer (the key goes in `pack.json` and in the file names).
- **Seamless loops**: the end of the loop must flow into its start with no click. Cut at a zero crossing or bake a crossfade into the file. `loopStart` and `loopEnd` (seconds) say where the loop is inside the file.
- **Levels**: each layer about −20 LUFS, peaks under −1 dBFS. The data, not the file, sets the balance.
- **Web files**: WAV, 16-bit, mono, 32 kHz or 44.1 kHz. No MP3 or AAC: they add silence at the ends and the loop clicks.
- **Licence**: only your own sounds or CC0 sounds if you share the pack. Say where each sound comes from in `LICENSE.txt`.

## How it is made

`node packs/drone-starter/generate.mjs` rewrites the WAV files and `pack.json` (about 10 s, Node 20 or later, no dependencies). The same seed always gives the same files. Options: `--preview` writes a 64 s mix to `masters/preview-mix.wav`; `--masters` writes 48 kHz / 24-bit versions to `masters/` (not committed).

- **Tuning**: A = 440 Hz, so D4 = 293.66 Hz. The other notes are pure intervals over D (3:2 fifths, 9:8 for E), so the fifths never beat.
- **Seamless by construction**: every oscillator and every slow movement makes a whole number of cycles in the loop, and noise, filters and reverb run around the loop until their tails wrap into the start. Each file also holds 0.25 s of the loop's end before `loopStart` and 0.25 s of its start after `loopEnd`, so a browser that resamples the file has clean sound on both sides of the loop points.
- **Levels** are measured with ITU-R BS.1770 (LUFS) and checked by the tests in `packages/blueprint-sound/test/pack-starter.test.ts`.
