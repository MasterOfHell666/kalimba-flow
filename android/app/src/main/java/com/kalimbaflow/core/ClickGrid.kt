package com.kalimbaflow.core

import kotlin.math.abs
import kotlin.math.ceil

/**
 * The metronome in the song's tempo (REQUIREMENTS.md, section 8): a click on every beat of the time
 * signature's unit (a quarter in 4/4, an eighth in 6/8), the first of each measure accented. The
 * clicks are on the song's beats, so they follow its tempo changes and the playback tempo by
 * themselves, and stop where the song waits for a note.
 *
 * Built on the original song's measures and moved with its pauses cut: a click inside a cut is
 * dropped, the bar lines stay where the music has them. Clicks go on before the first measure, for
 * the notes falling into Hero mode's field.
 */
class ClickGrid private constructor(val beats: DoubleArray, val accents: BooleanArray) {
    companion object {
        fun of(song: Song, cut: PauseCut, leadBeats: Double = LEAD_BEATS): ClickGrid {
            val unit = 4.0 / song.timeSignature[1]
            val measure = song.measureBeats
            val beats = ArrayList<Double>()
            val accents = ArrayList<Boolean>()
            val first = -ceil(leadBeats / measure) * measure
            var k = 0
            while (true) {
                val beat = first + k++ * unit
                if (beat > song.endBeat + EPS) break
                if (beat >= 0 && cut.skips(beat)) continue
                beats += if (beat >= 0) cut.map(beat) else beat
                val inMeasure = ((beat % measure) + measure) % measure
                accents += inMeasure < EPS || abs(inMeasure - measure) < EPS
            }
            return ClickGrid(beats.toDoubleArray(), accents.toBooleanArray())
        }

        /** Hero mode's notes fall for up to 6 s; at 150 % of 200 BPM that is 30 beats. */
        private const val LEAD_BEATS = 32.0
        private const val EPS = 1e-6
    }
}
