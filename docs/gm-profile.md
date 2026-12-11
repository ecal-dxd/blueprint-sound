# General MIDI profile (for keyboards with built-in sounds)

Our default MIDI map (see `bio-schema.json` → `midi`) uses undefined CCs 20–31, 102–103, so they never clash in software. A keyboard's built-in sounds ignore those CCs. The **GM profile** speaks the controllers every General MIDI keyboard understands. Support varies by model, especially for CC 74, 91 and 93: test with the actual keyboard.

| Data | GM message | What you hear |
|---|---|---|
| Heartbeat | Note 36 (bass drum) on **channel 10** (GM drums), velocity from strength | A kick on every beat, breathing with RSA |
| Breath | CC 11 Expression on channel 1, under a held pad chord | Swells with each breath |
| Breath turns | A new pad chord, quantised to a scale, on each `breath.out` | Harmony moves with breathing |
| Calm | CC 91 Reverb send (channels 1 and 2) | Calm opens the space |
| Beta (or focus) | CC 74 Brightness (GM2) and CC 1 Modulation | Tension brightens and wobbles the tone |
| Coherence | Pitch bend on a second, detuned copy of the pad on channel 2 | Pure at high coherence, beating as it falls |
| State | Program change on channel 1: Baseline 89 (Pad 1 "new age"), Meditation 92 (Pad 4 "choir"), Stress 97 (FX 1 "rain"), Drowsiness 15 (Tubular Bells); GM program numbers are 1-based here, send number − 1 | Each state gets its own sound |
| EDA burst | Note 49 (crash cymbal) on channel 10 | A rare accent |

Connection: a keyboard with a USB "to host" port appears as a MIDI device. Older keyboards with only 5-pin MIDI IN need a USB-MIDI interface. GarageBand on a Mac listens to the IAC Driver bus (enable it in Audio MIDI Setup). Windows has the Microsoft GS Wavetable Synth built in.
