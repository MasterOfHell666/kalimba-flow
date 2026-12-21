// Times of plucks, wrong notes and grades are performance.now() milliseconds; 0 stands for none.

/** A tine the microphone heard plucked, placed in the song; [time] is when, in performance.now(). */
export function pluck(tine, beat, sure, time) {
  return { tine, beat, sure, time };
}

/** How a note was played (REQUIREMENTS.md, section 14). */
export const Grade = Object.freeze({ EXACT: "exact", EARLY: "early", LATE: "late", MISSED: "missed" });
export const GRADES = [Grade.EXACT, Grade.EARLY, Grade.LATE, Grade.MISSED];

/** The counts of a run through the song, or through a loop several times. */
export class Score {
  constructor() {
    this.grades = { exact: 0, early: 0, late: 0, missed: 0 };
    this.wrongNotes = 0;
    /** Notes (a chord as one) played in waiting mode, where nothing is graded. */
    this.awaitedPlayed = 0;
    /** Sum of how much the played notes were off, in real seconds: later is positive. */
    this.offsetSum = 0;
  }

  get(grade) {
    return this.grades[grade];
  }

  get judged() {
    return GRADES.reduce((sum, g) => sum + this.grades[g], 0);
  }

  get played() {
    return this.judged - this.grades.missed;
  }

  /** How much the played notes were off on average, in real seconds; later is positive. */
  get meanOffset() {
    return this.played === 0 ? 0 : this.offsetSum / this.played;
  }
}

/** A pluck matches a note this many real seconds before or after it; a note not played by then is missed. */
const WINDOW = 0.3;
/** A note played this close to its time, in real seconds, is exact. */
const EXACT = 0.08;
const MAX_WRONG = 16;

/**
 * Follows the player through a song by the microphone (REQUIREMENTS.md, sections 12 and 14): a
 * plucked tine is matched to the nearest note of that tine around its place in the song, a tine the
 * song doesn't have there is a wrong note. A chord counts as played once most of its notes are
 * heard: more than half, so both of two. A note played is graded exact, early or late by how far
 * from its time it was played; one not played by the end of the tolerance is missed. In waiting
 * mode the song stops at each note until it is played: see [hearAwaited].
 *
 * [latency] (real seconds) is taken off every pluck: what the microphone, the screen and the player
 * together add to it.
 */
export class Performance {
  constructor(loaded, latency = 0) {
    this.latency = latency;
    this.events = loaded.song.events;
    this.tempoMap = loaded.tempoMap;
    this.seconds = Float64Array.from(this.events, (e) => this.tempoMap.secondsAt(e.beat));
    /** When each note of each event was heard; 0 while it isn't. */
    this.heard = this.events.map((e) => new Float64Array(e.notes.length));
    /** How far from its time each note was heard, in real seconds; later is positive. */
    this.offsets = this.events.map((e) => new Float64Array(e.notes.length));
    /** When each event was played (for a chord, when most of it was heard); 0 while it isn't. */
    this.played = new Float64Array(this.events.length);
    this.grades = new Array(this.events.length).fill(null);
    /** When each event was graded. */
    this.graded = new Float64Array(this.events.length);
    /** The first event not graded yet, nor skipped by a jump. */
    this.nextToGrade = 0;
    /** The latest wrong notes { tine, time }, the last one last. */
    this.wrongNotes = [];
    this.score = new Score();
    /** Grows with every change, for the screen to redraw. */
    this.revision = 0;
  }

  isPlayed(event) {
    return this.played[event] !== 0;
  }

  /** When the event was played, or 0. */
  playedAt(event) {
    return this.played[event];
  }

  /** When note [note] of the event was heard, or 0. */
  heardAt(event, note) {
    return this.heard[event][note];
  }

  grade(event) {
    return this.grades[event];
  }

  /** When the event was graded. */
  gradedAt(event) {
    return this.graded[event];
  }

  /**
   * Matches a plucked tine to a note. A pluck that isn't sure (soft, or maybe another tine's
   * overtone) counts only where the song has this tine; elsewhere it is ignored.
   *
   * [tempoFactor] is the playback tempo: the tolerances are in real seconds, whatever the tempo.
   */
  hear(pluck, tempoFactor) {
    const at = this.tempoMap.secondsAt(pluck.beat) - this.latency * tempoFactor;
    const window = WINDOW * tempoFactor;
    let best = -1;
    let bestNote = -1;
    for (let i = this.firstAtOrAfter(at - window); i < this.events.length && this.seconds[i] <= at + window; i++) {
      const note = this.events[i].notes.findIndex((n) => n.tine === pluck.tine);
      if (
        note >= 0 &&
        this.heard[i][note] === 0 &&
        this.grades[i] !== Grade.MISSED &&
        (best < 0 || Math.abs(this.seconds[i] - at) < Math.abs(this.seconds[best] - at))
      ) {
        best = i;
        bestNote = note;
      }
    }
    if (best < 0) {
      if (pluck.sure) this.addWrong(pluck);
      return;
    }
    const heard = this.heard[best];
    heard[bestNote] = pluck.time;
    this.offsets[best][bestNote] = (at - this.seconds[best]) / tempoFactor;
    const count = heard.reduce((n, t) => n + (t !== 0 ? 1 : 0), 0);
    if (this.played[best] === 0 && count * 2 > heard.length) {
      this.played[best] = pluck.time;
      // A chord is as early or late as the middle of its notes heard.
      const offsets = Array.from(this.offsets[best]).filter((_, j) => heard[j] !== 0).sort((a, b) => a - b);
      const offset = offsets[Math.floor((offsets.length - 1) / 2)];
      const grade = Math.abs(offset) <= EXACT ? Grade.EXACT : offset < 0 ? Grade.EARLY : Grade.LATE;
      this.setGrade(best, grade, pluck.time);
      this.score.offsetSum += offset;
    }
    this.revision++;
  }

  addWrong(pluck) {
    this.wrongNotes.push({ tine: pluck.tine, time: pluck.time });
    if (this.wrongNotes.length > MAX_WRONG) this.wrongNotes.shift();
    this.score.wrongNotes++;
    this.revision++;
  }

  /**
   * Waiting mode: matches a pluck to the event the song waits for, [event] (-1: none). The
   * event's tines count from a moment before its time, as it is about to stop there; other
   * tines are wrong notes. Returns true when the event has just been played: the song may go on.
   */
  hearAwaited(pluck, event, tempoFactor) {
    if (event < 0) return false;
    const at = this.tempoMap.secondsAt(pluck.beat) - this.latency * tempoFactor;
    const note = this.events[event].notes.findIndex((n) => n.tine === pluck.tine);
    if (note < 0) {
      if (pluck.sure) this.addWrong(pluck);
      return false;
    }
    const heard = this.heard[event];
    if (at < this.seconds[event] - WINDOW * tempoFactor || heard[note] !== 0) return false;
    heard[note] = pluck.time;
    this.revision++;
    const count = heard.reduce((n, t) => n + (t !== 0 ? 1 : 0), 0);
    if (this.played[event] !== 0 || count * 2 <= heard.length) return false;
    this.played[event] = pluck.time;
    this.score.awaitedPlayed++;
    return true;
  }

  /** Grades as missed the notes whose time to be played has passed at [beat]; [time] is now. */
  advance(beat, tempoFactor, time) {
    const late = this.tempoMap.secondsAt(beat) - WINDOW * tempoFactor;
    let changed = false;
    while (this.nextToGrade < this.events.length && this.seconds[this.nextToGrade] < late) {
      if (this.grades[this.nextToGrade] === null) {
        this.setGrade(this.nextToGrade, Grade.MISSED, time);
        changed = true;
      }
      this.nextToGrade++;
    }
    if (changed) this.revision++;
  }

  /**
   * Playing goes on from [beat] after a jump: what was played from there on is forgotten (a
   * loop's repeat, a jump back), the notes jumped over are not missed. The score stays.
   */
  jumpTo(beat) {
    const from = this.firstAtOrAfter(this.tempoMap.secondsAt(beat));
    for (let i = from; i < this.events.length; i++) {
      this.played[i] = 0;
      this.heard[i].fill(0);
      this.grades[i] = null;
    }
    this.nextToGrade = from;
    this.revision++;
  }

  /** Starts a new score. */
  resetScore() {
    this.score = new Score();
    this.revision++;
  }

  setGrade(event, grade, time) {
    this.grades[event] = grade;
    this.graded[event] = time;
    this.score.grades[grade]++;
  }

  firstAtOrAfter(x) {
    let lo = 0;
    let hi = this.seconds.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.seconds[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
}
