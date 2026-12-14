# Tone.js in your sketch

[Tone.js](https://tonejs.github.io/) is a free library full of synths, effects and samplers. The toolkit gives you the body; Tone.js can give it a voice. This page shows how to connect the two in your own page. You need what the [first sketch](first-sketch.md) needs: SimData and Node.js.

Tone.js is optional: the toolkit works without it, and nothing changes for pages that don't load it.

## 1. Get the example

1. Download [tonejs.zip](examples/tonejs.zip) and unzip it. You get a folder called `tonejs`. Or first [try it](examples/tonejs/?simdata=demo:) with a fake body.
2. Run it as in the [examples](examples.md): open SimData, type `npx blueprint-sound serve ` in Terminal, drag the `tonejs` folder onto the window, press Enter, and open the address it shows.
3. Click **Start sound**. You hear two recipes together: **Heart and breath** (a soft kick on every heartbeat, wind that breathes) and **Calm pad and bells** (a pad that opens up with calm, and bells when calm crosses a level). **Mute** turns one off, to hear what the other does.
4. The third recipe, **Heart tempo**, starts muted: a beat that speeds up and slows down with the heart rate. Mute Heart and breath, then unmute Heart tempo (see [6. A beat at the speed of the heart](#6-a-beat-at-the-speed-of-the-heart) for why not both).
5. In SimData, press **Deep Meditation**, then **Cognitive Stress**: the pad opens, then closes, a bell rings at each crossing, and Heart tempo speeds up from about 60 to about 100 beats per minute. Pause SimData: everything fades out in about 2 seconds.

## 2. The three lines that connect them

Load three scripts, in this order: Tone.js, the toolkit, then the toolkit's Tone.js add-on.

```html
<script src="https://cdn.jsdelivr.net/npm/tone@15.1.22/build/Tone.js"></script>
<script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1"></script>
<script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/tonejs.iife.js"></script>
```

The add-on gives you `BlueprintSoundToneJs`. Then, inside the click:

```js
const { useTone, mapSignal, mapEvent } = BlueprintSoundToneJs;
const bio = BlueprintSound.connect();

document.getElementById('start').onclick = async () => {
  const audio = await BlueprintSound.startAudio({ bio });
  useTone(Tone, audio);

  const level = new Tone.Gain(0).toDestination();
  const filter = new Tone.Filter(800, 'lowpass').connect(level);
  const pad = new Tone.PolySynth().connect(filter);
  pad.triggerAttack(['D3', 'A3', 'E4']);
  mapSignal(bio, 'calm', level.gain, { outRange: [0.3, 0.8] });
  mapSignal(bio, 'calm', filter.frequency, { outRange: [300, 3000], curve: 'exp' });

  const kick = new Tone.MembraneSynth().toDestination();
  mapEvent(bio, 'heartbeat', kick, { note: 'D1' });
};
```

- `useTone(Tone, audio)`: Tone.js now plays through the toolkit's sound. Its times and the times of SimData's events are the same, so beats land on time. What you send `.toDestination()` goes through the toolkit's volume. You don't need `Tone.start()`.
- `mapSignal(bio, 'calm', level.gain, …)`: a [mapping](glossary.md#mapping) in code. Calm turns the pad up. As `level.gain` is a volume, the pad also fades out when calm is lost (SimData paused), instead of droning on.
- `mapSignal(bio, 'calm', filter.frequency, …)`: calm also opens the filter, from 300 Hz to 3000 Hz.
- `mapEvent(bio, 'heartbeat', kick, …)`: the kick plays on every heartbeat, at the heartbeat's own time.

Make your Tone.js instruments **after** `useTone()`, inside the click. One made before it lives in another sound engine, and you hear nothing from it.

For the same reason, `Tone.Transport`, `Tone.Destination` and `Tone.context` (the ones in Tone.js examples online) still point to that other engine. Write `Tone.getTransport()`, `Tone.getDestination()` and `Tone.getContext()` instead.

## 3. A signal moves a sound: mapSignal

```js
mapSignal(bio, signal, parameter, options);
```

The parameter is a Tone.js parameter, like `filter.frequency`, `synth.volume`, `tremolo.frequency` or `Tone.getTransport().bpm`. Pass the parameter itself, not its value (`synth.volume`, not `synth.volume.value`). You can also pass your own function: it gets each new value and its time.

| Option | What it does |
| --- | --- |
| `outRange: [300, 3000]` | What the parameter gets at the bottom and at the top of the signal, in its own unit: Hz for a frequency, dB for a volume, BPM for a tempo. |
| `inRange: [0.4, 0.9]` | Use only this part of the signal (0 to 1). |
| `curve: 'exp'` | `'linear'` (default), `'exp'` (slow, then fast: good for frequencies), `'log'` or `'smooth'`. |
| `invert: true` | Upside down: a high signal gives the bottom of `outRange`. |
| `smoothing: 1` | Glide over about 1 second: slower, softer moves. |
| `contrast: 0.5` | Makes small changes of the signal bigger, so you hear them. 0 is off, 1 is ×10. |
| `lost: 'hold'` | What happens when the signal is lost (see below). |

These are the options of a mapping in a Scene file, so what you try in the [player](https://ecal-dxd.github.io/blueprint-sound/player/) works here too.

To follow a signal in its own unit, give the signal's own range as `outRange`: `{ outRange: BlueprintSound.rangeOf('bpm') }` gives the heart rate in beats per minute (see section 6).

## 4. An event plays a sound: mapEvent

```js
mapEvent(bio, event, instrument, options);
```

The event is one of the toolkit's [events](glossary.md#the-events): `'heartbeat'`, `'breath.in'`, `'breath.out'`, `'eda.burst'`, `'state.change'`… The instrument is a Tone.js instrument (`Synth`, `PolySynth`, `MembraneSynth`, `NoiseSynth`, `FMSynth`, `Sampler`…) or a `Player`, which starts.

| Option | What it does |
| --- | --- |
| `note: 'A4'` | The note it plays. Default `'D4'`. A list is a chord for a `PolySynth`: `['D3', 'A3']`. |
| `duration: '4n'` | How long: `'8n'` (default), `'4n'`, `'2n'` or seconds. |
| `velocity: 0.5` | How hard, 0 to 1. Default 1. |

`note` and `velocity` can also be functions of the event. A heartbeat has `strength` (0 to 1, from coherence):

```js
mapEvent(bio, 'heartbeat', kick, { note: 'D1', velocity: (beat) => 0.4 + 0.6 * beat.strength });
```

Or give your own function. It gets the time first, as Tone.js callbacks do:

```js
mapEvent(bio, 'breath.in', (time, breath) => noise.triggerAttackRelease('2n', time));
```

## 5. A signal crosses a level

Give a signal instead of an event, and the `level` it crosses, from 0 to 1. It plays each time the signal passes the level: a [crossing](glossary.md#crossing).

```js
mapEvent(bio, 'calm', bell, { level: 0.7, note: 'A5' });                      // calm rises past 70%
mapEvent(bio, 'calm', bell, { level: 0.3, direction: 'down', note: 'D4' });   // calm falls under 30%
```

`direction` is `'up'` (default), `'down'` or `'both'`. A signal that wobbles around the level plays once, not again and again.

## 6. A beat at the speed of the heart

There are two ways, and they don't sound the same.

**A sound on each heartbeat**: `mapEvent(bio, 'heartbeat', kick)`. It lands exactly on each heartbeat, with the small irregularities of a real heart, and it stops when the heart stops. Nothing plays between two beats. Heart and breath does this.

**Music whose tempo is the heart rate**: Tone.js has its own clock, the Transport, that plays loops and sequences. Let the heart rate drive its tempo:

```js
const transport = Tone.getTransport();
new Tone.Sequence((time, note) => bass.triggerAttackRelease(note, '8n', time), ['D2', 'D2', 'A1', 'E2'], '4n').start(0);
mapSignal(bio, 'bpm', transport.bpm, { outRange: BlueprintSound.rangeOf('bpm'), smoothing: 2 });
transport.start();
```

Each `'4n'` of the sequence is one beat, so the bass plays once per heartbeat on average, and `'8n'` or `'16n'` notes fill the space between. The music speeds up under stress and slows down in meditation. `smoothing: 2` makes the tempo glide over a few seconds, instead of wobbling with each breath (the heart rate rises a little as you breathe in). Heart tempo does this.

Which one? The heartbeat is the more direct: it *is* the heart. The tempo is better for music with a groove, notes between the beats, or a sound that should change slowly. It follows the heart rate, not each heartbeat, so the two drift apart: don't play both on the same rhythm. That is why Heart tempo starts muted.

Want the change to be bigger than the body's? Widen `outRange`, like `[30, 180]`. When the signal is lost, the tempo keeps its last value: give the music a volume that a signal drives (see below), so it fades out.

## 7. When a signal is lost

When SimData pauses, a sensor detaches or the connection drops, the signal is lost. Then:

- A volume (a `Gain`'s `gain`, or a `volume`) fades out over about 2 seconds, and comes back with the signal.
- Anything else (a frequency, a tempo) keeps its last value. A pitch never drops to zero.
- Events stop: no heartbeat while SimData is paused.

So give every sound that plays all the time a volume that a signal drives, like `level.gain` above: it fades out when its signal is lost. The example does it for the wind, the pad and the beat. To choose yourself, write `lost: 'hold'` (keep the last value) or a number (glide to it), like `lost: 200` for a filter.

## 8. On a phone

Phones open your page over plain `http://` from your laptop. There, a few parts of Tone.js don't work: `Freeverb`, `JCReverb`, `PluckSynth`, `BitCrusher`, `FeedbackCombFilter` and `LowpassCombFilter` (the console says so). For space, use `Tone.Reverb` instead.

Check your sketch on your phone early, not the day before you show it.

## Good to know

- `focus` measures activation, not good concentration: it is highest under Stress and lowest in Drowsiness.
- `@1` loads the toolkit's version 1, with fixes by itself. Tone.js is pinned to `15.1.22`, so it doesn't change during the semester.
- Every `mapSignal` and `mapEvent` returns a function that stops it: `const stop = mapEvent(…); stop();`.
- With npm and a bundler (Vite): `npm install blueprint-sound tone`, then `import * as Tone from 'tone'` and `import { useTone, mapSignal, mapEvent } from 'blueprint-sound/tonejs'`.

## No internet?

1. Save [Tone.js](https://cdn.jsdelivr.net/npm/tone@15.1.22/build/Tone.js) in your folder (right-click, **Save Link As…**) while you have internet.
2. Change the three script lines to:

```html
<script src="Tone.js"></script>
<script src="/blueprint-sound/blueprint-sound.iife.js"></script>
<script src="/blueprint-sound/tonejs.iife.js"></script>
```

`serve` has its own copy of the toolkit at `/blueprint-sound/`, so this works with no internet, but only through `serve`.
