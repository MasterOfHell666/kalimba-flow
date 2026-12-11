package com.kalimbaflow.core

import kotlin.math.abs

/** A tine the microphone heard plucked, placed in the song; [time] is when, in System.nanoTime(). */
class Pluck(val tine: Int, val beat: Double, val sure: Boolean, val time: Long)

/** A tine plucked where the song has no such note; [time] is when, in System.nanoTime(). */
class WrongNote(val tine: Int, val time: Long)

/** How a note was played (REQUIREMENTS.md, section 14). */
enum class Grade { EXACT, EARLY, LATE, MISSED }

/** The counts of a run through the song, or through a loop several times. */
class Score {
    val grades = IntArray(Grade.entries.size)
    var wrongNotes = 0
        internal set

    /** Notes (a chord as one) played in waiting mode, where nothing is graded. */
    var awaitedPlayed = 0
        internal set

    /** Sum of how much the played notes were off, in real seconds: later is positive. */
    internal var offsetSum = 0.0

    operator fun get(grade: Grade) = grades[grade.ordinal]

    val judged: Int get() = grades.sum()
    val played: Int get() = judged - this[Grade.MISSED]

    /** How much the played notes were off on average, in real seconds; later is positive. */
    val meanOffset: Double get() = if (played == 0) 0.0 else offsetSum / played
}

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
 *
 * Not thread-safe: the screen feeds it and reads it on the main thread.
 */
class Performance(loaded: LoadedSong, private val latency: Double = 0.0) {
    private val events = loaded.song.events
    private val tempoMap = loaded.tempoMap
    private val seconds = DoubleArray(events.size) { tempoMap.secondsAt(events[it].beat) }

    /** When each note of each event was heard, in System.nanoTime(); 0 while it isn't. */
    private val heardAt = Array(events.size) { LongArray(events[it].notes.size) }

    /** How far from its time each note was heard, in real seconds; later is positive. */
    private val offsets = Array(events.size) { DoubleArray(events[it].notes.size) }

    /** When each event was played (for a chord, when most of it was heard); 0 while it isn't. */
    private val playedAt = LongArray(events.size)

    private val grades = arrayOfNulls<Grade>(events.size)

    /** When each event was graded, in System.nanoTime(). */
    private val gradedAt = LongArray(events.size)

    /** The first event not graded yet, nor skipped by a jump. */
    private var nextToGrade = 0

    /** The latest wrong notes, the last one last. */
    val wrongNotes = ArrayDeque<WrongNote>()

    var score = Score()
        private set

    /** Grows with every change, for the screen to redraw. */
    var revision = 0
        private set

    fun isPlayed(event: Int) = playedAt[event] != 0L

    /** When the event was played, in System.nanoTime(), or 0. */
    fun playedAt(event: Int) = playedAt[event]

    /** When note [note] of the event was heard, in System.nanoTime(), or 0. */
    fun heardAt(event: Int, note: Int) = heardAt[event][note]

    fun grade(event: Int): Grade? = grades[event]

    /** When the event was graded, in System.nanoTime(). */
    fun gradedAt(event: Int) = gradedAt[event]

    /**
     * Matches a plucked tine to a note. A pluck that isn't sure (soft, or maybe another tine's
     * overtone) counts only where the song has this tine; elsewhere it is ignored.
     *
     * [tempoFactor] is the playback tempo: the tolerances are in real seconds, whatever the tempo.
     */
    fun hear(pluck: Pluck, tempoFactor: Double) {
        val at = tempoMap.secondsAt(pluck.beat) - latency * tempoFactor
        val window = WINDOW * tempoFactor
        var best = -1
        var bestNote = -1
        var i = firstAtOrAfter(at - window)
        while (i < events.size && seconds[i] <= at + window) {
            val note = events[i].notes.indexOfFirst { it.tine == pluck.tine }
            if (note >= 0 && heardAt[i][note] == 0L && grades[i] != Grade.MISSED &&
                (best < 0 || abs(seconds[i] - at) < abs(seconds[best] - at))
            ) {
                best = i
                bestNote = note
            }
            i++
        }
        if (best >= 0) {
            val heard = heardAt[best]
            heard[bestNote] = pluck.time
            offsets[best][bestNote] = (at - seconds[best]) / tempoFactor
            val count = heard.count { it != 0L }
            if (playedAt[best] == 0L && count * 2 > heard.size) {
                playedAt[best] = pluck.time
                // A chord is as early or late as the middle of its notes heard.
                val offset = offsets[best].filterIndexed { j, _ -> heard[j] != 0L }.sorted().let { it[(it.size - 1) / 2] }
                val grade = when {
                    abs(offset) <= EXACT -> Grade.EXACT
                    offset < 0 -> Grade.EARLY
                    else -> Grade.LATE
                }
                setGrade(best, grade, pluck.time)
                score.offsetSum += offset
            }
        } else if (pluck.sure) {
            addWrong(pluck)
            return
        } else {
            return
        }
        revision++
    }

    private fun addWrong(pluck: Pluck) {
        wrongNotes.addLast(WrongNote(pluck.tine, pluck.time))
        if (wrongNotes.size > MAX_WRONG) wrongNotes.removeFirst()
        score.wrongNotes++
        revision++
    }

    /**
     * Waiting mode: matches a pluck to the event the song waits for, [event] (-1: none). The
     * event's tines count from a moment before its time, as it is about to stop there; other
     * tines are wrong notes. Returns true when the event has just been played: the song may go on.
     */
    fun hearAwaited(pluck: Pluck, event: Int, tempoFactor: Double): Boolean {
        if (event < 0) return false
        val at = tempoMap.secondsAt(pluck.beat) - latency * tempoFactor
        val note = events[event].notes.indexOfFirst { it.tine == pluck.tine }
        if (note < 0) {
            if (pluck.sure) addWrong(pluck)
            return false
        }
        val heard = heardAt[event]
        if (at < seconds[event] - WINDOW * tempoFactor || heard[note] != 0L) return false
        heard[note] = pluck.time
        revision++
        if (playedAt[event] != 0L || heard.count { it != 0L } * 2 <= heard.size) return false
        playedAt[event] = pluck.time
        score.awaitedPlayed++
        return true
    }

    /** Grades as missed the notes whose time to be played has passed at [beat]; [time] is now, System.nanoTime(). */
    fun advance(beat: Double, tempoFactor: Double, time: Long) {
        val late = tempoMap.secondsAt(beat) - WINDOW * tempoFactor
        var changed = false
        while (nextToGrade < events.size && seconds[nextToGrade] < late) {
            if (grades[nextToGrade] == null) {
                setGrade(nextToGrade, Grade.MISSED, time)
                changed = true
            }
            nextToGrade++
        }
        if (changed) revision++
    }

    /**
     * Playing goes on from [beat] after a jump: what was played from there on is forgotten (a
     * loop's repeat, a jump back), the notes jumped over are not missed. The score stays.
     */
    fun jumpTo(beat: Double) {
        val from = firstAtOrAfter(tempoMap.secondsAt(beat))
        for (i in from until events.size) {
            playedAt[i] = 0L
            heardAt[i].fill(0L)
            grades[i] = null
        }
        nextToGrade = from
        revision++
    }

    /** Starts a new score. */
    fun resetScore() {
        score = Score()
        revision++
    }

    private fun setGrade(event: Int, grade: Grade, time: Long) {
        grades[event] = grade
        gradedAt[event] = time
        score.grades[grade.ordinal]++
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
        /** A pluck matches a note this many real seconds before or after it; a note not played by then is missed. */
        const val WINDOW = 0.3

        /** A note played this close to its time, in real seconds, is exact. */
        const val EXACT = 0.08
        const val MAX_WRONG = 16
    }
}
