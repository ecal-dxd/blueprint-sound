# Several Scenes in your app

Your app shows the body. Sound can tell its state too: one Scene for each thing you want to hear, all playing together, or a Scene for each state of the body. This page shows how, with a starter you copy. You need what the [first sketch](first-sketch.md) needs: SimData and Node.js.

## 1. Get the starter

1. Download [several-scenes.zip](examples/several-scenes.zip) and unzip it. You get a folder called `several-scenes` with the page (`index.html` and its `style.css`) and two Scenes (`calm.scene.json` and `tension.scene.json`).
2. Run it as in the first sketch: open SimData, type `npx blueprint-sound serve ` in Terminal, drag the `several-scenes` folder onto the window, press Enter, and open the address it shows.
3. Click **Start sound**. You hear both Scenes together: a pad for calm and breath, a drone for tension.

The two `.scene.json` files are Scenes saved from the [player](https://ecal-dxd.github.io/blueprint-sound/player/). To use your own, save them from the player with **Save Scene**, put them in the folder, and change the file names at the top of `index.html`.

## 2. What the starter does

```js
const mix = await playScenes({ calm: 'calm.scene.json', tension: 'tension.scene.json' }, bio, audio);
```

`playScenes` loads every file and plays every Scene at once, each with its own instrument. The names on the left (`calm`, `tension`) are yours: you use them to control each Scene. What comes back is a **Mix**: all your Scenes playing together.

Start the sound first (`startAudio`), inside the click, then call `playScenes`. Phones only start sound inside a tap.

## 3. Control the Mix

| Write this | What you hear |
| --- | --- |
| `mix.setVolume('tension', 0.5)` | The tension Scene at half volume. 0 to 1. |
| `mix.mute('calm')` / `mix.unmute('calm')` | The calm Scene goes quiet, then comes back. |
| `mix.solo('calm')` / `mix.solo(null)` | Only the calm Scene, then all again. Good to check what each Scene adds. |
| `mix.pause()` / `mix.resume()` | Everything fades out in 0.3 seconds, then back in. |
| `mix.crossfade('tension', 4)` | The tension Scene fades in and the others fade out, over 4 seconds. |
| `mix.crossfade(mix.names)` | Every Scene comes back. |
| `mix.stop()` | Everything stops. Call `playScenes` again to start over. |

While paused or faded out, a Scene keeps following the body. When it comes back, you hear the body as it is now, not as it was.

## 4. Follow the body's state

```js
mix.follow({ stress: 'tension', meditation: 'calm', default: 'calm' });
```

When SimData's state changes, the Mix crossfades to the Scene you named for it, in 3 seconds. The states are `baseline`, `meditation`, `stress`, `drowsiness`, `coherence`, `focus` (SimData's "Active Focus") and `other`. `default` is for every state you didn't name. Give a list to hear several Scenes in one state: `stress: ['tension', 'calm']`. `mix.follow(null)` stops following.

Try it: tick **Follow the body's state** in the starter, then press **Stress** in SimData.

## 5. Follow a signal

Give `follow` a function instead. It runs 30 times per second and names the Scene to hear:

```js
mix.follow((bio) => (bio.n('calm') > 0.6 ? 'calm' : 'tension'));
```

The Mix waits until the answer has stayed the same for half a second, so a signal near 0.6 doesn't flip the Scenes back and forth. To blend Scenes instead of switching, return how much of each, from 0 to 1:

```js
mix.follow((bio) => ({ calm: bio.n('calm'), tension: 1 - bio.n('calm') }), { hold: 0, fade: 0.5 });
```

`focus` measures activation, not good concentration: it is highest under Stress.

## 6. Follow a SimData playlist

When SimData plays a playlist (rest, then stress, then recovery...), `playlistOf(bio)` says which step plays, and `onPlaylistStep` calls you when the next one starts. Needs blueprint-sound 1.1 or later.

```js
const { playlistOf, onPlaylistStep } = BlueprintSound;
mix.follow((bio) => (playlistOf(bio)?.stepName === 'Cognitive Stress Surge' ? 'tension' : 'calm'));
onPlaylistStep(bio, (step) => console.log('Now:', step.name, step.step + 1));
```

`playlistOf(bio)` is `null` when SimData plays no playlist. Steps count from 0. A real body has no playlist, so keep the sound following the signals too: the playlist only helps you test.

A Scene can follow the playlist on its own. A mapping, an event mapping or a background with `"steps"` plays only in those steps, by their name in SimData's playlist (capitals don't matter). Without `"steps"` it plays in every step, and with no playlist playing everything plays. A background (`"background"`, next to `"mappings"` and `"events"`) holds a sound at a volume from 0 to 1, with no data:

```json
"mappings": [
  { "from": "calm", "to": "warm-pad", "steps": ["Stress"] }
],
"background": [
  { "to": "rain", "volume": 0.6 },
  { "to": "choir", "volume": 0.4, "steps": ["Recovery"] }
]
```

In a Layers Scene, a background's `"to"` is a layer that holds its sound (`"play": "hold"`). Out of its steps a sound fades out over about 2 seconds. A mapping for the same sound in the step playing takes over from the background. The player writes all this for you: make the Scene there, then **Save Scene** or **Copy code**.

## 7. One Scene only

`play` gives you pause and resume too:

```js
const pad = await play('mood-pad', bio, audio);
pad.pause();
pad.resume();
pad.stop();
```

## If something goes wrong

The starter writes the error under the button. "Could not load "calm.scene.json": it is not there (404)" means the file is not in the folder, or its name is different. "The page is open as a file" means you double-clicked `index.html`: open it through `serve` instead. More in [Troubleshooting](troubleshooting.md).

## No internet?

Change the first `<script>` line of `index.html` to:

```html
<script src="/blueprint-sound/blueprint-sound.iife.js"></script>
```

`serve` has its own copy at that address.
