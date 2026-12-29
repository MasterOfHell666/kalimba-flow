package com.kalimbaflow.core

import kotlin.math.ceil
import kotlin.math.floor

// The tab notation of SONG_FORMAT.md, section 7; the same as the web version's core/tab.js,
// so the app and the converter's .txt show the same text.

/** [NONE] hides labels on falling notes; a tab can't do without them and shows digits. */
enum class LabelMode { DIGITS, LETTERS, SOLFEGE, NONE }

private val SOLFEGE_RU = listOf("До", "Ре", "Ми", "Фа", "Соль", "Ля", "Си")
private val SOLFEGE_EN = listOf("Do", "Re", "Mi", "Fa", "Sol", "La", "Si")
const val OCTAVE_UP = "’"
const val OCTAVE_DOWN = ","

/** Octaves above (positive) or below (negative) the middle octave, which is written without a mark. */
fun octaveShift(tine: Tine, middleOctave: Int): Int = tine.octave - middleOctave

fun tineLabel(tine: Tine, mode: LabelMode, lang: String, middleOctave: Int): String {
    val name = when (mode) {
        LabelMode.DIGITS, LabelMode.NONE -> tine.degree.toString()
        LabelMode.LETTERS -> tine.letter.toString()
        LabelMode.SOLFEGE -> (if (lang == "ru") SOLFEGE_RU else SOLFEGE_EN)[tine.degree - 1]
    }
    val shift = octaveShift(tine, middleOctave)
    return name + if (shift > 0) OCTAVE_UP.repeat(shift) else OCTAVE_DOWN.repeat(-shift)
}

/**
 * A note (or chord) or a dash of the tab.
 * [event] indexes song.events for notes and is -1 for dashes; [beat] is where the item starts,
 * so dashes are highlighted during playback too. [joinNext]: the next note is closer than an eighth,
 * no space between them. [originalBeat] is where the item is in the song's file: [beat] moves when
 * pauses are cut, it doesn't.
 */
data class TabItem(
    val event: Int,
    val text: String,
    val beat: Double,
    val joinNext: Boolean = false,
    val originalBeat: Double = beat,
) {
    val isNote: Boolean get() = event >= 0
}

private const val EPS = 1e-6

/** Eighth-note slot of a beat: the tab is a row of eighths. */
private fun slotOf(beat: Double): Int = floor(beat * 2 + EPS).toInt()

/** The tab as measures, each a list of notes and dashes. */
fun buildTab(song: Song, instrument: Instrument, label: (Tine) -> String): List<List<TabItem>> {
    val events = song.events
    if (events.isEmpty()) return emptyList()
    val measureBeats = song.measureBeats
    val firstMeasure = floor(events[0].beat / measureBeats + EPS).toInt()
    val measures = mutableListOf<MutableList<TabItem>>()

    fun put(item: TabItem) {
        val index = floor(item.beat / measureBeats + EPS).toInt() - firstMeasure
        while (measures.size <= index) measures.add(mutableListOf())
        measures[index].add(item)
    }

    /** A dash for every empty eighth between two slots. */
    fun dashes(afterSlot: Int, beforeSlot: Int) {
        for (slot in afterSlot + 1 until beforeSlot) put(TabItem(-1, "-", slot / 2.0))
    }

    val slots = events.map { slotOf(it.beat) }
    dashes(slotOf(firstMeasure * measureBeats) - 1, slots[0])
    events.forEachIndexed { i, event ->
        val labels = event.notes.map { label(instrument.tines[it.tine]) }
        val text = labels.singleOrNull() ?: labels.joinToString(" ", "(", ")")
        val last = i == events.lastIndex
        put(TabItem(i, text, event.beat, joinNext = !last && slots[i + 1] == slots[i]))
        if (!last) {
            dashes(slots[i], slots[i + 1])
        } else {
            dashes(slots[i], ceil(event.end * 2 - EPS).toInt())
        }
    }
    return measures
}

fun tabText(measures: List<List<TabItem>>, measuresPerLine: Int = 4): String {
    val rendered = measures.map { measure ->
        buildString {
            measure.forEach { item ->
                append(item.text)
                if (!item.joinNext) append(' ')
            }
        }.trim().ifEmpty { "-" }
    }
    return rendered.chunked(measuresPerLine).joinToString("\n") { it.joinToString(" | ") } + "\n"
}
