package com.kalimbaflow.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull

// The kalimba-flow-song format, version 1: shared/SONG_FORMAT.md.

const val SONG_FORMAT = "kalimba-flow-song"
const val SONG_VERSION = 1

@Serializable
data class SongNote(val tine: Int, val pitch: Int, val status: String? = null)

@Serializable
data class SongEvent(val beat: Double, val duration: Double, val notes: List<SongNote>) {
    val end: Double get() = beat + duration
}

@Serializable
data class TempoChange(val beat: Double, val bpm: Double)

@Serializable
data class SongSource(
    val type: String? = null,
    val file: String? = null,
    val transpose: Int? = null,
    val url: String? = null,
    val notes: String? = null,
)

@Serializable
data class Song(
    val format: String,
    val version: Int,
    val title: String,
    val artist: String? = null,
    val instrument: String,
    val tuning: String,
    val timeSignature: List<Int>,
    val tempo: List<TempoChange>,
    val events: List<SongEvent>,
    val source: SongSource? = null,
) {
    /** Measure length in beats (quarter notes): 4/4 -> 4, 3/4 -> 3, 6/8 -> 3. */
    val measureBeats: Double get() = timeSignature[0] * 4.0 / timeSignature[1]

    val endBeat: Double get() = events.maxOfOrNull { it.end } ?: 0.0
}

class LoadedSong(val song: Song, val instrument: Instrument) {
    val tempoMap = TempoMap(song.tempo)
}

/** A song on some kalimba, and how many of its notes that kalimba has no tine for. */
class FittedSong(val loaded: LoadedSong, val missing: Int)

/**
 * The song on another kalimba, in the same tuning. With any notes missing there the song stays on
 * its own kalimba, whole.
 */
fun LoadedSong.onInstrument(instrumentId: String, catalog: Catalog): FittedSong {
    if (song.instrument == instrumentId) return FittedSong(this, 0)
    val target = requireNotNull(catalog.build(instrumentId, song.tuning)) { "unknown instrument: $instrumentId" }
    val tineByPitch = target.tines.associate { it.pitch to it.index }
    val missing = song.events.sumOf { e -> e.notes.count { it.pitch !in tineByPitch } }
    if (missing > 0) return FittedSong(this, missing)
    val events = song.events.map { e -> e.copy(notes = e.notes.map { it.copy(tine = tineByPitch.getValue(it.pitch)) }) }
    return FittedSong(LoadedSong(song.copy(instrument = instrumentId, events = events), target), 0)
}

class SongFormatException(message: String, cause: Throwable? = null) : Exception(message, cause)

private val NOTE_STATUSES = setOf("exact", "octave", "replaced")
private val SOURCE_TYPES = setOf("midi", "manual")
private val DENOMINATORS = setOf(1, 2, 4, 8, 16, 32)

/** Parses a song file and checks the rules of SONG_FORMAT.md. */
fun parseSong(text: String, catalog: Catalog): LoadedSong {
    val root = try {
        Json.parseToJsonElement(text) as? JsonObject
    } catch (e: IllegalArgumentException) {
        throw SongFormatException("not a JSON file", e)
    } ?: throw SongFormatException("not a JSON object")

    // Format and version first: a newer file must be refused with a clear reason, not a field error.
    if ((root["format"] as? JsonPrimitive)?.contentOrNull != SONG_FORMAT) {
        throw SongFormatException("not a Kalimba Flow song: \"format\" is not \"$SONG_FORMAT\"")
    }
    val version = (root["version"] as? JsonPrimitive)?.intOrNull
    if (version != SONG_VERSION) {
        throw SongFormatException("format version $version is not supported, this app reads version $SONG_VERSION")
    }

    // The default Json refuses unknown fields, as the schema does.
    val song = try {
        Json.decodeFromJsonElement(Song.serializer(), root)
    } catch (e: IllegalArgumentException) {
        throw SongFormatException(e.message ?: "invalid song", e)
    }
    val instrument = catalog.build(song.instrument, song.tuning)
        ?: throw SongFormatException("unknown instrument or tuning: ${song.instrument}, ${song.tuning}")
    validate(song, instrument)
    return LoadedSong(song, instrument)
}

private fun validate(song: Song, instrument: Instrument) {
    fun fail(message: String): Nothing = throw SongFormatException(message)

    val ts = song.timeSignature
    if (ts.size != 2 || ts[0] < 1 || ts[1] !in DENOMINATORS) fail("timeSignature: $ts is not a valid time signature")
    song.source?.type?.let { if (it !in SOURCE_TYPES) fail("source/type: unknown type \"$it\"") }

    if (song.tempo.isEmpty()) fail("tempo: at least one tempo is required")
    if (song.tempo[0].beat != 0.0) fail("tempo/0: the first tempo must be at beat 0")
    song.tempo.forEachIndexed { i, t ->
        if (t.bpm <= 0) fail("tempo/$i: bpm must be positive")
        if (i > 0 && t.beat <= song.tempo[i - 1].beat) fail("tempo: beats must be strictly increasing")
    }

    song.events.forEachIndexed { i, event ->
        if (event.beat < 0) fail("events/$i: beat must not be negative")
        if (event.duration <= 0) fail("events/$i: duration must be positive")
        if (event.notes.isEmpty()) fail("events/$i: an event needs at least one note")
        if (i > 0 && event.beat <= song.events[i - 1].beat) {
            fail("events/$i: beat ${event.beat} must be greater than the previous event's")
        }
        if (event.notes.map { it.tine }.toSet().size != event.notes.size) fail("events/$i: a tine appears twice")
        if (event.notes.zipWithNext().any { (a, b) -> b.pitch < a.pitch }) {
            fail("events/$i: notes must be sorted by pitch, low to high")
        }
        event.notes.forEachIndexed { j, note ->
            val tine = instrument.tines.getOrNull(note.tine) ?: fail("events/$i/notes/$j: ${instrument.id} has no tine ${note.tine}")
            if (tine.pitch != note.pitch) {
                fail("events/$i/notes/$j: tine ${note.tine} sounds ${tine.pitch} in ${instrument.tuningId}, not ${note.pitch}")
            }
            note.status?.let { if (it !in NOTE_STATUSES) fail("events/$i/notes/$j: unknown status \"$it\"") }
        }
    }
}

/**
 * The song with note [note] of event [event] moved to [tine], or taken out when [tine] is null;
 * an event left without notes is taken out too, its time becomes a pause. A moved note loses its
 * converter status: it is written by hand now.
 */
fun Song.withNoteChanged(instrument: Instrument, event: Int, note: Int, tine: Int?): Song {
    val old = events[event]
    val notes = old.notes.toMutableList()
    if (tine == null) {
        notes.removeAt(note)
    } else {
        require(notes.withIndex().none { (j, n) -> j != note && n.tine == tine }) { "tine $tine is in the chord already" }
        notes[note] = SongNote(tine, instrument.tines[tine].pitch)
    }
    val newEvents = events.toMutableList()
    if (notes.isEmpty()) newEvents.removeAt(event) else newEvents[event] = old.copy(notes = notes.sortedBy { it.pitch })
    return copy(events = newEvents)
}

/**
 * The song with a note of [tine] added at [beat], where the tab has a pause. It lasts until the
 * next note; after the last one, until the end of the song, at least an eighth.
 */
fun Song.withNoteAdded(instrument: Instrument, beat: Double, tine: Int): Song {
    val at = events.count { it.beat < beat }
    val end = events.getOrNull(at)?.beat ?: maxOf(endBeat, beat + 0.5)
    val newEvents = events.toMutableList()
    newEvents.add(at, SongEvent(beat, end - beat, listOf(SongNote(tine, instrument.tines[tine].pitch))))
    return copy(events = newEvents)
}

private val writer = Json { prettyPrint = true }

/** The song as a file of SONG_FORMAT.md; fields left at their defaults are not written. */
fun Song.toJson(): String = writer.encodeToString(Song.serializer(), this)
