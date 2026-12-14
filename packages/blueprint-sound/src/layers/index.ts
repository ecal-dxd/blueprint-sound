// Layers: each mapping drives its own sound layer, with sounds the student
// adds (sound files, packs, SoundFonts, SFZ), built-in tones or tones they
// make (a recipe in the Scene, see made-tones.ts).
//
//   const library = new SoundLibrary();
//   await library.add(files);
//   const layers = await play('layers', bio, audio, scene, { sounds: library });
export {
  createLayers,
  parseLayers,
  layerId,
  layerNote,
  equalPower,
  sameLayers,
  paramInput,
  parseParamInput,
  LAYER_PARAMS,
  LAYER_PARAM_DEFAULTS,
  LAYER_PARAM_LABELS,
  LAYERS_ID,
  MELODIES,
  OUTPUT_GAIN as LAYERS_OUTPUT_GAIN,
} from './layers.js';
export type { Layer, LayerParam, LayerSound, LayersInstrument, LayersOptions, LayersSettings, Melody } from './layers.js';
export { SoundLibrary, SOUNDS_FOLDER, soundsOfSceneZip } from './library.js';
export type { AddResult, LayerSuggestion, SoundChoice, SoundKind } from './library.js';
export { isLayersScene, layersSceneToJSON, layersSceneZip, missingSounds, needsZip, parseLayersScene, runLayers } from './scene.js';
export type { LayersScene } from './scene.js';
export { decodeSound, isAudioFile, multiSoundSet, singleSoundSet, zonesFor, FILE_ROOT } from './samples.js';
export type { SampleSet, SampleZone } from './samples.js';
export { parseSoundFont } from './sf2.js';
export type { SoundFont, SoundFontPreset } from './sf2.js';
export { parseSfz, sfzSampleSet } from './sfz.js';
export type { SfzInstrument, SfzRegion } from './sfz.js';
export { KEYS, SCALES, SCALE_LABELS, SCALE_NAMES, noteFromFileName, noteName, parseNote, scaleNotes } from './scale.js';
export type { ScaleName } from './scale.js';
export { SUSTAINED_TONES, TONES, TONE_HINTS, TONE_LABELS, toneSampleSet } from './tones.js';
export type { ToneName } from './tones.js';
export {
  builtInSampleSet,
  closestTone,
  DEFAULT_RECIPE,
  describeRecipe,
  madeToneSound,
  parseToneRecipe,
  RECIPE_LIMITS,
  recipeKey,
  recipeOf,
  recipeSampleSet,
  TONE_CHARACTER_HINTS,
  TONE_CHARACTER_LABELS,
  TONE_CHARACTERS,
  TONE_STARTS,
  toneRecipe,
} from './made-tones.js';
export type { MadeToneSound, ToneCharacter, ToneRecipe } from './made-tones.js';
export { playNote } from './voice.js';
export type { Voice } from './voice.js';
export { readZip, writeZip } from './zip.js';
export { dragHasFiles, filesFromDrop, filesFromInput } from './drop.js';
export { layersSceneLoader, looksLikeZip, openLayersZip, playLayers } from './play.js';
export type { OpenedLayers, OpenLayersOptions, PlayingLayers } from './play.js';

// loadScene() and playScenes() open Layers Scenes (.zip or .scene.json) once
// this module is loaded. scene/ never imports layers/, so this goes this way.
import { registerSceneLoader } from '../scene/load.js';
import { layersSceneLoader as loader } from './play.js';
registerSceneLoader(loader);
