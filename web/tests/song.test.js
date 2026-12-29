import assert from "node:assert/strict";
import { test } from "node:test";
import { PauseCut, songWithPausesCut, tabWithPausesCut } from "../public/js/core/pauses.js";
import { SongFormatError, endBeat, parseSong, songOnInstrument, songToJson, withNoteAdded, withNoteChanged } from "../public/js/core/song.js";
import { LabelMode, buildTab, tabText, tineLabel } from "../public/js/core/tab.js";
import { TempoMap } from "../public/js/core/tempo-map.js";
import { assertClose, catalog, example } from "./helpers.js";

// A port of the Android app's SongTest: the same files give the same tab.

const digits = (loaded) => buildTab(loaded.song, loaded.instrument, (t) => tineLabel(t, LabelMode.DIGITS, "ru", catalog.labelMiddleOctave));

test("format example tab matches SONG_FORMAT.md", () => {
  assert.equal(
    tabText(digits(parseSong(example(), catalog))),
    "(1 3 5) - 1 - 5 - 5 - | 6 - 6 - 5 - - - | 4 4 3 - 21 - 6, - | 2’ - - - - - - -\n",
  );
});

test("instrument pitches follow the tuning", () => {
  const c = catalog.build("kalimba-21", "c-major");
  const g = catalog.build("kalimba-21", "g-major");
  assert.equal(c.tines[10].pitch, 53);
  assert.equal(g.tines[10].pitch, 54);
  assert.equal(tineLabel(g.tines[10], LabelMode.DIGITS, "ru", catalog.labelMiddleOctave), "4,");
  assert.equal(tineLabel(c.tines[0], LabelMode.LETTERS, "en", catalog.labelMiddleOctave), "D’’");
  assert.equal(tineLabel(c.tines[0], LabelMode.SOLFEGE, "ru", catalog.labelMiddleOctave), "Ре’’");
});

const songOf = (instrument, tuning, notes) =>
  parseSong(
    JSON.stringify({
      format: "kalimba-flow-song", version: 1, title: "t", instrument, tuning, timeSignature: [4, 4], tempo: [{ beat: 0, bpm: 100 }],
      events: notes.map(([tine, pitch], beat) => ({ beat, duration: 1, notes: [{ tine, pitch, status: "exact" }] })),
    }),
    catalog,
  );

test("a song moves to a kalimba that has its notes, and back unchanged", () => {
  for (const { id: tuning } of catalog.tunings) {
    const tines = catalog.build("kalimba-17", tuning).tines;
    const song = songOf("kalimba-17", tuning, tines.map((tine) => [tine.index, tine.pitch]));
    const { loaded, missing } = songOnInstrument(song, "kalimba-21", catalog);
    assert.equal(missing, 0);
    assert.equal(loaded.instrument.tines.length, 21);
    assert.deepEqual(parseSong(songToJson(loaded.song), catalog).song, loaded.song);
    assert.equal(tabText(digits(loaded)), tabText(digits(song)));
    assert.deepEqual(songOnInstrument(loaded, "kalimba-17", catalog).loaded.song, song.song);
  }
});

test("a song with notes the kalimba doesn't have stays as it is", () => {
  const song = songOf("kalimba-21", "c-major", [[10, 53], [12, 60], [8, 59]]);
  assert.deepEqual(songOnInstrument(song, "kalimba-17", catalog), { loaded: song, missing: 2 });
});

test("an anacrusis starts with dashes", () => {
  const song = `{"format":"kalimba-flow-song","version":1,"title":"t","instrument":"kalimba-21",
    "tuning":"c-major","timeSignature":[4,4],"tempo":[{"beat":0,"bpm":100}],
    "events":[{"beat":3,"duration":1,"notes":[{"tine":12,"pitch":60}]}]}`;
  assert.equal(tabText(digits(parseSong(song, catalog))), "- - - - - - 1 -\n");
});

test("wrong files are refused", () => {
  const wrongPitch = example().replace('"pitch": 60', '"pitch": 61');
  assert.throws(() => parseSong(wrongPitch, catalog), SongFormatError);
  const newer = example().replace('"version": 1', '"version": 2');
  assert.throws(() => parseSong(newer, catalog), (e) => e instanceof SongFormatError && e.message.includes("version 2"));
  assert.throws(() => parseSong('{"a":', catalog), SongFormatError);
  const extraField = example().replace('"title"', '"extra": 1, "title"');
  assert.throws(() => parseSong(extraField, catalog), SongFormatError);
  const fractionalTine = example().replace('"tine": 12', '"tine": 12.5');
  assert.throws(() => parseSong(fractionalTine, catalog), SongFormatError);
});

test("long pauses are cut", () => {
  const song = `{"format":"kalimba-flow-song","version":1,"title":"t","instrument":"kalimba-21",
    "tuning":"c-major","timeSignature":[4,4],"tempo":[{"beat":0,"bpm":100},{"beat":12,"bpm":80}],
    "events":[{"beat":8,"duration":4,"notes":[{"tine":12,"pitch":60}]},
              {"beat":18,"duration":1,"notes":[{"tine":12,"pitch":60}]},
              {"beat":20,"duration":1,"notes":[{"tine":12,"pitch":60}]}]}`;
  const loaded = parseSong(song, catalog);
  const cut = PauseCut.of(loaded.song, 3);
  // The silence before the first note stays; 19 dashes after it become 3; 3 dashes are short enough.
  const cutSong = songWithPausesCut(loaded, cut).song;
  assert.deepEqual(cutSong.events.map((e) => e.beat), [8, 10, 12]);
  assertClose(cutSong.events[0].duration, 1.5, 1e-9);
  // The tempo change at beat 12 was inside the cut: it now starts where the cut was.
  assert.deepEqual(cutSong.tempo.map((t) => [t.beat, t.bpm]), [[0, 100], [9.5, 80]]);

  // The tab keeps its bar lines: two dashes before one, the last dash after it, the empty measure gone.
  const tab = tabWithPausesCut(digits(loaded), cut);
  assert.equal(tabText(tab), "1 - - | - 1 - - - | 1 -\n");
  // During playback the last dash is heard right before the note.
  assert.deepEqual(tab.flat().slice(0, 5).map((it) => it.beat), [8, 8.5, 9, 9.5, 10]);

  assert.ok(PauseCut.of(parseSong(example(), catalog).song, 3).isEmpty);
});

test("notes are edited and saved", () => {
  const loaded = parseSong(example(), catalog);
  // The chord's E replaced with a low A: the notes stay sorted by pitch, the status goes.
  const replaced = withNoteChanged(loaded.song, loaded.instrument, 0, 1, 11);
  assert.deepEqual(replaced.events[0].notes.map((n) => [n.tine, n.pitch]), [[11, 57], [12, 60], [14, 67]]);
  assert.throws(() => withNoteChanged(loaded.song, loaded.instrument, 0, 1, 12));
  // A single note taken out leaves a pause.
  const removed = withNoteChanged(replaced, loaded.instrument, 1, 0, null);
  assert.equal(removed.events.length, loaded.song.events.length - 1);
  // The saved file reads back as the same song.
  const reread = parseSong(songToJson(removed), catalog);
  assert.deepEqual(reread.song, removed);
  assert.equal(tabText(digits(reread)), "(6, 1 5) - - - 5 - 5 - | 6 - 6 - 5 - - - | 4 4 3 - 21 - 6, - | 2’ - - - - - - -\n");
});

test("notes are added in pauses", () => {
  const loaded = parseSong(example(), catalog);
  // A low A in the first dash lasts until the next note.
  const first = withNoteAdded(loaded.song, loaded.instrument, 0.5, 11);
  assert.deepEqual(first.events[1], { beat: 0.5, duration: 0.5, notes: [{ tine: 11, pitch: 57 }] });
  // After the last note it lasts until the end of the song, which stays where it was.
  const last = withNoteAdded(first, loaded.instrument, 14, 11);
  assertClose(endBeat(last), endBeat(loaded.song), 1e-9);
  const reread = parseSong(songToJson(last), catalog);
  assert.deepEqual(reread.song, last);
  assert.equal(tabText(digits(reread)), "(1 3 5) 6, 1 - 5 - 5 - | 6 - 6 - 5 - - - | 4 4 3 - 21 - 6, - | 2’ - - - 6, - - -\n");
});

test("the tempo map converts beats to seconds", () => {
  const map = new TempoMap([{ beat: 0, bpm: 60 }, { beat: 4, bpm: 120 }]);
  assertClose(map.secondsAt(4), 4, 1e-9);
  assertClose(map.secondsAt(6), 5, 1e-9);
  assertClose(map.bpmAt(5), 120, 1e-9);
});
