package com.kalimbaflow.audio

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.sin
import kotlin.random.Random

/** Ready-to-mix mono sounds: one per pitch, plus the metronome's click and its accented click. */
interface ToneBank {
    val sampleRate: Int

    fun tone(pitch: Int): FloatArray

    val click: FloatArray

    /** The first beat of a measure: higher and louder. */
    val accent: FloatArray
}

/**
 * The kalimba is synthesised until real tine samples are recorded (REQUIREMENTS.md, section 11);
 * the recipe is the converter's web/audio.js, so both sound alike. A sample-based bank will replace
 * this class without changes to the engine.
 */
class SynthToneBank(override val sampleRate: Int) : ToneBank {
    private val tones = HashMap<Int, FloatArray>()

    /** Renders the tones ahead, off the audio thread: a tone takes a few milliseconds. */
    fun prepare(pitches: Collection<Int>) {
        pitches.forEach { tone(it) }
    }

    @Synchronized
    override fun tone(pitch: Int): FloatArray = tones.getOrPut(pitch) { renderKalimba(pitch) }

    override val click: FloatArray by lazy { renderClick(CLICK_HZ, 0.35) }

    override val accent: FloatArray by lazy { renderClick(ACCENT_HZ, 0.5) }

    private fun renderKalimba(pitch: Int, velocity: Double = 0.8): FloatArray {
        val f = 440.0 * 2.0.pow((pitch - 69) / 12.0)
        val decay = (3.2 - (pitch - 53) * 0.05).coerceIn(0.9, 3.2)
        val out = FloatArray(((decay + 0.1) * sampleRate).toInt())
        val sr = sampleRate.toDouble()

        addDecayingSine(out, f, 0.55 * velocity, 0.003, decay)
        // A tine is a cantilever: its first overtone sits near 6.27x the fundamental and dies fast.
        if (f * 6.27 < 16000) addDecayingSine(out, f * 6.27, 0.12 * velocity, 0.002, 0.25)

        // The pluck: a short band-passed noise burst around 3 kHz.
        val clickEnv = envelope(0.05 * velocity, 0.001, 0.02)
        val band = BandPass(3000.0, 1.0, sr)
        val noise = Random(pitch)
        val clickLength = minOf(out.size, (0.03 * sr).toInt())
        for (i in 0 until clickLength) {
            out[i] += (band.process(noise.nextDouble() * 2 - 1) * clickEnv(i / sr)).toFloat()
        }
        return out
    }

    /**
     * A short beep high above the tines, starting softly: an abrupt start would sound in every
     * band of the note recognition for a moment.
     */
    private fun renderClick(frequency: Double, peak: Double): FloatArray {
        val sr = sampleRate.toDouble()
        val out = FloatArray((0.06 * sr).toInt())
        for (i in out.indices) {
            val t = i / sr
            val attack = if (t < CLICK_ATTACK) 0.5 - 0.5 * cos(PI * t / CLICK_ATTACK) else 1.0
            out[i] = (peak * sin(2 * PI * frequency * t) * attack * exp(-t / 0.012)).toFloat()
        }
        return out
    }

    private companion object {
        const val CLICK_HZ = 3000.0
        const val ACCENT_HZ = 3600.0
        const val CLICK_ATTACK = 0.003
    }

    /** A sine under [envelope]'s shape, computed incrementally instead of sin() and pow() per sample. */
    private fun addDecayingSine(out: FloatArray, f: Double, peak: Double, attack: Double, decay: Double) {
        val w = 2 * PI * f / sampleRate
        val k = 2 * cos(w)
        var y1 = sin(-w) // sine recurrence: sin(n w) = 2 cos(w) sin((n-1) w) - sin((n-2) w)
        var y2 = sin(-2 * w)
        val attackN = maxOf(1, (attack * sampleRate).toInt())
        val decayN = maxOf(1, (decay * sampleRate).toInt())
        val ratio = (0.0001 / peak).pow(1.0 / decayN)
        var env = peak
        for (i in out.indices) {
            val y = k * y1 - y2
            y2 = y1
            y1 = y
            val e = when {
                i < attackN -> peak * i / attackN
                i < attackN + decayN -> env.also { env *= ratio }
                else -> 0.0001
            }
            out[i] += (y * e).toFloat()
        }
    }

    /**
     * Web Audio's envelope from audio.js, used for the short pluck noise: a linear rise to [peak]
     * over [attack] seconds, then an exponential fall to 0.0001 over [decay] seconds.
     */
    private fun envelope(peak: Double, attack: Double, decay: Double): (Double) -> Double = { t ->
        when {
            t < attack -> peak * t / attack
            t < attack + decay -> peak * (0.0001 / peak).pow((t - attack) / decay)
            else -> 0.0001
        }
    }

    /** RBJ band-pass with 0 dB peak gain, as Web Audio's BiquadFilterNode "bandpass". */
    private class BandPass(frequency: Double, q: Double, sampleRate: Double) {
        private val b0: Double
        private val b2: Double
        private val a1: Double
        private val a2: Double
        private var x1 = 0.0
        private var x2 = 0.0
        private var y1 = 0.0
        private var y2 = 0.0

        init {
            val w0 = 2 * PI * frequency / sampleRate
            val alpha = sin(w0) / (2 * q)
            val a0 = 1 + alpha
            b0 = alpha / a0
            b2 = -alpha / a0
            a1 = -2 * cos(w0) / a0
            a2 = (1 - alpha) / a0
        }

        fun process(x: Double): Double {
            val y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2
            x2 = x1
            x1 = x
            y2 = y1
            y1 = y
            return y
        }
    }
}
