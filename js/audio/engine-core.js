import { TempoMap } from "../core/tempo-map.js";

const MAX_VOICES = 32;
const CLICK_KEY = -1;
const MASTER = 0.8;
const MARKS = 512;
const EPS = 1e-6;

/**
 * Where the song was at frames of the audio: each mark is the beat at a frame, how many beats a
 * frame goes on from there, and where it stops (the song waiting for a note, or its end). A frame is
 * mapped by the last mark at or before it. Kept in the engine and, from its messages, on the screen.
 */
export class MarkLog {
  constructor(size = MARKS) {
    this.size = size;
    this.frame = new Float64Array(size);
    this.beat = new Float64Array(size);
    this.rate = new Float64Array(size);
    this.end = new Float64Array(size);
    this.count = 0;
  }

  add(frame, beat, rate, end) {
    const i = this.count % this.size;
    this.frame[i] = frame;
    this.beat[i] = beat;
    this.rate[i] = rate;
    this.end[i] = end;
    this.count++;
  }

  /** The beat at [frame], or null before the first mark. */
  beatAt(frame) {
    if (this.count === 0) return null;
    let k = this.count - 1;
    const oldest = Math.max(0, this.count - this.size);
    while (k > oldest && this.frame[k % this.size] > frame) k--;
    const i = k % this.size;
    return Math.min(this.beat[i] + Math.max(0, frame - this.frame[i]) * this.rate[i], this.end[i]);
  }
}

/**
 * Plays a song into blocks of samples: a port of the Android app's AudioEngine, without its
 * AudioTrack. The song clock is the audio itself: notes start at exact frames inside a block, and
 * the marks map a frame back to the beat being played there, so the screen follows the sound
 * rather than the render-ahead.
 *
 * Runs in the engine worklet (engine-worklet.js), which feeds it the commands of the screen
 * between blocks; tests drive it directly.
 */
export class EngineCore {
  constructor(sampleRate) {
    this.sampleRate = sampleRate;
    /** Samples of a fade-out: ~5 ms. */
    this.fadeLength = Math.round(sampleRate * 0.005);
    /** Ready-to-mix sounds: pitch -> samples, and the metronome's click and accent. */
    this.tones = new Map();
    this.click = new Float32Array(0);
    this.accent = new Float32Array(0);

    this.events = [];
    this.tempo = new TempoMap([{ beat: 0, bpm: 120 }]);
    this.endBeat = 0;
    this.beat = 0;
    this.next = 0;
    this.playing = false;
    this.tempoFactor = 1;

    /** Loop over events [loopFirst]..[loopLast]; -1 when there is no loop. */
    this.loopFirst = -1;
    this.loopLast = -1;
    this.loopStartBeat = 0;
    this.loopEndBeat = 0;
    /** Silent beats before each repeat of the loop, so falling notes have time to come down. */
    this.loopGap = 0;
    /** Where playing from the start begins: before beat 0 when notes must first fall into view. */
    this.startBeat = 0;

    /**
     * Waiting mode (REQUIREMENTS.md, section 14): the song stops at each note until it is played,
     * that is until [release] lets it through. Events up to [releasedThrough] may pass.
     */
    this.waiting = false;
    this.releasedThrough = -1;

    /** Seeks so far, and the last one: its beat and the first frame written after it. */
    this.seeks = 0;
    this.seekBeat = 0;
    this.seekFrame = 0;

    /** The song's notes are not played, the metronome is: while the microphone listens to the kalimba. */
    this.songMuted = false;

    this.metronomeOn = false;
    this.metronomeBpm = 80;
    this.metronomeNextFrame = 0;
    /** The metronome clicks on the song's beats ([clickBeats], accented [clickAccents]) rather than at [metronomeBpm]. */
    this.metronomeSync = false;
    this.clickBeats = new Float64Array(0);
    this.clickAccents = new Uint8Array(0);
    this.nextClick = 0;

    /**
     * { data, pos, key, fade, fadeAt }: fade is the samples left of a fade-out, -1 = not fading;
     * it starts at sample fadeAt of the voice, where the same tine is plucked again.
     */
    this.voices = [];

    /** The frame the next block starts at. */
    this.framesWritten = 0;
    this.marks = new MarkLog();
    this.lastMark = null;
    /** Called with each new mark: (frame, beat, rate, end). Blocks going on in a straight line make none. */
    this.onMark = null;
  }

  /** [song]: { events, tempo, endBeat }. */
  load(song) {
    this.events = song.events;
    this.tempo = new TempoMap(song.tempo);
    this.endBeat = song.endBeat;
    this.playing = false;
    this.loopFirst = -1;
    this.loopLast = -1;
    this.voices.length = 0;
    this.seek(0);
  }

  play() {
    if (this.loopFirst < 0 && this.beat >= this.endBeat - EPS) this.seek(this.startBeat);
    this.playing = true;
    this.metronomeNextFrame = 0;
  }

  pause() {
    this.playing = false;
  }

  /** Leaving the song: it stops, and so does what still sounds. */
  stop() {
    this.playing = false;
    this.voices.length = 0;
  }

  setTempoFactor(factor) {
    this.tempoFactor = factor;
  }

  /**
   * Plays events [first]..[last] in a circle, with [gap] silent beats before each repeat.
   * The position stays where it is: switching modes keeps the place in the song.
   */
  setLoop(first, last, gap) {
    this.loopFirst = first;
    this.loopLast = last;
    this.loopStartBeat = this.events[first].beat;
    let end = 0;
    for (let i = first; i <= last; i++) end = Math.max(end, this.events[i].beat + this.events[i].duration);
    this.loopEndBeat = end;
    this.loopGap = gap;
  }

  setStartBeat(beat) {
    this.startBeat = beat;
  }

  clearLoop() {
    this.loopFirst = -1;
    this.loopLast = -1;
  }

  /** [sync]: clicks on the song's beats from [setClickGrid]; otherwise at [bpm]. */
  setMetronome(on, bpm, sync) {
    if (on && !this.metronomeOn) this.metronomeNextFrame = 0;
    this.metronomeOn = on;
    this.metronomeBpm = bpm;
    this.metronomeSync = sync;
  }

  setClickGrid(beats, accents) {
    this.clickBeats = beats;
    this.clickAccents = accents;
    this.nextClick = this.firstClickAtOrAfter(this.beat);
  }

  firstClickAtOrAfter(b) {
    let lo = 0;
    let hi = this.clickBeats.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.clickBeats[mid] < b - EPS) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  setSongMuted(muted) {
    this.songMuted = muted;
  }

  setWaiting(on) {
    // Switched on: the next note is awaited, not those before the present place.
    if (on && !this.waiting) this.releasedThrough = this.next - 1;
    this.waiting = on;
  }

  /** In waiting mode, the event the song waits for (or will, once it gets there); -1 otherwise. */
  awaitedEvent() {
    const last = this.loopFirst >= 0 ? this.loopLast : this.events.length - 1;
    return this.waiting && this.releasedThrough + 1 <= last ? this.releasedThrough + 1 : -1;
  }

  /** Lets the song go on through event [event]: it was played. */
  release(event) {
    this.releasedThrough = Math.max(this.releasedThrough, event);
  }

  /** Whether the song has played to its end (not a loop, which has none). */
  isAtEnd() {
    return this.loopFirst < 0 && this.beat >= this.endBeat - EPS;
  }

  seek(toBeat) {
    this.seeks++;
    this.seekBeat = toBeat;
    this.seekFrame = this.framesWritten;
    this.beat = toBeat;
    const at = this.events.findIndex((e) => e.beat >= toBeat - EPS);
    this.next = at < 0 ? this.events.length : at;
    // In the pause before a loop repeat the notes preceding the loop stay silent.
    if (this.loopFirst >= 0 && toBeat < this.loopStartBeat && toBeat >= this.loopStartBeat - this.loopGap - EPS) {
      this.next = this.loopFirst;
    }
    this.releasedThrough = this.next - 1;
    this.nextClick = this.firstClickAtOrAfter(toBeat);
  }

  /** Fills [out] with the block starting at [frame]: in the worklet, the audio context's frame. */
  render(out, frame = this.framesWritten) {
    this.framesWritten = frame;
    out.fill(0);
    const n = out.length;
    const looping = this.loopFirst >= 0;
    if (this.playing && looping && this.beat >= this.loopEndBeat - EPS) this.seek(this.loopStartBeat - this.loopGap);

    const rate = this.playing ? (this.tempo.bpmAt(this.beat) * this.tempoFactor) / 60 / this.sampleRate : 0; // beats per frame
    const markBeat = this.beat;
    let markEnd = Infinity; // where the block stopped: short of its end when the song waits for a note

    if (this.playing) {
      let blockEnd = this.beat + n * rate;
      const lastEvent = looping ? this.loopLast : this.events.length - 1;
      // Waiting for a note: the song goes up to it and stays there.
      if (this.waiting && this.next <= lastEvent && this.next > this.releasedThrough && this.events[this.next].beat < blockEnd) {
        blockEnd = Math.max(this.beat, this.events[this.next].beat);
        markEnd = blockEnd;
      }
      while (this.next <= lastEvent && this.events[this.next].beat < blockEnd) {
        const event = this.events[this.next];
        const offset = this.offsetOf(event.beat, rate, n);
        if (!this.songMuted) for (const note of event.notes) this.startVoice(this.tones.get(note.pitch), offset, note.tine);
        this.next++;
      }
      if (this.metronomeOn && this.metronomeSync) {
        // On the song's beats in this block: none while the song waits for a note.
        while (this.nextClick < this.clickBeats.length && this.clickBeats[this.nextClick] < blockEnd) {
          const k = this.nextClick++;
          const b = this.clickBeats[k];
          if (b < this.beat - EPS) continue;
          this.startVoice(this.clickAccents[k] ? this.accent : this.click, this.offsetOf(b, rate, n), CLICK_KEY);
        }
      } else if (this.metronomeOn) {
        while (this.metronomeNextFrame < n) {
          this.startVoice(this.click, Math.floor(this.metronomeNextFrame), CLICK_KEY);
          this.metronomeNextFrame += (this.sampleRate * 60) / this.metronomeBpm;
        }
        this.metronomeNextFrame -= n;
      }
      this.beat = blockEnd;
      if (!looping && this.beat >= this.endBeat) {
        this.beat = this.endBeat;
        this.playing = false;
        markEnd = Math.min(markEnd, this.endBeat);
      }
    }
    this.mark(frame, markBeat, rate, markEnd);
    this.mix(out);
    this.framesWritten = frame + n;
  }

  /** The frame in a block of [n] where [beat] falls. */
  offsetOf(beat, rate, n) {
    return Math.min(n - 1, Math.max(0, Math.floor((beat - this.beat) / rate + EPS)));
  }

  mark(frame, beat, rate, end) {
    const last = this.lastMark;
    if (
      last &&
      last.rate === rate &&
      last.end === end &&
      Math.abs(Math.min(last.beat + (frame - last.frame) * last.rate, last.end) - beat) < 1e-7
    ) {
      return;
    }
    this.lastMark = { frame, beat, rate, end };
    this.marks.add(frame, beat, rate, end);
    this.onMark?.(frame, beat, rate, end);
  }

  startVoice(data, offset, key) {
    // Plucking a ringing tine again restarts its vibration: the old sound stops.
    for (const v of this.voices) {
      if (v.key === key && v.fade < 0) {
        v.fade = this.fadeLength;
        v.fadeAt = v.pos + offset;
      }
    }
    if (this.voices.length >= MAX_VOICES) this.voices.shift();
    this.voices.push({ data, pos: -offset, key, fade: -1, fadeAt: 0 });
  }

  mix(out) {
    const fadeLength = this.fadeLength;
    let kept = 0;
    for (const v of this.voices) {
      let finished = false;
      for (let i = 0; i < out.length; i++) {
        const p = v.pos + i;
        if (p < 0) continue;
        if (p >= v.data.length) {
          finished = true;
          break;
        }
        let s = v.data[p];
        if (v.fade >= 0 && p >= v.fadeAt) {
          if (v.fade === 0) {
            finished = true;
            break;
          }
          s *= v.fade / fadeLength;
          v.fade--;
        }
        out[i] += s;
      }
      v.pos += out.length;
      if (!finished) this.voices[kept++] = v;
    }
    this.voices.length = kept;
    for (let i = 0; i < out.length; i++) out[i] = softClip(out[i] * MASTER);
  }
}

/** Linear up to 0.8, then a gentle tanh knee instead of hard clipping on loud chords. */
function softClip(x) {
  const a = Math.abs(x);
  if (a <= 0.8) return x;
  return Math.sign(x) * (0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2));
}
