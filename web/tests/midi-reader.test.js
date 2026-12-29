import assert from "node:assert/strict";
import { test } from "node:test";
import { MidiReadError, readMidi } from "../public/js/core/midi-reader.js";
import { assertClose } from "./helpers.js";
import { makeMidi, melody, midiFile, TPB, trackChunk } from "./midi-factory.js";

const pitches = (midi) => midi.notes.map((n) => n.pitch);

test("reads parts and marks drums", () => {
  const midi = readMidi(
    makeMidi([melody(60, 64), melody(36, 38)], { channels: [0, 9], programs: [73, 0], names: ["Flute", "Drums"] }),
  );
  const [flute, drums] = midi.parts;
  assert.deepEqual(flute, {
    id: 0, track: 1, channel: 0, name: "Flute", program: 73, isDrum: false, noteCount: 2, minPitch: 60, maxPitch: 64,
  });
  assert.equal(drums.isDrum, true);
});

test("seconds follow tempo changes", () => {
  const midi = readMidi(makeMidi([melody(60)], { bpm: 120, tempoChanges: [[TPB * 2, 60]] }));
  assertClose(midi.seconds(TPB), 0.5, 1e-9);
  assertClose(midi.seconds(TPB * 2), 1, 1e-9);
  assertClose(midi.seconds(TPB * 3), 2, 1e-9);
});

test("tolerates broken SysEx", () => {
  // Real files from the web carry SysEx with data bytes over 127.
  const sysex = trackChunk([[0, [0xf0, 3, 0x41, 0xff, 0xf7]]]);
  assert.deepEqual(pitches(readMidi(makeMidi([melody(60, 62)], { extraTracks: [sysex] }))), [60, 62]);
});

test("reads running status, note-on with zero velocity and notes never released", () => {
  const midi = readMidi(midiFile([trackChunk([[0, [0x90, 60, 90]], [TPB, [60, 0]], [TPB, [62, 80]], [TPB * 3, [64, 70]]])]));
  assert.deepEqual(midi.notes, [
    { start: 0, end: TPB, pitch: 60, velocity: 90, part: 0 },
    { start: TPB, end: TPB * 3, pitch: 62, velocity: 80, part: 0 },
    { start: TPB * 3, end: TPB * 3, pitch: 64, velocity: 70, part: 0 },
  ]);
});

test("rejects what is not a MIDI file and a file cut short", () => {
  assert.throws(() => readMidi(Buffer.from("not a midi file")), MidiReadError);
  assert.throws(() => readMidi(makeMidi([melody(60, 62)]).slice(0, -10)), MidiReadError);
});
