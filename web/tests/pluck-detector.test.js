import assert from "node:assert/strict";
import { test } from "node:test";
import { PluckDetector } from "../public/js/audio/pluck-detector.js";
import { clickTone, renderKalimba } from "../public/js/audio/tones.js";
import { catalog } from "./helpers.js";

// A port of the Android app's PluckDetectorTest: the detector on the synthesised kalimba. A finger
// on a ringing tine damps its old sound during the 20 ms before plucking it again; the
// "microphone" adds a little noise.

const kalimba = catalog.build("kalimba-21", "c-major");
const pitches = kalimba.tines.map((t) => t.pitch);
const tine = (name) => kalimba.tines.findIndex((t) => `${t.letter}${t.octave}` === name);
const BLOCK = 512;
const DAMPING = 0.02;

const tones = new Map();
const toneOf = (pitch, rate) => {
  const key = `${pitch}@${rate}`;
  if (!tones.has(key)) tones.set(key, renderKalimba(pitch, rate));
  return tones.get(key);
};

/** A pluck of [tine] at [seconds], [gain] times the synthesised tone. */
const pluck = (tine, seconds, gain = 0.3) => ({ tine, seconds, gain });

function seededNoise(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function record(plucks, seconds, { noise = 0.001, clicks = [], rate = 16000 } = {}) {
  const out = new Float32Array(Math.floor(seconds * rate));
  const random = seededNoise(1);
  for (let i = 0; i < out.length; i++) out[i] = (random() * 2 - 1) * noise;
  const sorted = [...plucks].sort((a, b) => a.seconds - b.seconds);
  sorted.forEach((p, k) => {
    const start = Math.floor(p.seconds * rate);
    // Until the finger damps it to pluck it again.
    const next = sorted.slice(k + 1).find((q) => q.tine === p.tine);
    const damp = next ? Math.floor((next.seconds - DAMPING) * rate) : Infinity;
    const tone = toneOf(pitches[p.tine], rate);
    for (let j = 0; j < tone.length; j++) {
      const i = start + j;
      if (i >= out.length) break;
      const fade = i < damp ? 1 : Math.max(0, 1 - (i - damp) / (DAMPING * rate));
      if (fade === 0) break;
      out[i] += tone[j] * p.gain * fade;
    }
  });
  const click = clickTone(rate);
  for (const c of clicks) {
    const start = Math.floor(c * rate);
    click.forEach((s, j) => {
      if (start + j < out.length) out[start + j] += s * 0.5;
    });
  }
  return out;
}

const detectors = new Map();
function detect(signal, { sensitivity = 0.5, rate = 16000 } = {}) {
  // The tables take a moment: made once per rate, as the app makes them once per instrument.
  if (!detectors.has(rate)) detectors.set(rate, PluckDetector.tables(rate, pitches));
  const detector = new PluckDetector(rate, pitches, detectors.get(rate));
  detector.sensitivity = sensitivity;
  const heard = [];
  for (let i = 0; i < signal.length; i += BLOCK) heard.push(...detector.process(signal.subarray(i, Math.min(signal.length, i + BLOCK))));
  return heard;
}

const seconds = (h, rate = 16000) => h.frame / rate;

function describe(heard, rate = 16000) {
  return heard
    .map((h) => {
      const t = kalimba.tines[h.tine];
      return `${t.letter}${t.octave}@${seconds(h, rate).toFixed(3)}${h.sure ? "" : "?"}`;
    })
    .join(", ");
}

/** Besides the plucked tine, only tines where its overtones fall are heard, and not as sure. */
function assertOnlyOvertones(plucked, heard) {
  for (const h of heard) {
    if (h.tine === plucked) continue;
    assert.ok(!h.sure && pitches[h.tine] - pitches[plucked] >= 12, describe(heard));
  }
}

const near = (actual, expected, tolerance, message) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`);

test("every tine alone is heard on time", () => {
  for (let t = 0; t < kalimba.tines.length; t++) {
    const heard = detect(record([pluck(t, 0.4)], 1.5));
    const sure = heard.filter((h) => h.sure);
    assert.deepEqual(sure.map((h) => h.tine), [t], `tine ${t}: ${describe(heard)}`);
    near(seconds(sure[0]), 0.4, 0.015, `tine ${t}: ${describe(heard)}`);
    assertOnlyOvertones(t, heard);
  }
});

test("a melody over ringing notes", () => {
  const names = ["C4", "D4", "E4", "F4", "G4", "E4", "C4", "A3", "F3", "C5", "E6", "D6"];
  const plucks = names.map((n, i) => pluck(tine(n), 0.3 + i * 0.25));
  const heard = detect(record(plucks, 4)).filter((h) => h.sure);
  assert.deepEqual(heard.map((h) => h.tine), plucks.map((p) => p.tine), describe(heard));
  heard.forEach((h, i) => near(seconds(h), plucks[i].seconds, 0.02, describe(heard)));
});

test("a strummed chord", () => {
  const chord = ["C4", "E4", "G4", "C5"].map(tine);
  const heard = detect(record(chord.map((t, i) => pluck(t, 0.4 + i * 0.015)), 1.5));
  assert.deepEqual(new Set(heard.map((h) => h.tine)), new Set(chord), describe(heard));
  assert.ok(heard.filter((h) => h.tine !== tine("C5")).every((h) => h.sure), describe(heard));
});

test("the device's rate", () => {
  const rate = 48000;
  const names = ["F3", "C4", "E4", "A4", "D5", "E6"];
  const plucks = names.map((n, i) => pluck(tine(n), 0.3 + i * 0.3));
  const heard = detect(record(plucks, 2.5, { rate }), { rate }).filter((h) => h.sure);
  assert.deepEqual(heard.map((h) => h.tine), plucks.map((p) => p.tine), describe(heard, rate));
  heard.forEach((h, i) => near(seconds(h, rate), plucks[i].seconds, 0.015, describe(heard, rate)));
});

test("a ringing tine plucked again", () => {
  const c4 = tine("C4");
  const heard = detect(record([pluck(c4, 0.3), pluck(c4, 0.6), pluck(c4, 0.9)], 2));
  assert.deepEqual(heard.map((h) => h.tine), [c4, c4, c4], describe(heard));
});

test("a chord", () => {
  const chord = ["C4", "E4", "G4"].map(tine);
  const heard = detect(record(chord.map((t) => pluck(t, 0.4)), 1.5));
  assert.deepEqual(new Set(heard.filter((h) => h.sure).map((h) => h.tine)), new Set(chord), describe(heard));
  assert.equal(heard.length, 3, describe(heard));
});

test("an octave chord hears the upper tine too", () => {
  const c4 = tine("C4");
  const c5 = tine("C5");
  const heard = detect(record([pluck(c4, 0.4), pluck(c5, 0.4)], 1.5));
  assert.deepEqual(new Set(heard.map((h) => h.tine)), new Set([c4, c5]), describe(heard));
});

test("a loud pluck does not sound its neighbors", () => {
  for (const name of ["C4", "B3", "F3", "E4", "E6"]) {
    const heard = detect(record([pluck(tine(name), 0.4, 0.9)], 1.5));
    assert.deepEqual(heard.filter((h) => h.sure).map((h) => h.tine), [tine(name)], `${name}: ${describe(heard)}`);
    assertOnlyOvertones(tine(name), heard);
  }
});

test("noise and the metronome are not plucks", () => {
  const heard = detect(record([], 3, { noise: 0.003, clicks: [0.5, 1, 1.5, 2, 2.5] }), { sensitivity: 1 });
  assert.deepEqual(heard.map((h) => h.tine), [], describe(heard));
});

test("the sensitivity decides on soft plucks", () => {
  const soft = [pluck(tine("G4"), 0.4, 0.004)];
  assert.ok(detect(record(soft, 1.5, { noise: 0.0002 }), { sensitivity: 1 }).some((h) => h.sure));
  assert.ok(detect(record(soft, 1.5, { noise: 0.0002 }), { sensitivity: 0 }).every((h) => !h.sure));
});

test("time is counted from the first sample", () => {
  const heard = detect(record([pluck(tine("A4"), 2.5)], 3.5));
  assert.ok(heard.length === 1 && Math.abs(seconds(heard[0]) - 2.5) < 0.015, describe(heard));
});
