package com.kalimbaflow.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class SongTest {
    // Unit tests run in the app module directory; the shared files live next to the android project.
    private val shared = File("../../shared")
    private val catalog = Catalog.parse(File(shared, "instruments.json").readText())

    private fun example() = File(shared, "examples/format-example.kalimba.json").readText()

    private fun digits(loaded: LoadedSong) = buildTab(loaded.song, loaded.instrument) {
        tineLabel(it, LabelMode.DIGITS, "ru", catalog.labelMiddleOctave)
    }

    @Test
    fun formatExampleTabMatchesSongFormatDoc() {
        val text = tabText(digits(parseSong(example(), catalog)))
        assertEquals(
            "(1 3 5) - 1 - 5 - 5 - | 6 - 6 - 5 - - - | 4 4 3 - 21 - 6, - | 2’ - - - - - - -\n",
            text,
        )
    }

    @Test
    fun instrumentPitchesFollowTuning() {
        val c = catalog.build("kalimba-21", "c-major")!!
        val g = catalog.build("kalimba-21", "g-major")!!
        assertEquals(53, c.tines[10].pitch)
        assertEquals(54, g.tines[10].pitch)
        assertEquals("4,", tineLabel(g.tines[10], LabelMode.DIGITS, "ru", catalog.labelMiddleOctave))
        assertEquals("D’’", tineLabel(c.tines[0], LabelMode.LETTERS, "en", catalog.labelMiddleOctave))
        assertEquals("Ре’’", tineLabel(c.tines[0], LabelMode.SOLFEGE, "ru", catalog.labelMiddleOctave))
    }

    private fun songOf(instrument: String, tuning: String, notes: List<Pair<Int, Int>>): LoadedSong {
        val song = Song(
            format = SONG_FORMAT, version = SONG_VERSION, title = "t", instrument = instrument, tuning = tuning,
            timeSignature = listOf(4, 4), tempo = listOf(TempoChange(0.0, 100.0)),
            events = notes.mapIndexed { beat, (tine, pitch) -> SongEvent(beat.toDouble(), 1.0, listOf(SongNote(tine, pitch, "exact"))) },
        )
        return parseSong(song.toJson(), catalog)
    }

    @Test
    fun songMovesToKalimbaThatHasItsNotesAndBackUnchanged() {
        for (tuning in catalog.tunings) {
            val tines = catalog.build("kalimba-17", tuning.id)!!.tines
            val song = songOf("kalimba-17", tuning.id, tines.map { it.index to it.pitch })
            val fitted = song.onInstrument("kalimba-21", catalog)
            assertEquals(0, fitted.missing)
            assertEquals(21, fitted.loaded.instrument.tines.size)
            assertEquals(fitted.loaded.song, parseSong(fitted.loaded.song.toJson(), catalog).song)
            assertEquals(tabText(digits(song)), tabText(digits(fitted.loaded)))
            assertEquals(song.song, fitted.loaded.onInstrument("kalimba-17", catalog).loaded.song)
        }
    }

    @Test
    fun songWithNotesTheKalimbaLacksStaysAsItIs() {
        val song = songOf("kalimba-21", "c-major", listOf(10 to 53, 12 to 60, 8 to 59))
        val fitted = song.onInstrument("kalimba-17", catalog)
        assertEquals(2, fitted.missing)
        assertTrue(fitted.loaded === song)
    }

    @Test
    fun anacrusisStartsWithDashes() {
        val song = """{"format":"kalimba-flow-song","version":1,"title":"t","instrument":"kalimba-21",
            "tuning":"c-major","timeSignature":[4,4],"tempo":[{"beat":0,"bpm":100}],
            "events":[{"beat":3,"duration":1,"notes":[{"tine":12,"pitch":60}]}]}"""
        assertEquals("- - - - - - 1 -\n", tabText(digits(parseSong(song, catalog))))
    }

    @Test
    fun refusesWrongFiles() {
        val wrongPitch = example().replaceFirst("\"pitch\": 60", "\"pitch\": 61")
        assertThrows(SongFormatException::class.java) { parseSong(wrongPitch, catalog) }
        val newer = example().replaceFirst("\"version\": 1", "\"version\": 2")
        val e = assertThrows(SongFormatException::class.java) { parseSong(newer, catalog) }
        assertTrue(e.message!!.contains("version 2"))
        assertThrows(SongFormatException::class.java) { parseSong("{\"a\":", catalog) }
        val extraField = example().replaceFirst("\"title\"", "\"extra\": 1, \"title\"")
        assertThrows(SongFormatException::class.java) { parseSong(extraField, catalog) }
    }

    @Test
    fun longPausesAreCut() {
        val song = """{"format":"kalimba-flow-song","version":1,"title":"t","instrument":"kalimba-21",
            "tuning":"c-major","timeSignature":[4,4],"tempo":[{"beat":0,"bpm":100},{"beat":12,"bpm":80}],
            "events":[{"beat":8,"duration":4,"notes":[{"tine":12,"pitch":60}]},
                      {"beat":18,"duration":1,"notes":[{"tine":12,"pitch":60}]},
                      {"beat":20,"duration":1,"notes":[{"tine":12,"pitch":60}]}]}"""
        val loaded = parseSong(song, catalog)
        val cut = PauseCut.of(loaded.song, 3)
        // The silence before the first note stays; 19 dashes after it become 3; 3 dashes are short enough.
        val cutSong = loaded.withPausesCut(cut).song
        assertEquals(listOf(8.0, 10.0, 12.0), cutSong.events.map { it.beat })
        assertEquals(1.5, cutSong.events[0].duration, 1e-9)
        // The tempo change at beat 12 was inside the cut: it now starts where the cut was.
        assertEquals(listOf(0.0 to 100.0, 9.5 to 80.0), cutSong.tempo.map { it.beat to it.bpm })

        // The tab keeps its bar lines: two dashes before one, the last dash after it, the empty measure gone.
        val tab = digits(loaded).withPausesCut(cut)
        assertEquals("1 - - | - 1 - - - | 1 -\n", tabText(tab))
        // During playback the last dash is heard right before the note.
        assertEquals(listOf(8.0, 8.5, 9.0, 9.5, 10.0), tab.flatten().take(5).map { it.beat })

        val example = parseSong(example(), catalog)
        assertTrue(PauseCut.of(example.song, 3).isEmpty)
    }

    @Test
    fun notesAreEditedAndSaved() {
        val loaded = parseSong(example(), catalog)
        // The chord's E replaced with a low A: the notes stay sorted by pitch, the status goes.
        val replaced = loaded.song.withNoteChanged(loaded.instrument, event = 0, note = 1, tine = 11)
        assertEquals(listOf(11 to 57, 12 to 60, 14 to 67), replaced.events[0].notes.map { it.tine to it.pitch })
        assertThrows(IllegalArgumentException::class.java) {
            loaded.song.withNoteChanged(loaded.instrument, event = 0, note = 1, tine = 12)
        }
        // A single note taken out leaves a pause.
        val removed = replaced.withNoteChanged(loaded.instrument, event = 1, note = 0, tine = null)
        assertEquals(loaded.song.events.size - 1, removed.events.size)
        // The saved file reads back as the same song.
        val reread = parseSong(removed.toJson(), catalog)
        assertEquals(removed, reread.song)
        assertEquals("(6, 1 5) - - - 5 - 5 - | 6 - 6 - 5 - - - | 4 4 3 - 21 - 6, - | 2’ - - - - - - -\n", tabText(digits(reread)))
    }

    @Test
    fun notesAreAddedInPauses() {
        val loaded = parseSong(example(), catalog)
        // A low A in the first dash lasts until the next note.
        val first = loaded.song.withNoteAdded(loaded.instrument, beat = 0.5, tine = 11)
        assertEquals(SongEvent(0.5, 0.5, listOf(SongNote(11, 57))), first.events[1])
        // After the last note it lasts until the end of the song, which stays where it was.
        val last = first.withNoteAdded(loaded.instrument, beat = 14.0, tine = 11)
        assertEquals(loaded.song.endBeat, last.endBeat, 1e-9)
        val reread = parseSong(last.toJson(), catalog)
        assertEquals(last, reread.song)
        assertEquals("(1 3 5) 6, 1 - 5 - 5 - | 6 - 6 - 5 - - - | 4 4 3 - 21 - 6, - | 2’ - - - 6, - - -\n", tabText(digits(reread)))
    }

    @Test
    fun tempoMapConvertsBeatsToSeconds() {
        val map = TempoMap(listOf(TempoChange(0.0, 60.0), TempoChange(4.0, 120.0)))
        assertEquals(4.0, map.secondsAt(4.0), 1e-9)
        assertEquals(5.0, map.secondsAt(6.0), 1e-9)
        assertEquals(120.0, map.bpmAt(5.0), 1e-9)
    }
}
