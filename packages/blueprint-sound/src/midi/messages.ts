// Raw MIDI 1.0 messages. Channels are 1–16 here, as musicians count them.

const status = (kind: number, channel: number) => kind | ((channel - 1) & 0x0f);
const data7 = (value: number) => Math.max(0, Math.min(127, Math.round(value)));

export const noteOn = (channel: number, note: number, velocity: number): number[] => [
  status(0x90, channel),
  data7(note),
  Math.max(1, data7(velocity)), // velocity 0 would mean note off
];

export const noteOff = (channel: number, note: number): number[] => [status(0x80, channel), data7(note), 0];

export const controlChange = (channel: number, controller: number, value: number): number[] => [
  status(0xb0, channel),
  data7(controller),
  data7(value),
];

/** Program 0–127 (General MIDI program number minus 1). */
export const programChange = (channel: number, program: number): number[] => [status(0xc0, channel), data7(program)];

/** 14-bit pitch bend, 0–16383, centre 8192. */
export const pitchBend = (channel: number, value: number): number[] => {
  const v = Math.max(0, Math.min(16383, Math.round(value)));
  return [status(0xe0, channel), v & 0x7f, (v >> 7) & 0x7f];
};

/** A 0–1 value scaled to a 0–127 MIDI data byte. */
export const to7bit = (x: number): number => data7((Number.isFinite(x) ? x : 0) * 127);

export const CC_MODULATION = 1;
export const CC_EXPRESSION = 11;
export const CC_BRIGHTNESS = 74;
export const CC_REVERB = 91;
export const CC_ALL_SOUND_OFF = 120;
export const CC_RESET_CONTROLLERS = 121;
export const CC_ALL_NOTES_OFF = 123;
export const PITCH_BEND_CENTRE = 8192;
