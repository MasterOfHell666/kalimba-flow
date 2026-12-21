import assert from "node:assert/strict";
import { test } from "node:test";
import { clickGrid } from "../public/js/core/click-grid.js";
import { PauseCut } from "../public/js/core/pauses.js";
import { endBeat } from "../public/js/core/song.js";
import { EngineCore } from "../public/js/audio/engine-core.js";
import { assertClose } from "./helpers.js";

// The engine at 1000 frames a second, a song at 60 BPM: a beat is 1000 frames. Every tone is a
// single sample, its height telling the pitches apart, so the output shows where each one started.
const RATE = 1000;
const BLOCK = 128;
const height = (pitch) => (pitch - 50) / 100;

function engine(beats, { pitch = 60, timeSignature = [4, 4] } = {}) {
  const song = {
    timeSignature,
    tempo: [{ beat: 0, bpm: 60 }],
    events: beats.map((beat) => ({ beat, duration: 1, notes: [{ tine: 0, pitch }] })),
  };
  const core = new EngineCore(RATE);
  for (const p of [55, 60, 64, 67]) core.tones.set(p, Float32Array.of(height(p)));
  core.click = Float32Array.of(0.5);
  core.accent = Float32Array.of(0.75);
  core.load({ events: song.events, tempo: song.tempo, endBeat: endBeat(song) });
  return { core, song };
}

/** Renders [frames] frames block by block; returns the frames where something sounded, with what. */
function run(core, frames) {
  const heard = [];
  const out = new Float32Array(BLOCK);
  const start = core.framesWritten;
  while (core.framesWritten < start + frames) {
    const frame = core.framesWritten;
    core.render(out);
    out.forEach((s, i) => {
      if (s !== 0) heard.push([frame + i, Math.round((s / 0.8) * 100) / 100]);
    });
  }
  return heard;
}

test("notes start at their exact frames", () => {
  const { core } = engine([0, 1, 1.5, 2.25]);
  core.play();
  assert.deepEqual(run(core, 4000).map(([f]) => f), [0, 1000, 1500, 2250]);
  assert.ok(!core.playing, "stops at the end of the song");
  assert.ok(core.isAtEnd());
});

test("the tempo factor stretches the time", () => {
  const { core } = engine([0, 1, 2]);
  core.setTempoFactor(0.5);
  core.play();
  assert.deepEqual(run(core, 6000).map(([f]) => f), [0, 2000, 4000]);
});

test("a loop repeats after its gap, without the notes before it", () => {
  const { core } = engine([0, 1, 2, 3]);
  core.setLoop(1, 2, 0.5);
  core.seek(1 - 0.5);
  core.play();
  // The loop spans beats 1..3, reached at frame 2500; the repeat starts with the first block after
  // it (2560), half a beat before the loop. The note at beat 3 is not played.
  const frames = run(core, 6000).map(([f]) => f);
  assert.deepEqual(frames.slice(0, 4), [500, 1500, 3060, 4060]);
  assert.equal(core.loopFirst, 1);
});

test("waiting mode stops at the awaited note until it is released", () => {
  const { core } = engine([0, 1, 2]);
  core.setWaiting(true);
  core.play();
  assert.equal(core.awaitedEvent(), 0);
  assert.deepEqual(run(core, 1000), []);
  assertClose(core.beat, 0, 1e-9);
  core.release(0);
  assert.equal(core.awaitedEvent(), 1);
  const resumed = core.framesWritten;
  const heard = run(core, 3000).map(([f]) => f);
  // The first note right away, then the song goes up to the next one and stays there.
  assert.deepEqual(heard, [resumed]);
  assertClose(core.beat, 1, 1e-9);
  assert.ok(core.playing);
  // The screen sees the song standing at the note.
  assertClose(core.marks.beatAt(core.framesWritten + 500), 1, 1e-9);
});

test("the metronome clicks on the song's beats, the measure accented", () => {
  const { core, song } = engine([0, 4], { pitch: 55, timeSignature: [3, 4] });
  core.setMetronome(true, 80, true);
  const grid = clickGrid(song, PauseCut.of(song, 64), 0);
  core.setClickGrid(grid.beats, grid.accents);
  core.setSongMuted(true);
  core.play();
  const heard = run(core, 5200);
  assert.deepEqual(heard, [
    [0, 0.75],
    [1000, 0.5],
    [2000, 0.5],
    [3000, 0.75],
    [4000, 0.5],
    [5000, 0.5], // the end of the song
  ]);
});

test("marks map frames to beats through tempo changes and seeks", () => {
  const { core } = engine([0, 8]);
  const posted = [];
  core.onMark = (...mark) => posted.push(mark);
  core.play();
  run(core, 1280);
  assertClose(core.marks.beatAt(1000), 1, 1e-9);
  // Going on in a straight line makes no new marks.
  assert.equal(posted.length, 1);
  core.setTempoFactor(2);
  run(core, 256);
  assertClose(core.marks.beatAt(1280 + 100), 1.28 + 0.2, 1e-9);
  core.seek(5);
  const at = core.framesWritten;
  run(core, 128);
  assertClose(core.marks.beatAt(at + 50), 5.1, 1e-9);
  assert.equal(core.seekFrame, at);
  assert.equal(posted.length, 3);
});

test("a tine plucked again cuts its ringing sound", () => {
  const { core } = engine([0, 0.5]);
  core.tones.set(60, new Float32Array(2000).fill(0.5));
  core.play();
  const heard = run(core, 1000);
  // From frame 500, not earlier, the old sound fades out over 5 frames; then the new one sounds alone.
  assert.equal(heard.find(([f]) => f === 499)[1], 0.5);
  assert.equal(heard.find(([f]) => f === 510)[1], 0.5);
  assert.ok(heard.find(([f]) => f === 501)[1] > 0.5);
});
