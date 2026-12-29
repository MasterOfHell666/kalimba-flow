import assert from "node:assert/strict";
import { test } from "node:test";
import * as edit from "../public/converter/edit.js";
import { parseSong } from "../public/js/core/song.js";
import { catalog } from "./helpers.js";

// Manual tab edits of the converter: the results must stay valid song files.

const note = (tine, pitch) => ({ tine, pitch });
const beats = (song) => song.events.map((e) => e.beat);

function run(op, song, ...args) {
  const edited = edit[op](song, ...args);
  parseSong(JSON.stringify(edited), catalog);
  return edited;
}

/** 4/4, every event the middle C (tine 12 of kalimba-21). */
function makeSong(at, tempo = [{ beat: 0, bpm: 120 }]) {
  return {
    format: "kalimba-flow-song",
    version: 1,
    title: "t",
    instrument: "kalimba-21",
    tuning: "c-major",
    timeSignature: [4, 4],
    tempo,
    events: at.map((beat) => ({ beat, duration: 0.5, notes: [note(12, 60)] })),
  };
}

test("replacing a note and building a chord", () => {
  const song = makeSong([0, 1]);
  assert.deepEqual(run("setNotes", song, 1, [note(13, 64)]).events[1].notes, [note(13, 64)]);
  assert.equal(song.events[1].notes[0].pitch, 60); // the original stays for undo
  const chord = run("setNotes", song, 0, [note(14, 67), note(12, 60), note(13, 64)]);
  assert.deepEqual(chord.events[0].notes.map((n) => n.pitch), [60, 64, 67]);
});

test("a rest keeps the time", () => {
  const song = makeSong([0, 1, 2]);
  assert.deepEqual(beats(run("setNotes", song, 1, [])), [0, 2]);
  assert.deepEqual(beats(run("removeEvents", song, [0, 2])), [1]);
});

test("a note into an empty slot", () => {
  const song = makeSong([0, 2]);
  const edited = run("insertEvent", song, 1, 0.5, [note(14, 67), note(13, 64)]);
  assert.deepEqual(beats(edited), [0, 1, 2]);
  assert.deepEqual(edited.events[1], { beat: 1, duration: 0.5, notes: [note(13, 64), note(14, 67)] });
  assert.deepEqual(beats(run("insertEvent", song, 3.5, 0.5, [note(12, 60)])), [0, 2, 3.5]);
});

test("deleting a passage moves the rest back", () => {
  const song = makeSong([0, 1, 1.5, 2.25, 4]);
  // Not bound to barlines: any passage goes, and what follows moves back by its length.
  assert.deepEqual(beats(run("deleteRange", song, 1, 1.75)), [0, 1.5, 3.25]);
  assert.deepEqual(beats(run("deleteRange", song, 0, 1)), [0, 0.5, 1.25, 3]);
});

test("deleting a passage keeps the tempo", () => {
  const song = makeSong([0, 8, 12], [{ beat: 0, bpm: 120 }, { beat: 5, bpm: 90 }, { beat: 12, bpm: 100 }]);
  // The change at beat 5 is removed with the passage, but its tempo goes on: it moves to the cut.
  assert.deepEqual(run("deleteRange", song, 4, 6).tempo, [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 90 }, { beat: 10, bpm: 100 }]);
  // A change right after the cut wins over the one removed.
  assert.deepEqual(run("deleteRange", song, 4, 12).tempo, [{ beat: 0, bpm: 120 }, { beat: 4, bpm: 100 }]);
  // Cutting from the start keeps a tempo at beat 0.
  assert.deepEqual(run("deleteRange", song, 0, 8).tempo, [{ beat: 0, bpm: 90 }, { beat: 4, bpm: 100 }]);
});
