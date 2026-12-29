import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { convert, songReport } from "../public/js/core/convert.js";
import { readMidi } from "../public/js/core/midi-reader.js";
import { parseSong } from "../public/js/core/song.js";
import { buildTab, tabText, tineLabel } from "../public/js/core/tab.js";
import { catalog, example } from "./helpers.js";
import { makeMidi, melody, TPB } from "./midi-factory.js";

const EIGHTH = TPB / 2;
const QUARTER = TPB;
const MEASURE = TPB * 4;
const DEFAULTS = { parts: null, chords: false, maxChord: 3, transpose: null, outOfScale: "nearest", quantize: "1/16" };
const kalimba = catalog.build("kalimba-21", "c-major");

/** Converts and checks that the result is a valid song file. */
function run(bytes, options = {}, info) {
  const result = convert(readMidi(bytes), kalimba, { ...DEFAULTS, ...options }, info);
  parseSong(JSON.stringify(result.song), catalog);
  return result;
}

const text = (song) => tabText(buildTab(song, kalimba, (tine) => tineLabel(tine, "digits", "ru", catalog.labelMiddleOctave)));
const tabOf = (tracks, options) => text(run(makeMidi(tracks), options).song);
const pitches = ({ song }) => song.events.map((e) => e.notes.map((n) => n.pitch));

test("a melody in range is exact", () => {
  const result = run(makeMidi([melody(60, 62, 64)]));
  assert.deepEqual(pitches(result), [[60], [62], [64]]);
  assert.deepEqual(result.report, { exact: 3, octave: 0, replaced: 0, dropped: 0, transpose: 0, autoTranspose: true });
});

test("automatic transposition removes sharps", () => {
  const { report } = run(makeMidi([melody(67, 69, 71, 72, 74, 76, 78, 79)])); // the G major scale
  assert.equal(report.transpose, 5); // -7 fits too; the smaller shift wins
  assert.equal(report.exact, 8);
});

test("a note out of range is folded by octaves", () => {
  const [note] = run(makeMidi([melody(100)]), { transpose: 0 }).song.events[0].notes;
  assert.equal(note.status, "octave");
  assert.equal(note.pitch % 12, 100 % 12);
});

test("a note out of the scale is replaced or dropped", () => {
  const midi = makeMidi([melody(61)]); // C#4
  assert.deepEqual(run(midi, { transpose: 0 }).song.events[0].notes, [{ tine: 12, pitch: 60, status: "replaced" }]);
  const dropped = run(midi, { transpose: 0, outOfScale: "drop" });
  assert.deepEqual(dropped.song.events, []);
  assert.equal(dropped.report.dropped, 1);
});

test("chords are optional", () => {
  const midi = makeMidi([[[0, QUARTER, 60], [0, QUARTER, 64], [0, QUARTER, 67]]]);
  assert.deepEqual(pitches(run(midi)), [[67]]);
  assert.deepEqual(pitches(run(midi, { chords: true })), [[60, 64, 67]]);
  assert.deepEqual(pitches(run(midi, { chords: true, maxChord: 2 })), [[64, 67]]);
});

test("drums are skipped unless chosen", () => {
  const midi = makeMidi([melody(60), melody(62)], { channels: [0, 9] });
  assert.deepEqual(pitches(run(midi)), [[60]]);
  assert.deepEqual(pitches(run(midi, { parts: [1] })), [[62]]);
  assert.deepEqual(pitches(run(midi, { parts: [] })), []);
});

test("the tab's rhythm, barlines and octaves", () => {
  assert.equal(tabOf([melody(60, 62, 64)]), "1 2 3\n");
  assert.equal(tabOf([[[0, QUARTER, 60], [QUARTER, EIGHTH, 62]]]), "1 - 2\n");
  assert.equal(tabOf([[[0, TPB / 4, 60], [TPB / 4, TPB / 4, 62], [EIGHTH, EIGHTH, 64]]]), "12 3\n");
  assert.equal(tabOf([[[EIGHTH * 2, EIGHTH, 60]]]), "- - 1\n");
  const tracks = [[[0, MEASURE, 60], [MEASURE, EIGHTH, 62], [MEASURE, EIGHTH, 65], [MEASURE, EIGHTH, 69]]];
  assert.equal(tabOf(tracks, { chords: true }), "1 - - - - - - - | (2 4 6)\n");
  assert.equal(tabOf([melody(57, 72, 84)], { transpose: 0 }), "6, 1’ 1’’\n");
});

test("the song file", () => {
  const { song } = run(makeMidi([melody(60, 64)], { bpm: 100 }), {}, { title: "Test", file: "test.mid" });
  assert.equal(song.title, "Test");
  assert.deepEqual(song.tempo, [{ beat: 0, bpm: 100 }]);
  assert.deepEqual(song.timeSignature, [4, 4]);
  assert.deepEqual(song.events, [
    { beat: 0, duration: 0.5, notes: [{ tine: 12, pitch: 60, status: "exact" }] },
    { beat: 0.5, duration: 0.5, notes: [{ tine: 13, pitch: 64, status: "exact" }] },
  ]);
  assert.deepEqual(song.source, { type: "midi", file: "test.mid", transpose: 0 });
});

test("the example of SONG_FORMAT.md converts to its own events and tab", () => {
  const { song } = parseSong(example(), catalog);
  const notes = song.events.flatMap((e) => e.notes.map((n) => [Math.round(e.beat * TPB), Math.round(e.duration * TPB), n.pitch]));
  const converted = run(makeMidi([notes], { bpm: 90 }), { chords: true, transpose: 0 }).song;
  assert.equal(
    text(converted),
    "(1 3 5) - 1 - 5 - 5 - | 6 - 6 - 5 - - - | 4 4 3 - 21 - 6, - | 2’ - - - - - - -\n",
  );
  for (const event of converted.events) for (const note of event.notes) delete note.status;
  assert.deepEqual(converted.events, song.events);
  assert.deepEqual(songReport(song), { exact: 16, octave: 0, replaced: 0, dropped: 0, transpose: 0, autoTranspose: false });
});

test("a real file: Ode to Joy, melody, chords and drums", () => {
  const midi = readFileSync(new URL("./ode_to_joy.mid", import.meta.url));
  const melodyOnly = run(midi);
  assert.equal(melodyOnly.report.exact, 47);
  assert.equal(
    text(melodyOnly.song).split("\n")[0],
    "7 - 7 - 1’ - 2’ - | 2’ - 1’ - 7 - 6 - | 5 - 5 - 6 - 7 - | 7 - - 6 6 - - -",
  );
  const withChords = run(midi, { chords: true });
  assert.equal(withChords.report.transpose, 5);
  assert.equal(withChords.report.exact, 71);
});
