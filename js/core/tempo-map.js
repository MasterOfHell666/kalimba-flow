/** Converts song beats to seconds through the tempo changes (sorted, the first one at beat 0). */
export class TempoMap {
  constructor(changes) {
    this.beats = changes.map((c) => c.beat);
    this.bpms = changes.map((c) => c.bpm);
    this.seconds = new Array(changes.length).fill(0);
    for (let i = 1; i < changes.length; i++) {
      this.seconds[i] = this.seconds[i - 1] + ((this.beats[i] - this.beats[i - 1]) * 60) / this.bpms[i - 1];
    }
  }

  bpmAt(beat) {
    return this.bpms[this.segment(beat)];
  }

  secondsAt(beat) {
    const i = this.segment(beat);
    return this.seconds[i] + ((beat - this.beats[i]) * 60) / this.bpms[i];
  }

  segment(beat) {
    let i = 0;
    while (i + 1 < this.beats.length && this.beats[i + 1] <= beat) i++;
    return i;
  }
}
