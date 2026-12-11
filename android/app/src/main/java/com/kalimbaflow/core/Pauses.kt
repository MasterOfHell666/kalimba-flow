package com.kalimbaflow.core

/**
 * Long pauses cut short. A pause is the dashes of the tab between two notes (eighths); one longer
 * than maxDashes keeps its first maxDashes - 1 dashes and its last one, the rest is cut out of
 * the song's time. The silence before the first note is left alone (it is skipped, or not, by its
 * own setting).
 *
 * The cut spans are in the original beats: from maxDashes eighths after a note to the last eighth
 * before the next one.
 */
class PauseCut private constructor(private val from: DoubleArray, private val to: DoubleArray) {
    val isEmpty: Boolean get() = from.isEmpty()

    /** Where an original beat lands once the pauses are cut; a beat inside a cut lands at its start. */
    fun map(beat: Double): Double {
        var removed = 0.0
        for (i in from.indices) {
            if (beat <= from[i]) break
            removed += minOf(beat, to[i]) - from[i]
        }
        return beat - removed
    }

    /** Whether an item of the tab starting at [beat] lies in a cut-out part. */
    fun skips(beat: Double): Boolean = from.indices.any { beat >= from[it] - EPS && beat < to[it] - EPS }

    companion object {
        fun of(song: Song, maxDashes: Int): PauseCut {
            val from = ArrayList<Double>()
            val to = ArrayList<Double>()
            val events = song.events
            for (i in 1 until events.size) {
                val start = events[i - 1].beat + maxDashes * EIGHTH
                val end = events[i].beat - EIGHTH
                if (end > start + EPS) {
                    from += start
                    to += end
                }
            }
            return PauseCut(from.toDoubleArray(), to.toDoubleArray())
        }
    }
}

/** The song with the pauses cut; tempo changes move with the music. Returns this song when there is nothing to cut. */
fun LoadedSong.withPausesCut(cut: PauseCut): LoadedSong {
    if (cut.isEmpty) return this
    val newEvents = song.events.map { e ->
        val beat = cut.map(e.beat)
        e.copy(beat = beat, duration = cut.map(e.end) - beat)
    }
    // A tempo change inside a cut lands on the cut's start; the latest one there is the one in effect.
    val newTempo = ArrayList<TempoChange>()
    for (t in song.tempo) {
        val moved = t.copy(beat = cut.map(t.beat))
        if (newTempo.isNotEmpty() && newTempo.last().beat >= moved.beat - EPS) newTempo[newTempo.size - 1] = moved else newTempo += moved
    }
    return LoadedSong(song.copy(events = newEvents, tempo = newTempo), instrument)
}

/**
 * The tab of the original song without the cut-out dashes, its items on the cut song's beats.
 * Bar lines stay between the same notes; a measure left with nothing is dropped.
 */
fun List<List<TabItem>>.withPausesCut(cut: PauseCut): List<List<TabItem>> {
    if (cut.isEmpty) return this
    return map { measure ->
        measure.filter { it.isNote || !cut.skips(it.beat) }.map { it.copy(beat = cut.map(it.beat)) }
    }.filter { it.isNotEmpty() }
}

private const val EIGHTH = 0.5
private const val EPS = 1e-6
