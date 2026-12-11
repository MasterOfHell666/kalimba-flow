package com.kalimbaflow.core

/** Converts song beats to seconds through the tempo changes (sorted, the first one at beat 0). */
class TempoMap(changes: List<TempoChange>) {
    private val beats = DoubleArray(changes.size) { changes[it].beat }
    private val bpms = DoubleArray(changes.size) { changes[it].bpm }
    private val seconds = DoubleArray(changes.size).also { s ->
        for (i in 1 until s.size) s[i] = s[i - 1] + (beats[i] - beats[i - 1]) * 60.0 / bpms[i - 1]
    }

    fun bpmAt(beat: Double): Double = bpms[segment(beat)]

    fun secondsAt(beat: Double): Double {
        val i = segment(beat)
        return seconds[i] + (beat - beats[i]) * 60.0 / bpms[i]
    }

    private fun segment(beat: Double): Int {
        var i = 0
        while (i + 1 < beats.size && beats[i + 1] <= beat) i++
        return i
    }
}
