# Glossary

The words used in the player, the bridge page and these pages. Each one comes with an example you can try in the [player](https://ecal-dxd.github.io/blueprint-sound/player/).

## The body

### SimData

The app on your laptop that simulates a body and streams it 30 times per second. It is the only data source of the toolkit: there are no real sensors this semester.
Example: when SimData is closed, the player says **Can't reach SimData** and its circle at the top right turns grey.

### Preset

One of SimData's four body states: Baseline, Deep Meditation, Cognitive Stress and Drowsiness. In this toolkit, "preset" only means these four. What you save yourself is a [Scene](#scene).
Example: press **Stress** in the player. Within 3 seconds the heart speeds up and the breath gets short.

### Signal

A value in SimData's stream that changes all the time, such as breath, bpm, alpha or calm. The full list is [below](#the-signals).
Example: the meter on each mapping in the player, one per signal it reads.

### Focus

A signal that measures **activation, not good concentration**. It is highest under Stress and lowest in Drowsiness. The name comes from SimData, so we keep it, but don't read it as "the person is focused".
Example: switch from Meditation to Stress and watch the focus bar rise.

### Signal lost

A signal is lost when it no longer carries a live body. There are three reasons, and the player names each one:

- "SimData is paused": every signal is lost.
- "A sensor is detached": the six EEG bands, eda.tonic, eda.phasic, calm and focus are lost. Breath and heart keep going.
- "Can't reach SimData": SimData is closed or the connection dropped. Every signal is lost.

What it sounds like: the voices driven by a lost signal fade out over about 2 seconds. Nothing cuts to silence and no pitch drops to zero. While SimData is paused, the heartbeat stops. When the signal comes back, the voices fade back in. A lost signal is not a signal at zero: it keeps its last value.
Example: pause SimData in its own window and listen to the fade. Press **Play** in the player to bring it back.

### Event

A moment found in the signals, such as a heartbeat, the turn of a breath, an EDA burst or a change of state. SimData sends no events itself: the toolkit finds them. The full list is [below](#the-events).
Example: the dot that flashes on an event mapping in the player, such as **Breath out → Next chord**.

### Crossing

An event you make yourself: it happens when a signal passes a level you choose, from 0 to 1, going up, going down, or both. The signal has to go a little past the level, so a signal that wobbles around it counts once.
Example: in the player, **New mapping** → **Crossing** → **Calm**, then drag the level line to 70% and choose **Up**: **Calm over 70% → Bell** rings each time calm rises past 70%. In your own page, `bio.onCross('calm', 0.7, …)` does the same (see [your first sketch](first-sketch.md#6-when-a-signal-crosses-a-level)).

### Artifact

A sensor problem, not a feeling. SimData can fake three: a **blink**, a **clench** (of the jaw) and a **detach** (a sensor falls off). A detach lasts until someone presses **Reattach sensor** in the player, or **Normalize signals** in SimData.
Example: make a sensor detach in SimData, then press **Reattach sensor** in the player.

### State and stage

The **state** is SimData's name for what the body is doing now, such as "Cognitive Stress / Overload". The **stage** says where SimData is in its programme, such as "Preset: Deep Meditation / Flow".
Example: change the preset and the state name in the player changes with it.

## The sound

### Instrument

A sound engine with named inputs that mappings drive. The player has four ready-made ones: Heart & Breath, Band Choir, Mood Pad and Drone Pack. **Layers** plays your own sounds instead.
Example: choose **Band Choir** to hear one voice per EEG band.

### Input

A knob on an instrument, from 0 to 1, that a mapping turns.
Example: Mood Pad has the inputs mood, brightness, swell and density.

### Trigger

A button on an instrument that an event presses.
Example: in Mood Pad, every breath.out presses the trigger chord, and the pad moves to the next chord.

### Mapping

A rule that connects one signal to one input of an instrument, or one event to one trigger. A mapping has:

- a **range** ("Part of the signal" in the player): the part of the signal it uses, for example only the top half. In the player, a sound you make plays only inside this part and fades out when the signal leaves it (`"outside": "off"` in the Scene file);
- a **curve** (in code and Scene files): how it bends the signal (linear: straight; exp: stays low, then rises fast; log: rises fast, then levels off; smooth: an S shape);
- **invert** ("Flip" in the player): flips it, so high becomes low;
- **contrast** ("Contrast" in the player, 0 is off): makes small changes of the signal bigger, around where it has been lately;
- **smoothing**: how slowly it follows the signal.
- **steps** ("Plays in" in the player): while SimData plays a playlist, the steps it plays in. Without them it plays in every step.

Example: in Mood Pad, the mapping **Calm → Mood**: the calmer the body, the more open the harmony.

### Scene

A saved set of mappings for one instrument. You save it as a file that ends in `.scene.json`, hand it in and share it, and load it back later.
Example: click **Save Scene** at the bottom right of the player, then **New or upload** at the bottom left and **Upload a Scene** with the same file.

### Background

A sound in a Scene that plays on its own, at a volume you set, whatever the body does: music, rain, a drone under the rest. It keeps playing when a signal is lost. Like a mapping, it can play in every step of a playlist or only in some.
Example: in the player, **New mapping** → **Background** → **Airy breath** at 40%, in the **Recovery** step only.

### Pack

A folder of sound files in one musical key, with a file called `pack.json` that says which signal or event plays each file. The Drone Pack instrument plays a pack.
Example: the starter pack has four looping layers in D (sub, body, air, tension) and gusts for EDA bursts.

### Layer

One sound that one mapping drives: a signal sets its volume, or an event plays it. In **Layers**, each of your sounds is a layer: a sound file, a SoundFont, an SFZ, a built-in tone or a tone you made with **Create a tone**.
Example: choose **Layers**, add a rain recording, and let calm set its volume.

### Mix

Several Scenes playing together in one page, each with its own volume. A mix can crossfade from one Scene to another, or follow the body's state.
Example: in your own page, play a calm Scene and a tension Scene together, and let the body's state fade from one to the other.

## The toolkit

### Player

The ready-made web page where you hear the instruments driven by SimData, change their mappings and save Scenes. It works on laptops and phones.
Example: https://ecal-dxd.github.io/blueprint-sound/player/

### Bridge

The part of the toolkit that carries SimData's stream to tools that can't read it themselves. For now, it is a page in Chrome that sends MIDI to keyboards and music software.
Example: https://ecal-dxd.github.io/blueprint-sound/bridge/

### Demo

A fake SimData built into the toolkit. Use it when SimData is not running. The body is made up, but it moves like SimData's.
Example: click **Use the demo body** in the player when SimData is missing. **Use SimData instead**, behind the circle at the top right, brings SimData back.

### Toolkit, package, kit and recipe

- The **toolkit** is everything we made for the course: the player, the bridge page, the instruments, the packs, the recipes and these words.
- A **package** is a part you install from npm. Ours is called `blueprint-sound`.
- A **kit** is all the toolkit pieces for one kind of tool: the browser, patching software, audio code or devices.
- A **recipe** is a teaching unit that comes in week 2: an instrument and its mappings, explained and built in several tools.

## The signals

The names below are the ones you use in mappings and in code. Each signal also has a 0 to 1 version: 0 is the bottom of its usual range, 1 the top.

| Signal | What it is | Unit | In the presets |
|---|---|---|---|
| `breath` | How full the lungs are. | 0 empty to 1 full | One breath every 3 s (Stress) to 12 s (Drowsiness) |
| `bpm` | Heart rate. It rises a little on each breath in and falls on each breath out. | beats per minute | About 54 (Drowsiness) to 98 (Stress) |
| `rmssd` | Heart rate variability: how much the time between beats changes. Higher when relaxed. | milliseconds | About 36 (Stress) to 72 (Meditation) |
| `coherence` | How smoothly heart and breath move together. | 0 to 1 | 0.2 (Stress) to 0.85 (Meditation) |
| `delta` | EEG band, 0.5 to 4 Hz: deep, slow brain waves. | 0 to 1 | Highest in Drowsiness |
| `theta` | EEG band, 4 to 8 Hz: drowsy or deeply relaxed. | 0 to 1 | High in Drowsiness and Meditation |
| `alpha` | EEG band, 8 to 12 Hz: awake and relaxed. | 0 to 1 | Highest in Meditation, lowest in Stress |
| `smr` | EEG band, 12 to 15 Hz: calm and alert. | 0 to 1 | Highest in Meditation |
| `beta` | EEG band, 15 to 30 Hz: effort, active thinking. | 0 to 1 | Highest in Stress |
| `gamma` | EEG band, 30 to 50 Hz: fast activity. It also jumps when the jaw clenches. | 0 to 1 | Highest in Stress |
| `eda.tonic` | Skin conductance level: slowly rises with stress. It changes over tens of seconds. | µS (microsiemens) | About 2 (Drowsiness) to 11.5 (Stress) |
| `eda.phasic` | Quick skin responses: flat at rest, then a burst that rises for about a second and fades over about 10 seconds. | µS | Rare. Even under Stress, at most one every 15 s or so |
| `calm` | SimData's calm score, made from alpha, coherence and low beta. | 0 to 1 | 0.17 (Stress) to 0.85 (Meditation) |
| `focus` | Activation, **not good concentration**. See [Focus](#focus). | 0 to 1 | 0.2 (Drowsiness) to 0.54 (Stress) |

EEG means electroencephalography: brain waves measured on the head. Each band is the strength of one speed of brain wave. The six bands don't add up to 1, and one band's 0.5 is not the same as another's. EDA means electrodermal activity: how well the skin conducts electricity, which goes up as we sweat a little.

The toolkit also works out three values of its own:

| Name | What it is |
|---|---|
| `heart.phase` | Where we are inside one heartbeat, from 0 to 1. |
| `breath.phase` | Where we are inside one breath: 0 when the breath in starts, about 0.5 when the breath out starts. |
| `breath.rate` | Breaths per minute, measured over the last breaths. |

## The events

| Event | When it happens |
|---|---|
| `heartbeat` | On every heartbeat. SimData only sends the heart rate, so the toolkit rebuilds the beats. Each beat has a strength from 0 to 1, from coherence. |
| `breath.in` | The breath in starts (the lungs are empty). |
| `breath.out` | The breath out starts (the lungs are full). |
| `eda.burst` | A quick skin response starts. |
| `state.change` | SimData's state name changes, for example from Baseline to Stress. |
| `stage.change` | SimData's stage name changes, for example when it switches mode. |
| `artifact.on` | A sensor problem starts: a blink, a clench or a detach. Not a feeling. |
| `artifact.off` | The sensor problem ends. |
| a signal and a level | A [crossing](#crossing): the signal passes the level you chose, going up, down or both. |

## Setup words

### Terminal and Command Prompt

The app where you type commands. On a Mac it is Terminal (Cmd + Space, type Terminal). On Windows, use Command Prompt (Start, type `cmd`).

### Node.js

A program that runs JavaScript outside the browser. You need it on your laptop for the `serve` command. Install the LTS version from [nodejs.org](https://nodejs.org).

### npm and npx

**npm** is the public library of JavaScript packages, where `blueprint-sound` lives. **npx** comes with Node.js: it downloads a package's tool and runs it, as in `npx blueprint-sound serve`.

### serve

The command `npx blueprint-sound serve` turns your laptop into a small web server on the Wi-Fi. Your phone opens the player (or your own page) from it and gets SimData's live data through it. It shows a QR code.

### QR code

The square code `serve` shows. Point your phone's camera at it to open the address without typing it.

### Router

The Wi-Fi box in the classroom. Your laptop and your phone must both be on it. (It has nothing to do with the [bridge](#bridge).)

### http and https

Two kinds of web address. `https://` pages are secure. An iPhone won't let a secure page read live data from your laptop, so phones use the `http://` address that `serve` shows. The browser may call it "Not secure": that is normal on the classroom network.

### "Access other apps and services on this device"

Chrome asks this before a website may talk to an app on your laptop, such as SimData. Click **Allow** on the player and the bridge page. Older versions of Chrome say "Look for and connect to any device on your local network".

### Firewall

The part of macOS or Windows that asks before an app accepts connections from other devices. Allow SimData and node, so your phone can connect.

### MIDI

The language that keyboards and music software speak. It sends notes (with a velocity: how hard), controls and program changes. The bridge page speaks MIDI in Chrome and Edge on a laptop, not in Safari and not on phones.

### Channel

MIDI has 16 channels, like 16 cables in one. In General MIDI, channel 10 is always drums.

### CC

A control change: a MIDI knob with a value from 0 to 127. The Software (map) profile sends each signal as a CC, for example breath on CC 28.

### Program change

A MIDI message that picks a sound on a keyboard. With the Keyboard (GM) profile, each preset picks its own sound.

### General MIDI (GM)

A standard set of 128 sounds and a drum kit that most keyboards with built-in sounds share. The bridge page's **Keyboard (GM)** profile uses it, so any such keyboard plays something sensible.

### Learn

A button next to each signal and event in the bridge page. It sends only that one, so your music software's MIDI learn picks the right one. Press it again to send everything.

### Panic

A button in the bridge page that stops every note at once.

### IAC Driver and loopMIDI

Virtual MIDI cables that connect the bridge page to music software on the same laptop. The IAC Driver is built into macOS. loopMIDI is a free app for Windows.

### Console

The panel in Chrome where your code's messages appear. Open it with Cmd + Option + J on a Mac, or Ctrl + Shift + J on Windows.

### CDN

A public server that hosts npm packages for web pages. `https://cdn.jsdelivr.net/npm/blueprint-sound@1` loads the toolkit into any page with one line.
