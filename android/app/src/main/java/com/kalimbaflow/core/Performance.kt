package com.kalimbaflow.core

import kotlin.math.abs

/** A tine the microphone heard plucked, placed in the song; [time] is when, in System.nanoTime(). */
class Pluck(val tine: Int, val beat: Double, val sure: Boolean, val time: Long)

/** A tine plucked where the song has no such note; [time] is when, in System.nanoTime(). */
class WrongNote(val tine: Int, val time: Long)

/**
 * Follows the player through a song by the microphone (REQUIREMENTS.md, sections 12 and 14): a
 * plucked tine is matched to the nearest note of that tine around its place in the song, a tine the
 * song doesn't have there is a wrong note. A chord counts as played once most of its notes are
 * heard: more than half, so both of two.
 *
 * Not thread-safe: the screen feeds it and reads it on the main thread.
 */
class Performance(loaded: LoadedSong) {
    private val events = loaded.song.events
    private val tempoMap = loaded.tempoMap
    private val seconds = DoubleArray(events.size) { tempoMap.secondsAt(events[it].beat) }

    /** When each note of each event was heard, in System.nanoTime(); 0 while it isn't. */
    private val heardAt = Array(events.size) { LongArray(events[it].notes.size) }

    /** When each event was played (for a chord, when most of it was heard); 0 while it isn't. */
    private val playedAt = LongArray(events.size)

    /** The latest wrong notes, the last one last. */
    val wrongNotes = ArrayDeque<WrongNote>()

    /** Grows with every change, for the screen to redraw. */
    var revision = 0
        private set

    fun isPlayed(event: Int) = playedAt[event] != 0L

    /** When the event was played, in System.nanoTime(), or 0. */
    fun playedAt(event: Int) = playedAt[event]

    /** When note [note] of the event was heard, in System.nanoTime(), or 0. */
    fun heardAt(event: Int, note: Int) = heardAt[event][note]

    /**
     * Matches a plucked tine to a note. A pluck that isn't sure (soft, or maybe another tine's
     * overtone) counts only where the song has this tine; elsewhere it is ignored.
     *
     * [tempoFactor] is the playback tempo: the tolerance is in real seconds, whatever the tempo.
     */
    fun hear(pluck: Pluck, tempoFactor: Double) {
        val at = tempoMap.secondsAt(pluck.beat)
        val window = WINDOW_SECONDS * tempoFactor
        var best = -1
        var bestNote = -1
        var i = firstAtOrAfter(at - window)
        while (i < events.size && seconds[i] <= at + window) {
            val note = events[i].notes.indexOfFirst { it.tine == pluck.tine }
            if (note >= 0 && heardAt[i][note] == 0L && (best < 0 || abs(seconds[i] - at) < abs(seconds[best] - at))) {
                best = i
                bestNote = note
            }
            i++
        }
        if (best >= 0) {
            val heard = heardAt[best]
            heard[bestNote] = pluck.time
            if (playedAt[best] == 0L && heard.count { it != 0L } * 2 > heard.size) playedAt[best] = pluck.time
        } else if (pluck.sure) {
            wrongNotes.addLast(WrongNote(pluck.tine, pluck.time))
            if (wrongNotes.size > MAX_WRONG) wrongNotes.removeFirst()
        } else {
            return
        }
        revision++
    }

    /** Forgets what was played from [beat] on: those notes are to be played again (a loop's repeat, a jump back). */
    fun rewind(beat: Double) {
        val from = firstAtOrAfter(tempoMap.secondsAt(beat) - WINDOW_SECONDS)
        for (i in from until events.size) {
            playedAt[i] = 0L
            heardAt[i].fill(0L)
        }
        revision++
    }

    private fun firstAtOrAfter(x: Double): Int {
        var lo = 0
        var hi = seconds.size
        while (lo < hi) {
            val mid = (lo + hi) ushr 1
            if (seconds[mid] < x) lo = mid + 1 else hi = mid
        }
        return lo
    }

    private companion object {
        /** A pluck matches a note this many real seconds before or after it. */
        const val WINDOW_SECONDS = 0.3
        const val MAX_WRONG = 16
    }
}
