package com.kalimbaflow.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class PerformanceTest {
    private val catalog = Catalog.parse(File("../../shared/instruments.json").readText())
    private val kalimba = catalog.build("kalimba-21", "c-major")!!

    private fun tine(name: String) = kalimba.tines.indexOfFirst { "${it.letter}${it.octave}" == name }

    /** A song at 60 BPM, a beat a second: one event per entry, a chord when it has several names. */
    private fun song(vararg events: List<String>): LoadedSong {
        val song = Song(
            format = SONG_FORMAT, version = SONG_VERSION, title = "test", instrument = "kalimba-21", tuning = "c-major",
            timeSignature = listOf(4, 4), tempo = listOf(TempoChange(0.0, 60.0)),
            events = events.mapIndexed { i, names ->
                SongEvent(i.toDouble(), 1.0, names.map { SongNote(tine(it), kalimba.tines[tine(it)].pitch) }.sortedBy { it.pitch })
            },
        )
        return LoadedSong(song, kalimba)
    }

    private fun pluck(name: String, beat: Double, sure: Boolean = true) = Pluck(tine(name), beat, sure, time = (beat * 1e9).toLong() + 1)

    @Test
    fun pluckMatchesTheNearestNoteOfItsTine() {
        val p = Performance(song(listOf("C4"), listOf("D4"), listOf("C4")))
        p.hear(pluck("C4", 1.8), 1.0)
        assertFalse(p.isPlayed(0))
        assertTrue(p.isPlayed(2))
        p.hear(pluck("D4", 0.9), 1.0)
        assertTrue(p.isPlayed(1))
        assertTrue(p.wrongNotes.isEmpty())
    }

    @Test
    fun tineTheSongDoesNotHaveThereIsWrong() {
        val p = Performance(song(listOf("C4"), listOf("D4")))
        p.hear(pluck("E4", 0.0), 1.0)
        p.hear(pluck("D4", 0.0), 1.0) // D4 is a second away
        assertEquals(listOf(tine("E4"), tine("D4")), p.wrongNotes.map { it.tine })
        assertFalse(p.isPlayed(0) || p.isPlayed(1))
    }

    @Test
    fun toleranceIsInRealSeconds() {
        val p = Performance(song(listOf("C4"), listOf("D4")))
        // At half speed 0.3 real seconds are 0.15 song seconds.
        p.hear(pluck("C4", 0.25), 0.5)
        assertFalse(p.isPlayed(0))
        p.hear(pluck("C4", 0.1), 0.5)
        assertTrue(p.isPlayed(0))
    }

    @Test
    fun unsurePluckCountsOnlyWhereExpected() {
        val p = Performance(song(listOf("C4"), listOf("C5")))
        p.hear(pluck("C5", 0.0, sure = false), 1.0)
        assertTrue(p.wrongNotes.isEmpty())
        p.hear(pluck("C5", 1.0, sure = false), 1.0)
        assertTrue(p.isPlayed(1))
    }

    @Test
    fun chordIsPlayedWithMostOfItsNotes() {
        val p = Performance(song(listOf("C4", "E4", "G4"), listOf("D4", "F4")))
        p.hear(pluck("E4", 0.05), 1.0)
        assertFalse(p.isPlayed(0))
        p.hear(pluck("C4", 0.0), 1.0)
        assertTrue(p.isPlayed(0))
        assertEquals(0L, p.heardAt(0, 2))
        // Two notes: both.
        p.hear(pluck("F4", 1.0), 1.0)
        assertFalse(p.isPlayed(1))
        p.hear(pluck("D4", 1.02), 1.0)
        assertTrue(p.isPlayed(1))
    }

    @Test
    fun octaveInChordCountsThoughItMayBeAnOvertone() {
        val p = Performance(song(listOf("C4", "C5")))
        p.hear(pluck("C4", 0.0), 1.0)
        p.hear(pluck("C5", 0.0, sure = false), 1.0)
        assertTrue(p.isPlayed(0))
    }

    @Test
    fun jumpBackForgetsWhatFollowsButNotTheScore() {
        val p = Performance(song(listOf("C4"), listOf("D4"), listOf("E4")))
        p.hear(pluck("C4", 0.0), 1.0)
        p.hear(pluck("D4", 1.0), 1.0)
        p.hear(pluck("E4", 2.0), 1.0)
        p.jumpTo(1.0)
        assertTrue(p.isPlayed(0))
        assertFalse(p.isPlayed(1) || p.isPlayed(2))
        assertEquals(3, p.score.played)
        p.hear(pluck("D4", 1.0), 1.0)
        assertEquals(4, p.score.played)
    }

    @Test
    fun gradesByTimeInRealSeconds() {
        val p = Performance(song(listOf("C4"), listOf("D4"), listOf("E4"), listOf("F4")))
        p.hear(pluck("C4", 0.05), 1.0)
        p.hear(pluck("D4", 0.85), 1.0)
        p.hear(pluck("E4", 2.2), 1.0)
        // At half speed 0.1 song seconds are 0.2 real ones: late.
        p.hear(pluck("F4", 3.1), 0.5)
        assertEquals(listOf(Grade.EXACT, Grade.EARLY, Grade.LATE, Grade.LATE), (0..3).map { p.grade(it) })
        assertEquals((0.05 - 0.15 + 0.2 + 0.2) / 4, p.score.meanOffset, 1e-9)
    }

    @Test
    fun noteNotPlayedInTimeIsMissed() {
        val p = Performance(song(listOf("C4"), listOf("D4"), listOf("E4")))
        p.hear(pluck("C4", 0.0), 1.0)
        p.advance(1.2, 1.0, 0L)
        assertEquals(null, p.grade(1))
        p.advance(1.31, 1.0, 0L)
        assertEquals(Grade.MISSED, p.grade(1))
        // Too late to play it now: a wrong note.
        p.hear(pluck("D4", 1.31), 1.0)
        assertEquals(1, p.score.wrongNotes)
        assertEquals(1, p.score[Grade.MISSED])
    }

    @Test
    fun notesJumpedOverAreNotMissed() {
        val p = Performance(song(listOf("C4"), listOf("D4"), listOf("E4"), listOf("F4")))
        p.jumpTo(2.0)
        p.advance(3.5, 1.0, 0L)
        assertEquals(listOf(null, null, Grade.MISSED, Grade.MISSED), (0..3).map { p.grade(it) })
        assertEquals(2, p.score.judged)
    }

    @Test
    fun latencyIsTakenOffEveryPluck() {
        val p = Performance(song(listOf("C4"), listOf("D4")), latency = 0.1)
        p.hear(pluck("C4", 0.15), 1.0)
        assertEquals(Grade.EXACT, p.grade(0))
        assertEquals(0.05, p.score.meanOffset, 1e-9)
    }

    @Test
    fun waitingModeTakesOnlyTheAwaitedNote() {
        val p = Performance(song(listOf("C4"), listOf("D4", "F4", "A4")))
        // Too early for it, still falling: neither played nor wrong.
        assertFalse(p.hearAwaited(pluck("C4", -0.5), 0, 1.0))
        assertEquals(0, p.score.wrongNotes)
        assertFalse(p.hearAwaited(pluck("E4", 0.0), 0, 1.0))
        assertEquals(1, p.score.wrongNotes)
        assertTrue(p.hearAwaited(pluck("C4", 0.0), 0, 1.0))
        assertTrue(p.isPlayed(0))
        // The song stands at the chord: most of it lets it go on.
        assertFalse(p.hearAwaited(pluck("D4", 1.0), 1, 1.0))
        assertFalse(p.hearAwaited(pluck("D4", 1.0), 1, 1.0))
        assertTrue(p.hearAwaited(pluck("A4", 1.0), 1, 1.0))
        assertEquals(2, p.score.awaitedPlayed)
        assertEquals(0, p.score.judged)
    }
}
