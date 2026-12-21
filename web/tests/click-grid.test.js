import assert from "node:assert/strict";
import { test } from "node:test";
import { clickGrid } from "../public/js/core/click-grid.js";
import { PauseCut } from "../public/js/core/pauses.js";
import { SONG_FORMAT, SONG_VERSION } from "../public/js/core/song.js";

const song = (timeSignature, ...beats) => ({
  format: SONG_FORMAT,
  version: SONG_VERSION,
  title: "test",
  instrument: "kalimba-21",
  tuning: "c-major",
  timeSignature,
  tempo: [{ beat: 0, bpm: 60 }],
  events: beats.map((beat) => ({ beat, duration: 1, notes: [{ tine: 12, pitch: 60 }] })),
});

test("quarters with the measure accented", () => {
  const s = song([3, 4], 0, 5);
  const grid = clickGrid(s, PauseCut.of(s, 64), 3);
  assert.deepEqual(Array.from(grid.beats), [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(Array.from(grid.accents), [1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
});

test("eighths in six-eight", () => {
  const s = song([6, 8], 0, 2.5);
  const grid = clickGrid(s, PauseCut.of(s, 64), 0);
  assert.equal(grid.beats.length, 8);
  assert.deepEqual(Array.from(grid.accents), [1, 0, 0, 0, 0, 0, 1, 0]);
});

test("clicks in a cut pause are dropped", () => {
  // Notes at 0 and 8: with at most 2 dashes, beats 1.0 until 7.5 are cut out.
  const s = song([4, 4], 0, 8);
  const cut = PauseCut.of(s, 2);
  const grid = clickGrid(s, cut, 0);
  assert.deepEqual(Array.from(grid.beats), [0, cut.map(8), cut.map(9)]);
  assert.deepEqual(Array.from(grid.accents), [1, 1, 0]);
});
