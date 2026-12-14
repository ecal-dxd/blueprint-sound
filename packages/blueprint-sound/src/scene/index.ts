// Ticket T05: mappings, scenes and play().
//
//   runScene(bio, instrument, scene)  run a scene's mappings live
//   parseScene(json)                  check a scene file, with errors students can act on
//   sceneToJSON / downloadScene / loadSceneFile   save and load .scene.json files
//   play(id, bio, audio, scene?)      the one-liner: instrument + audio + scene (pause, resume, stop)
//   mapValue(mapping, n)              what one mapping does to a 0–1 value (to draw curves)
//   crossOf(eventMapping)             the crossing an event mapping listens to ({ signal, level, ... }), or null
//   stepsOf / playsInStep / withSteps  a mapping that plays only in some steps of a SimData playlist
//   backgroundOf / withBackground     a Scene's background sounds: they play with no data
//
// Scenes in students' own pages:
//   loadScene(s) / loadScenes(...)   load .scene.json files next to the page (and more, via registerSceneLoader)
//   playScenes(scenes, bio, audio)   several scenes together: volume, mute, solo, crossfade, follow SimData's state
export { runScene } from './runner.js';
export { parseScene, sceneToJSON, SCENE_FORMAT } from './parse.js';
export { downloadScene, loadSceneFile, sceneFileName } from './files.js';
export { play } from './play.js';
export type { Playing } from './play.js';
export { CONTRAST_AVERAGE, contrastGain, contrastValue, crossOf, CURVES, glide, mapValue, OUTSIDE_FADE, OUTSIDES, outsideGain, sourceOf as sourceSignalOf } from './mapping.js';
export { playsInStep, stepsOf, withSteps } from './steps.js';
export type { HasSteps } from './steps.js';
export { BACKGROUND_VOLUME, backgroundOf, withBackground } from './background.js';
export type { Background } from './background.js';
export { loadScene, loadScenes, registerSceneLoader } from './load.js';
export type { LoadedScene, SceneLoader, ScenePlayback, SceneSource } from './load.js';
export { playScenes, stateKeyOf, STATE_KEYS } from './mix.js';
export type { AddOptions, FollowOptions, FollowRule, FollowStates, Mix, MixOptions, MixScene, SceneChoice, SceneRef, StateKey } from './mix.js';
