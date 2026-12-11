package com.kalimbaflow.audio

import com.kalimbaflow.core.Catalog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.math.abs
import kotlin.random.Random

/**
 * The detector on the synthesised kalimba: a finger on a ringing tine damps its old sound during
 * the 20 ms before plucking it again; the "microphone" adds a little noise.
 */
class PluckDetectorTest {
    private val catalog = Catalog.parse(File("../../shared/instruments.json").readText())
    private val kalimba = catalog.build("kalimba-21", "c-major")!!
    private val pitches = kalimba.tines.map { it.pitch }
    private var rate = 16000
    private val bank get() = banks.getOrPut(rate) { SynthToneBank(rate) }
    private val banks = HashMap<Int, SynthToneBank>()

    private fun tine(name: String) = kalimba.tines.indexOfFirst { "${it.letter}${it.octave}" == name }

    /** A pluck of [tine] at [seconds], [gain] times the synthesised tone. */
    private data class Pluck(val tine: Int, val seconds: Double, val gain: Float = 0.3f)

    private fun record(plucks: List<Pluck>, seconds: Double, noise: Float = 0.001f, clicks: List<Double> = emptyList()): FloatArray {
        val out = FloatArray((seconds * rate).toInt())
        val random = Random(1)
        for (i in out.indices) out[i] = (random.nextFloat() * 2 - 1) * noise
        val sorted = plucks.sortedBy { it.seconds }
        for ((k, p) in sorted.withIndex()) {
            val start = (p.seconds * rate).toInt()
            // Until the finger damps it to pluck it again.
            val damp = sorted.drop(k + 1).firstOrNull { it.tine == p.tine }?.let { ((it.seconds - DAMPING) * rate).toInt() } ?: Int.MAX_VALUE
            val tone = bank.tone(pitches[p.tine])
            for (j in tone.indices) {
                val i = start + j
                if (i >= out.size) break
                val fade = if (i < damp) 1f else (1 - (i - damp) / (DAMPING * rate).toFloat()).coerceAtLeast(0f)
                if (fade == 0f) break
                out[i] += tone[j] * p.gain * fade
            }
        }
        for (c in clicks) {
            val start = (c * rate).toInt()
            bank.click.forEachIndexed { j, s -> if (start + j < out.size) out[start + j] += s * 0.5f }
        }
        return out
    }

    private fun detect(signal: FloatArray, sensitivity: Float = 0.5f): List<HeardTine> {
        val detector = PluckDetector(rate, pitches)
        detector.sensitivity = sensitivity
        val heard = ArrayList<HeardTine>()
        var i = 0
        while (i < signal.size) {
            val n = minOf(BLOCK, signal.size - i)
            heard += detector.process(signal.copyOfRange(i, i + n))
            i += n
        }
        return heard
    }

    /** Besides the plucked tine, only tines where its overtones fall are heard, and not as sure. */
    private fun assertOnlyOvertones(plucked: Int, heard: List<HeardTine>) {
        val f = pitches[plucked]
        for (h in heard) {
            if (h.tine == plucked) continue
            assertTrue(describe(heard), !h.sure && pitches[h.tine] - f >= 12)
        }
    }

    private fun seconds(h: HeardTine) = h.frame.toDouble() / rate

    private fun describe(heard: List<HeardTine>) = heard.joinToString {
        val t = kalimba.tines[it.tine]
        "${t.letter}${t.octave}@${"%.3f".format(seconds(it))}${if (it.sure) "" else "?"}"
    }

    @Test
    fun everyTineAloneIsHeardOnTime() {
        for (t in kalimba.tines.indices) {
            val heard = detect(record(listOf(Pluck(t, 0.4)), 1.5))
            val sure = heard.filter { it.sure }
            assertEquals("tine $t: ${describe(heard)}", listOf(t), sure.map { it.tine })
            assertEquals("tine $t: ${describe(heard)}", 0.4, seconds(sure[0]), 0.015)
            assertOnlyOvertones(t, heard)
        }
    }

    @Test
    fun melodyOverRingingNotes() {
        val names = listOf("C4", "D4", "E4", "F4", "G4", "E4", "C4", "A3", "F3", "C5", "E6", "D6")
        val plucks = names.mapIndexed { i, n -> Pluck(tine(n), 0.3 + i * 0.25) }
        val heard = detect(record(plucks, 4.0)).filter { it.sure }
        assertEquals(describe(heard), plucks.map { it.tine }, heard.map { it.tine })
        heard.zip(plucks).forEach { (h, p) -> assertEquals(describe(heard), p.seconds, seconds(h), 0.02) }
    }

    @Test
    fun strummedChord() {
        val chord = listOf("C4", "E4", "G4", "C5").map(::tine)
        val heard = detect(record(chord.mapIndexed { i, t -> Pluck(t, 0.4 + i * 0.015) }, 1.5))
        assertEquals(describe(heard), chord.toSet(), heard.map { it.tine }.toSet())
        assertTrue(describe(heard), heard.filter { it.tine != tine("C5") }.all { it.sure })
    }

    @Test
    fun deviceRate() {
        rate = 48000
        val names = listOf("F3", "C4", "E4", "A4", "D5", "E6")
        val plucks = names.mapIndexed { i, n -> Pluck(tine(n), 0.3 + i * 0.3) }
        val heard = detect(record(plucks, 2.5)).filter { it.sure }
        assertEquals(describe(heard), plucks.map { it.tine }, heard.map { it.tine })
        heard.zip(plucks).forEach { (h, p) -> assertEquals(describe(heard), p.seconds, seconds(h), 0.015) }
    }

    @Test
    fun ringingTinePluckedAgain() {
        val c4 = tine("C4")
        val heard = detect(record(listOf(Pluck(c4, 0.3), Pluck(c4, 0.6), Pluck(c4, 0.9)), 2.0))
        assertEquals(describe(heard), listOf(c4, c4, c4), heard.map { it.tine })
    }

    @Test
    fun chord() {
        val chord = listOf("C4", "E4", "G4").map(::tine)
        val heard = detect(record(chord.map { Pluck(it, 0.4) }, 1.5))
        assertEquals(describe(heard), chord.toSet(), heard.filter { it.sure }.map { it.tine }.toSet())
        assertEquals(describe(heard), 3, heard.size)
    }

    @Test
    fun octaveChordHearsTheUpperTineToo() {
        val c4 = tine("C4")
        val c5 = tine("C5")
        val heard = detect(record(listOf(Pluck(c4, 0.4), Pluck(c5, 0.4)), 1.5))
        assertEquals(describe(heard), setOf(c4, c5), heard.map { it.tine }.toSet())
    }

    @Test
    fun loudPluckDoesNotSoundItsNeighbors() {
        for (name in listOf("C4", "B3", "F3", "E4", "E6")) {
            val heard = detect(record(listOf(Pluck(tine(name), 0.4, gain = 0.9f)), 1.5))
            assertEquals("$name: ${describe(heard)}", listOf(tine(name)), heard.filter { it.sure }.map { it.tine })
            assertOnlyOvertones(tine(name), heard)
        }
    }

    @Test
    fun noiseAndMetronomeAreNotPlucks() {
        val heard = detect(record(emptyList(), 3.0, noise = 0.003f, clicks = listOf(0.5, 1.0, 1.5, 2.0, 2.5)), sensitivity = 1f)
        assertEquals(describe(heard), emptyList<Int>(), heard.map { it.tine })
    }

    @Test
    fun sensitivityDecidesOnSoftPlucks() {
        val soft = listOf(Pluck(tine("G4"), 0.4, gain = 0.004f))
        assertTrue(detect(record(soft, 1.5, noise = 0.0002f), sensitivity = 1f).any { it.sure })
        assertTrue(detect(record(soft, 1.5, noise = 0.0002f), sensitivity = 0f).none { it.sure })
    }

    @Test
    fun timeIsCountedFromTheFirstSample() {
        val heard = detect(record(listOf(Pluck(tine("A4"), 2.5)), 3.5))
        assertTrue(describe(heard), heard.size == 1 && abs(seconds(heard[0]) - 2.5) < 0.015)
    }

    private companion object {
                const val BLOCK = 512
        const val DAMPING = 0.02
    }
}
