package com.kalimbaflow.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

const val LETTERS = "CDEFGAB"
private val LETTER_PITCH_CLASS = intArrayOf(0, 2, 4, 5, 7, 9, 11)

/** A tine of a concrete kalimba in a concrete tuning. Letter and octave are engraved: they stay after retuning. */
data class Tine(val index: Int, val letter: Char, val octave: Int, val pitch: Int) {
    /** Engraved digit 1-7 (C = 1). */
    val degree: Int get() = LETTERS.indexOf(letter) + 1
}

class Instrument(val id: String, val tuningId: String, val tines: List<Tine>)

@Serializable
data class LocalizedName(val ru: String, val en: String) {
    fun get(lang: String): String = if (lang == "ru") ru else en
}

@Serializable
data class InstrumentDef(val id: String, val name: LocalizedName, val tines: List<String>)

@Serializable
data class TuningDef(val id: String, val name: LocalizedName, val shifts: Map<String, Int> = emptyMap())

/** Kalimba profiles and tunings from the shared instruments.json. */
@Serializable
data class Catalog(
    val version: Int,
    val defaultInstrument: String,
    val defaultTuning: String,
    val labelMiddleOctave: Int,
    val instruments: List<InstrumentDef>,
    val tunings: List<TuningDef>,
) {
    fun instrumentDef(id: String): InstrumentDef? = instruments.find { it.id == id }

    fun tuningDef(id: String): TuningDef? = tunings.find { it.id == id }

    /** The instrument in the tuning, or null when the catalog has no such instrument or tuning. */
    fun build(instrumentId: String, tuningId: String): Instrument? {
        val profile = instrumentDef(instrumentId) ?: return null
        val tuning = tuningDef(tuningId) ?: return null
        val tines = profile.tines.mapIndexed { index, name ->
            val letter = name[0]
            val octave = name.substring(1).toInt()
            val shift = tuning.shifts[letter.toString()] ?: 0
            Tine(index, letter, octave, midiPitch(letter, octave) + shift)
        }
        return Instrument(instrumentId, tuningId, tines)
    }

    companion object {
        private val json = Json { ignoreUnknownKeys = true }

        fun parse(text: String): Catalog = json.decodeFromString(serializer(), text)
    }
}

/** MIDI pitch of a natural note: ('C', 4) -> 60. */
fun midiPitch(letter: Char, octave: Int): Int = (octave + 1) * 12 + LETTER_PITCH_CLASS[LETTERS.indexOf(letter)]
