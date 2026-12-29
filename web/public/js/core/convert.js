import { SONG_FORMAT, SONG_VERSION } from "./song.js";

// Fits MIDI notes onto a kalimba: picks the melody (and optionally chords), transposes, maps to
// tines (CONVERTER.md, section 5).

const AUTO_TRANSPOSE_LIMIT = 24;

// Costs used to rank transpositions: an exact note is free, an octave fold is a small change,
// a replaced or dropped note changes the melody.
const COST_OCTAVE = 1;
const COST_OUT_OF_SCALE = 3;

const pitchClass = (pitch) => ((pitch % 12) + 12) % 12;

/** Rounds to a whole number, halves to the even one: notes midway between grid lines don't all drift later. */
function round(x) {
  const floor = Math.floor(x);
  return x - floor === 0.5 ? floor + (floor % 2) : Math.round(x);
}

/** Beats as a song file keeps them, to 4 decimals. */
const beats = (ticks, midi) => round((ticks / midi.ticksPerBeat) * 1e4) / 1e4;

/** What fitting asks of an instrument: its tine for a pitch, its range and its scale. */
class Fitting {
  constructor(instrument) {
    const pitches = instrument.tines.map((t) => t.pitch);
    this.tineByPitch = new Map(instrument.tines.map((t) => [t.pitch, t]));
    this.min = Math.min(...pitches);
    this.max = Math.max(...pitches);
    this.pitchClasses = new Set(pitches.map(pitchClass));
  }

  inScale(pitch) {
    return this.pitchClasses.has(pitchClass(pitch));
  }

  /** [pitch] moved by octaves into the range; null when the kalimba has no such tine there. */
  folded(pitch) {
    while (pitch < this.min) pitch += 12;
    while (pitch > this.max) pitch -= 12;
    return this.tineByPitch.has(pitch) ? pitch : null;
  }

  /** Maps a (transposed) pitch to { pitch, status }, or null when the note is dropped. */
  map(pitch, outOfScale) {
    if (this.tineByPitch.has(pitch)) return { pitch, status: "exact" };
    if (this.inScale(pitch)) {
      const folded = this.folded(pitch);
      if (folded !== null) return { pitch: folded, status: "octave" };
    }
    if (outOfScale === "drop") return null;
    for (const neighbour of [pitch - 1, pitch + 1]) {
      if (!this.inScale(neighbour)) continue;
      const folded = this.folded(neighbour);
      if (folded !== null) return { pitch: folded, status: "replaced" };
    }
    return null;
  }

  cost(pitches, transpose) {
    let cost = 0;
    for (const source of pitches) {
      const pitch = source + transpose;
      if (!this.tineByPitch.has(pitch)) cost += this.inScale(pitch) ? COST_OCTAVE : COST_OUT_OF_SCALE;
    }
    return cost;
  }

  /** The transposition with the fewest changed notes; ties go to the smallest shift, then to the shift up. */
  bestTranspose(pitches) {
    let best = 0;
    let bestCost = this.cost(pitches, 0);
    for (let shift = 1; shift <= AUTO_TRANSPOSE_LIMIT; shift++) {
      for (const transpose of [shift, -shift]) {
        const cost = this.cost(pitches, transpose);
        if (cost < bestCost) [best, bestCost] = [transpose, cost];
      }
    }
    return best;
  }
}

function gridTicks(midi, quantize) {
  const parts = { "1/8": 2, "1/16": 4 }[quantize];
  return parts ? Math.max(1, Math.floor(midi.ticksPerBeat / parts)) : 1;
}

/**
 * Groups the selected notes by quantized start: [{ tick, duration, pitches }], pitches high to low.
 * Without chords only the highest pitch of each onset is kept (the melody).
 */
function onsets(midi, options) {
  const selected = new Set(options.parts ?? midi.parts.filter((p) => !p.isDrum).map((p) => p.id));
  const grid = gridTicks(midi, options.quantize);
  const groups = new Map(); // tick -> pitch -> duration
  for (const note of midi.notes) {
    if (!selected.has(note.part)) continue;
    const tick = round(note.start / grid) * grid;
    const duration = Math.max(grid, round((note.end - note.start) / grid) * grid);
    if (!groups.has(tick)) groups.set(tick, new Map());
    const durations = groups.get(tick);
    durations.set(note.pitch, Math.max(durations.get(note.pitch) ?? 0, duration));
  }
  return [...groups]
    .sort(([a], [b]) => a - b)
    .map(([tick, durations]) => {
      const pitches = [...durations.keys()].sort((a, b) => b - a);
      return { tick, duration: durations.get(pitches[0]), pitches: options.chords ? pitches : pitches.slice(0, 1) };
    });
}

/**
 * The song for a MIDI file: { song, report }. [instrument] comes from Catalog.build. [options]:
 * - parts: ids of the parts to take, or null for all but the drums;
 * - chords: keep chords, of at most maxChord notes, or the melody only;
 * - transpose: semitones, or null to pick automatically;
 * - outOfScale: "nearest" or "drop";
 * - quantize: "1/8", "1/16" or "off".
 * [file] is the MIDI file's name, kept in the song's source.
 */
export function convert(midi, instrument, options, { title = "", file = "" } = {}) {
  const fitting = new Fitting(instrument);
  const groups = onsets(midi, options);
  const transpose = options.transpose ?? fitting.bestTranspose(groups.flatMap((g) => g.pitches));
  const report = { exact: 0, octave: 0, replaced: 0, dropped: 0, transpose, autoTranspose: options.transpose === null };

  const events = [];
  for (const { tick, duration, pitches } of groups) {
    const notes = new Map(); // by tine; several source notes may land on one tine
    for (const source of pitches) {
      const mapped = fitting.map(source + transpose, options.outOfScale);
      if (!mapped) {
        report.dropped++;
        continue;
      }
      const tine = fitting.tineByPitch.get(mapped.pitch).index;
      if (notes.has(tine) || notes.size >= options.maxChord) continue; // chord simplification, not a fitting problem: not counted in the report
      notes.set(tine, { tine, ...mapped });
      report[mapped.status]++;
    }
    if (notes.size) {
      events.push({
        beat: beats(tick, midi),
        duration: beats(duration, midi),
        notes: [...notes.values()].sort((a, b) => a.pitch - b.pitch),
      });
    }
  }

  const song = {
    format: SONG_FORMAT,
    version: SONG_VERSION,
    title,
    artist: "",
    instrument: instrument.id,
    tuning: instrument.tuningId,
    timeSignature: midi.timeSignature,
    tempo: midi.tempo.map(({ beat, bpm }) => ({ beat: round(beat * 1e4) / 1e4, bpm: round(bpm * 1e3) / 1e3 })),
    events,
    source: { type: "midi", file, transpose },
  };
  return { song, report };
}

/** The report for a ready or edited song: its notes by status. */
export function songReport(song) {
  const report = { exact: 0, octave: 0, replaced: 0, dropped: 0, transpose: song.source?.transpose ?? 0, autoTranspose: false };
  for (const event of song.events) {
    for (const note of event.notes) report[note.status ?? "exact"]++; // status is optional in the file
  }
  return report;
}
