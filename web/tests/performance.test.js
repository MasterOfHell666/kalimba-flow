import assert from "node:assert/strict";
import { test } from "node:test";
import { Grade, Performance, pluck as makePluck } from "../public/js/core/performance.js";
import { LoadedSong, SONG_FORMAT, SONG_VERSION } from "../public/js/core/song.js";
import { assertClose, catalog } from "./helpers.js";

const kalimba = catalog.build("kalimba-21", "c-major");
const tine = (name) => kalimba.tines.findIndex((t) => `${t.letter}${t.octave}` === name);

/** A song at 60 BPM, a beat a second: one event per entry, a chord when it has several names. */
function song(...events) {
  return new LoadedSong(
    {
      format: SONG_FORMAT,
      version: SONG_VERSION,
      title: "test",
      instrument: "kalimba-21",
      tuning: "c-major",
      timeSignature: [4, 4],
      tempo: [{ beat: 0, bpm: 60 }],
      events: events.map((names, i) => ({
        beat: i,
        duration: 1,
        notes: names.map((n) => ({ tine: tine(n), pitch: kalimba.tines[tine(n)].pitch })).sort((a, b) => a.pitch - b.pitch),
      })),
    },
    kalimba,
  );
}

const pluck = (name, beat, sure = true) => makePluck(tine(name), beat, sure, beat * 1000 + 1);
const grades = (p, n) => Array.from({ length: n }, (_, i) => p.grade(i));

test("a pluck matches the nearest note of its tine", () => {
  const p = new Performance(song(["C4"], ["D4"], ["C4"]));
  p.hear(pluck("C4", 1.8), 1);
  assert.ok(!p.isPlayed(0));
  assert.ok(p.isPlayed(2));
  p.hear(pluck("D4", 0.9), 1);
  assert.ok(p.isPlayed(1));
  assert.equal(p.wrongNotes.length, 0);
});

test("a tine the song does not have there is wrong", () => {
  const p = new Performance(song(["C4"], ["D4"]));
  p.hear(pluck("E4", 0), 1);
  p.hear(pluck("D4", 0), 1); // D4 is a second away
  assert.deepEqual(p.wrongNotes.map((w) => w.tine), [tine("E4"), tine("D4")]);
  assert.ok(!p.isPlayed(0) && !p.isPlayed(1));
});

test("the tolerance is in real seconds", () => {
  const p = new Performance(song(["C4"], ["D4"]));
  // At half speed 0.3 real seconds are 0.15 song seconds.
  p.hear(pluck("C4", 0.25), 0.5);
  assert.ok(!p.isPlayed(0));
  p.hear(pluck("C4", 0.1), 0.5);
  assert.ok(p.isPlayed(0));
});

test("an unsure pluck counts only where expected", () => {
  const p = new Performance(song(["C4"], ["C5"]));
  p.hear(pluck("C5", 0, false), 1);
  assert.equal(p.wrongNotes.length, 0);
  p.hear(pluck("C5", 1, false), 1);
  assert.ok(p.isPlayed(1));
});

test("a chord is played with most of its notes", () => {
  const p = new Performance(song(["C4", "E4", "G4"], ["D4", "F4"]));
  p.hear(pluck("E4", 0.05), 1);
  assert.ok(!p.isPlayed(0));
  p.hear(pluck("C4", 0), 1);
  assert.ok(p.isPlayed(0));
  assert.equal(p.heardAt(0, 2), 0);
  // Two notes: both.
  p.hear(pluck("F4", 1), 1);
  assert.ok(!p.isPlayed(1));
  p.hear(pluck("D4", 1.02), 1);
  assert.ok(p.isPlayed(1));
});

test("an octave in a chord counts though it may be an overtone", () => {
  const p = new Performance(song(["C4", "C5"]));
  p.hear(pluck("C4", 0), 1);
  p.hear(pluck("C5", 0, false), 1);
  assert.ok(p.isPlayed(0));
});

test("a jump back forgets what follows but not the score", () => {
  const p = new Performance(song(["C4"], ["D4"], ["E4"]));
  p.hear(pluck("C4", 0), 1);
  p.hear(pluck("D4", 1), 1);
  p.hear(pluck("E4", 2), 1);
  p.jumpTo(1);
  assert.ok(p.isPlayed(0));
  assert.ok(!p.isPlayed(1) && !p.isPlayed(2));
  assert.equal(p.score.played, 3);
  p.hear(pluck("D4", 1), 1);
  assert.equal(p.score.played, 4);
});

test("grades by time in real seconds", () => {
  const p = new Performance(song(["C4"], ["D4"], ["E4"], ["F4"]));
  p.hear(pluck("C4", 0.05), 1);
  p.hear(pluck("D4", 0.85), 1);
  p.hear(pluck("E4", 2.2), 1);
  // At half speed 0.1 song seconds are 0.2 real ones: late.
  p.hear(pluck("F4", 3.1), 0.5);
  assert.deepEqual(grades(p, 4), [Grade.EXACT, Grade.EARLY, Grade.LATE, Grade.LATE]);
  assertClose(p.score.meanOffset, (0.05 - 0.15 + 0.2 + 0.2) / 4, 1e-9);
});

test("a note not played in time is missed", () => {
  const p = new Performance(song(["C4"], ["D4"], ["E4"]));
  p.hear(pluck("C4", 0), 1);
  p.advance(1.2, 1, 0);
  assert.equal(p.grade(1), null);
  p.advance(1.31, 1, 0);
  assert.equal(p.grade(1), Grade.MISSED);
  // Too late to play it now: a wrong note.
  p.hear(pluck("D4", 1.31), 1);
  assert.equal(p.score.wrongNotes, 1);
  assert.equal(p.score.get(Grade.MISSED), 1);
});

test("notes jumped over are not missed", () => {
  const p = new Performance(song(["C4"], ["D4"], ["E4"], ["F4"]));
  p.jumpTo(2);
  p.advance(3.5, 1, 0);
  assert.deepEqual(grades(p, 4), [null, null, Grade.MISSED, Grade.MISSED]);
  assert.equal(p.score.judged, 2);
});

test("the latency is taken off every pluck", () => {
  const p = new Performance(song(["C4"], ["D4"]), 0.1);
  p.hear(pluck("C4", 0.15), 1);
  assert.equal(p.grade(0), Grade.EXACT);
  assertClose(p.score.meanOffset, 0.05, 1e-9);
});

test("waiting mode takes only the awaited note", () => {
  const p = new Performance(song(["C4"], ["D4", "F4", "A4"]));
  // Too early for it, still falling: neither played nor wrong.
  assert.ok(!p.hearAwaited(pluck("C4", -0.5), 0, 1));
  assert.equal(p.score.wrongNotes, 0);
  assert.ok(!p.hearAwaited(pluck("E4", 0), 0, 1));
  assert.equal(p.score.wrongNotes, 1);
  assert.ok(p.hearAwaited(pluck("C4", 0), 0, 1));
  assert.ok(p.isPlayed(0));
  // The song stands at the chord: most of it lets it go on.
  assert.ok(!p.hearAwaited(pluck("D4", 1), 1, 1));
  assert.ok(!p.hearAwaited(pluck("D4", 1), 1, 1));
  assert.ok(p.hearAwaited(pluck("A4", 1), 1, 1));
  assert.equal(p.score.awaitedPlayed, 2);
  assert.equal(p.score.judged, 0);
});
