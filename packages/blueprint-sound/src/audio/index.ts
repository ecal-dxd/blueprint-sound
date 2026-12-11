// Ticket T02: audio start, master bus and phone survival.
//
// startAudio() gives a page one AudioContext with a master bus
// (input → volume → limiter → speakers), and keeps sound going on phones:
// the iPhone silent switch, the screen going to sleep, calls and app switches.
// tapToStart() puts a "Tap to start sound" button in front of it.
export { startAudio } from './kit.js';
export { tapToStart, type TapToStartOptions } from './tap-to-start.js';
