# Blueprint Sound

A toolkit that lets ECAL Master Digital Experience Design students turn the body simulated by SimData into sound, from ready-made instruments to their own apps and devices.

## Language

### The data

**SimData**:
The biofeedback simulator (repository `ecal-mid/datastreamer`) that streams a simulated body. It is the toolkit's only data source.
_Avoid_: datastreamer (that is the repository's name), sensor, device

**Preset**:
One of SimData's named body states: Baseline, Deep Meditation, Cognitive Stress or Drowsiness.
_Avoid_: using "preset" for anything the toolkit saves

**Signal**:
A continuous value in SimData's stream, such as breath, bpm, alpha or calm.
_Avoid_: channel, metric, data point, parameter

**Focus**:
A signal that measures activation, not good concentration: it is highest under Stress and lowest in Drowsiness. The name comes from SimData and is kept so students see one word everywhere.
_Avoid_: concentration, attention, activation (as a second name for the same signal)

**Signal lost**:
The state of a signal that no longer carries a live body: SimData is paused, a sensor is detached, or the connection to SimData has dropped.
_Avoid_: dropout, silence, zero (a lost signal is not a signal at zero)

**Event**:
A moment derived from signals, such as a heartbeat, a breath turn, an EDA burst, a change of state or a crossing.
_Avoid_: trigger, message, cue

**Crossing**:
An event that happens when a signal passes a level the student chooses (0–1): going up, going down, or both. The signal has to go a small margin past the level, so a signal that wobbles around it counts once.
_Avoid_: threshold, level event, trigger

### The sound

**Instrument**:
A sound engine with named inputs that mappings drive.
_Avoid_: synth, patch, sketch

**Mapping**:
A rule that connects one signal or event to one input of an instrument, with its range, curve and smoothing.
_Avoid_: binding, link, preset

**Scene**:
A saved set of mappings. A Layers Scene also holds its layers.
_Avoid_: preset, configuration, setup

**Mix**:
Several Scenes playing together in one page, each with its own volume, that can crossfade or follow the body's state.
_Avoid_: playlist, bus, group

**Layer**:
One sound that one mapping drives: a signal sets its volume, or an event plays it. A pack's sound files are layers, and so are the student's own sounds in a Layers Scene.
_Avoid_: track, stem, voice

**Tone**:
A sound the toolkit makes in the browser, with no file: a built-in tone, or one a student makes with **Create a tone** in New mapping. A made tone is saved in the Scene as a short recipe (character, brightness, thickness, movement, octave, fade in, fade out), so it plays in any page.
_Avoid_: synth, patch, preset (a preset is a SimData body state)

**Pack**:
A folder of sound files in one key, with a manifest that says which signal or event drives each file.
_Avoid_: sample library, bank, sound kit

### Teaching and the toolkit

**Toolkit**:
Everything we build for the course: the kits, recipes, packs, the bridge and the shared vocabulary.
_Avoid_: library, framework

**Package**:
A part of the toolkit that can be installed from npm, such as the web package.
_Avoid_: library, module

**Player**:
The ready-made web page where students hear the instruments driven by SimData, change their mappings and save scenes.
_Avoid_: app (SimData is the app), demo, dashboard

**Bridge**:
The part of the toolkit that carries SimData's stream to tools that cannot read it directly, starting with MIDI.
_Avoid_: relay, proxy, router (the router is the Wi-Fi box)

**Recipe**:
A teaching unit: an instrument and its mappings, documented and built in several tools.
_Avoid_: example, tutorial, demo

**Kit**:
All the toolkit pieces for one kind of tool that students work in: the browser, patching software, audio code, or devices.
_Avoid_: package, module, plugin
