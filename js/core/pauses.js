import { isNote } from "./tab.js";
import { LoadedSong, eventEnd } from "./song.js";

const EIGHTH = 0.5;
const EPS = 1e-6;

/**
 * Long pauses cut short. A pause is the dashes of the tab between two notes (eighths); one longer
 * than maxDashes keeps its first maxDashes - 1 dashes and its last one, the rest is cut out of
 * the song's time. The silence before the first note is left alone (it is skipped, or not, by its
 * own setting).
 *
 * The cut spans are in the original beats: from maxDashes eighths after a note to the last eighth
 * before the next one.
 */
export class PauseCut {
  constructor(from, to) {
    this.from = from;
    this.to = to;
  }

  get isEmpty() {
    return this.from.length === 0;
  }

  /** Where an original beat lands once the pauses are cut; a beat inside a cut lands at its start. */
  map(beat) {
    let removed = 0;
    for (let i = 0; i < this.from.length; i++) {
      if (beat <= this.from[i]) break;
      removed += Math.min(beat, this.to[i]) - this.from[i];
    }
    return beat - removed;
  }

  /** Whether an item of the tab starting at [beat] lies in a cut-out part. */
  skips(beat) {
    return this.from.some((from, i) => beat >= from - EPS && beat < this.to[i] - EPS);
  }

  static of(song, maxDashes) {
    const from = [];
    const to = [];
    const events = song.events;
    for (let i = 1; i < events.length; i++) {
      const start = events[i - 1].beat + maxDashes * EIGHTH;
      const end = events[i].beat - EIGHTH;
      if (end > start + EPS) {
        from.push(start);
        to.push(end);
      }
    }
    return new PauseCut(from, to);
  }
}

/** The song with the pauses cut; tempo changes move with the music. Returns this song when there is nothing to cut. */
export function songWithPausesCut(loaded, cut) {
  if (cut.isEmpty) return loaded;
  const song = loaded.song;
  const events = song.events.map((e) => {
    const beat = cut.map(e.beat);
    return { ...e, beat, duration: cut.map(eventEnd(e)) - beat };
  });
  // A tempo change inside a cut lands on the cut's start; the latest one there is the one in effect.
  const tempo = [];
  for (const t of song.tempo) {
    const moved = { ...t, beat: cut.map(t.beat) };
    if (tempo.length > 0 && tempo[tempo.length - 1].beat >= moved.beat - EPS) tempo[tempo.length - 1] = moved;
    else tempo.push(moved);
  }
  return new LoadedSong({ ...song, events, tempo }, loaded.instrument);
}

/**
 * The tab of the original song without the cut-out dashes, its items on the cut song's beats.
 * Bar lines stay between the same notes; a measure left with nothing is dropped.
 */
export function tabWithPausesCut(measures, cut) {
  if (cut.isEmpty) return measures;
  return measures
    .map((measure) => measure.filter((it) => isNote(it) || !cut.skips(it.beat)).map((it) => ({ ...it, beat: cut.map(it.beat) })))
    .filter((measure) => measure.length > 0);
}
