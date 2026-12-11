package com.kalimbaflow.core

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class ClickGridTest {
    private fun song(timeSignature: List<Int>, vararg beats: Double) = Song(
        format = SONG_FORMAT, version = SONG_VERSION, title = "test", instrument = "kalimba-21", tuning = "c-major",
        timeSignature = timeSignature, tempo = listOf(TempoChange(0.0, 60.0)),
        events = beats.map { SongEvent(it, 1.0, listOf(SongNote(12, 60))) },
    )

    @Test
    fun quartersWithTheMeasureAccented() {
        val s = song(listOf(3, 4), 0.0, 5.0)
        val grid = ClickGrid.of(s, PauseCut.of(s, 64), leadBeats = 3.0)
        assertArrayEquals(doubleArrayOf(-3.0, -2.0, -1.0, 0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0), grid.beats, 1e-9)
        assertEquals(listOf(true, false, false, true, false, false, true, false, false, true), grid.accents.toList())
    }

    @Test
    fun eighthsInSixEight() {
        val s = song(listOf(6, 8), 0.0, 2.5)
        val grid = ClickGrid.of(s, PauseCut.of(s, 64), leadBeats = 0.0)
        assertEquals(8, grid.beats.size)
        assertEquals(listOf(true, false, false, false, false, false, true, false), grid.accents.toList())
    }

    @Test
    fun clicksInACutPauseAreDropped() {
        // Notes at 0 and 8: with at most 2 dashes, beats 1.0 until 7.5 are cut out.
        val s = song(listOf(4, 4), 0.0, 8.0)
        val cut = PauseCut.of(s, 2)
        val grid = ClickGrid.of(s, cut, leadBeats = 0.0)
        assertArrayEquals(doubleArrayOf(0.0, cut.map(8.0), cut.map(9.0)), grid.beats, 1e-9)
        assertEquals(listOf(true, true, false), grid.accents.toList())
    }
}
