// Ticket T05: mappings, scenes and play().
//
//   runScene(bio, instrument, scene)  run a scene's mappings live
//   parseScene(json)                  check a scene file, with errors students can act on
//   sceneToJSON / downloadScene / loadSceneFile   save and load .scene.json files
//   play(id, bio, audio, scene?)      the one-liner: instrument + audio + scene
//   mapValue(mapping, n)              what one mapping does to a 0–1 value (to draw curves)
export { runScene } from './runner.js';
export { parseScene, sceneToJSON, SCENE_FORMAT } from './parse.js';
export { downloadScene, loadSceneFile, sceneFileName } from './files.js';
export { play } from './play.js';
export type { Playing } from './play.js';
export { CURVES, mapValue, OUTSIDE_FADE, OUTSIDES, outsideGain, sourceOf as sourceSignalOf } from './mapping.js';
