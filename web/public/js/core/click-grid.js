import { endBeat, measureBeats } from "./song.js";

/** Hero's notes fall for up to 6 s; at 150 % of 200 BPM that is 30 beats. */
const LEAD_BEATS = 32;
const EPS = 1e-6;

/**
 * The metronome in the song's tempo (REQUIREMENTS.md, section 8): a click on every beat of the time
 * signature's unit (a quarter in 4/4, an eighth in 6/8), the first of each measure accented. The
 * clicks are on the song's beats, so they follow its tempo changes and the playback tempo by
 * themselves, and stop where the song waits for a note.
 *
 * Built on the original song's measures and moved with its pauses cut: a click inside a cut is
 * dropped, the bar lines stay where the music has them. Clicks go on before the first measure, for
 * the notes falling into Hero's field.
 *
 * { beats: Float64Array, accents: Uint8Array }
 */
export function clickGrid(song, cut, leadBeats = LEAD_BEATS) {
  const unit = 4 / song.timeSignature[1];
  const measure = measureBeats(song);
  const end = endBeat(song);
  const beats = [];
  const accents = [];
  const first = -Math.ceil(leadBeats / measure) * measure;
  for (let k = 0; ; k++) {
    const beat = first + k * unit;
    if (beat > end + EPS) break;
    if (beat >= 0 && cut.skips(beat)) continue;
    beats.push(beat >= 0 ? cut.map(beat) : beat);
    const inMeasure = ((beat % measure) + measure) % measure;
    accents.push(inMeasure < EPS || Math.abs(inMeasure - measure) < EPS ? 1 : 0);
  }
  return { beats: Float64Array.from(beats), accents: Uint8Array.from(accents) };
}
