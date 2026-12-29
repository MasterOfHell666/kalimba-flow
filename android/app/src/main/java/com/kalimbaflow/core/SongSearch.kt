package com.kalimbaflow.core

import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import java.net.URLEncoder

// Looking for a song on the internet: Google's AI Mode is asked for its tab as a song file
// (SONG_FORMAT.md). It answers with a draft: the notes are often right, the rhythm mostly isn't.
// The same request as the web version's core/song-search.js.

private fun prompt(lang: String, name: String, format: String, tines: String): String = if (lang == "ru") {
    "Найди табы песни «$name» для калимбы (мелодия, до мажор) и сконвертируй их в JSON. " +
        "Ответь одним блоком кода с JSON, без пояснений. Формат:\n$format\n" +
        "beat — начало ноты в четвертях от начала песни, duration — длительность в четвертях, beat строго возрастает. " +
        "Ноты бери только из списка «нота=tine/pitch»: $tines"
} else {
    "Find the tabs of the song “$name” for kalimba (melody, C major) and convert them to JSON. " +
        "Answer with a single code block of JSON, without explanations. Format:\n$format\n" +
        "beat is the start of a note in quarter notes from the start of the song, duration is its length in quarter notes, beat strictly increases. " +
        "Use only the notes of this list, “note=tine/pitch”: $tines"
}

/** The address that opens Google's AI Mode with the request for the song [name] on [instrument]. */
fun songSearchUrl(name: String, instrument: Instrument, lang: String): String {
    val middleC = instrument.tines.first { it.pitch == 60 }
    val format = buildJsonObject {
        put("format", SONG_FORMAT)
        put("version", SONG_VERSION)
        // Marked, so the draft doesn't replace the user's own song with the same title.
        put("title", "$name (${if (lang == "ru") "ИИ" else "AI"})")
        put("instrument", instrument.id)
        put("tuning", instrument.tuningId)
        // Not [4, 4]: Google takes numbers in brackets for links to its sources and cuts them out of the answer.
        put("timeSignature", "4/4")
        putJsonArray("tempo") { addJsonObject { put("beat", 0); put("bpm", 100) } }
        putJsonArray("events") {
            addJsonObject {
                put("beat", 0)
                put("duration", 1)
                putJsonArray("notes") { addJsonObject { put("tine", middleC.index); put("pitch", middleC.pitch) } }
            }
        }
    }.toString()
    val tines = instrument.tines.joinToString(" ") { "${it.letter}${it.octave}=${it.index}/${it.pitch}" }
    return "https://www.google.com/search?udm=50&q=" + URLEncoder.encode(prompt(lang, name, format, tines), "UTF-8")
}

private val TIME_SIGNATURE = Regex("""("timeSignature"\s*:\s*)"(\d+)/(\d+)"""")

/** The AI's answer as the text of a song file: the time signature back from "4/4" to [4, 4]. */
fun songFromAnswer(text: String): String = TIME_SIGNATURE.replaceFirst(text, "$1[$2, $3]")
