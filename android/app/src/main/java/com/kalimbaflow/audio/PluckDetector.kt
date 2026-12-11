package com.kalimbaflow.audio

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/** A tine heard starting to sound. */
class HeardTine(
    val tine: Int,
    /** The input frame where its sound began. */
    val frame: Long,
    /** How loud it was plucked, in input amplitude: comparable between tines. */
    val amplitude: Float,
    /**
     * False for a pluck too soft to be taken on its own, or one that may be an overtone of a lower
     * tine: such a tine counts only where the song expects it.
     */
    val sure: Boolean,
)

/**
 * Finds plucked tines in microphone input (REQUIREMENTS.md, section 12). The tines' pitches are
 * known, so instead of guessing an arbitrary pitch every tine's frequency is followed by a band
 * filter of its own, as narrow as its nearest neighbor in pitch requires; a pluck is a fast rise of
 * a band's level above what it was before. A ringing or decaying tine doesn't count again.
 *
 * The start of a sound reaches every band for a moment, and a pluck keeps leaking into the bands
 * close to it: a rise is dropped when the plucks around it explain it. How much a pluck of one tine
 * shows in the band of another, moment by moment after it begins, is worked out in advance by
 * running the filters on a pure tone. A rise that may be an overtone of a lower tine is reported
 * as not sure.
 *
 * Input goes through [process] in blocks of any size; the bands are measured once per millisecond.
 */
class PluckDetector(sampleRate: Int, pitches: List<Int>) {
    /** 0..1: the higher, the softer a pluck is heard. */
    @Volatile
    var sensitivity = 0.5f

    private val count = pitches.size
    private val hop = max(1, sampleRate / 1000)
    private val pitch = pitches.toIntArray()
    private val freq = DoubleArray(count) { 440.0 * 2.0.pow((pitches[it] - 69) / 12.0) }

    /** One-pole low-pass coefficient per tine, applied twice: the band around the tine's frequency. */
    private val coef = DoubleArray(count) { t ->
        val gap = (0 until count).filter { pitch[it] != pitch[t] }.minOfOrNull { abs(freq[it] - freq[t]) } ?: 100.0
        val cutoff = (GAP_SHARE * gap).coerceIn(MIN_CUTOFF, MAX_CUTOFF)
        exp(-2 * PI * cutoff / sampleRate)
    }

    /** The band filter's time constant in hops. */
    private val tauHops = DoubleArray(count) { t -> -1000.0 / (sampleRate * ln(coef[t])) }

    /** Hops a rise is measured over: about the band filter's rise time. */
    private val lookback = IntArray(count) { t -> (RISE_TAUS * tauHops[t]).roundToInt().coerceIn(MIN_LOOKBACK, MAX_LOOKBACK) }

    private val bands = Array(count) { Band(freq[it], coef[it], sampleRate) }

    /**
     * response[c][u][h]: the level in the band of tine c, h hops after a tone of tine u with
     * amplitude 1 began. response[t][t] is how a band rises on its own tine.
     */
    private val response = Array(count) { c ->
        Array(count) { u ->
            val band = Band(freq[c], coef[c], sampleRate)
            val w = 2 * PI * freq[u] / sampleRate
            val block = FloatArray(hop)
            var n = 0
            FloatArray(RESPONSE_HOPS) {
                for (k in 0 until hop) block[k] = sin(w * n++).toFloat()
                band.filter(block)
                band.level
            }
        }
    }

    /**
     * leakBound[c][u][h]: the most a tone of tine u leaks into the band of c around h hops after it
     * began. A leak swings with the difference of the frequencies, and a real tone doesn't follow
     * the pure one exactly: the highest of the nearby moments is taken.
     */
    private val leakBound = Array(count) { c ->
        Array(count) { u ->
            val r = response[c][u]
            FloatArray(RESPONSE_HOPS) { h ->
                var m = 0f
                for (k in max(0, h - LEAK_SPREAD)..min(RESPONSE_HOPS - 1, h + LEAK_SPREAD)) m = max(m, r[k])
                m
            }
        }
    }

    /** How much a ringing tone of tine u shows in the band of c once its start has passed. */
    private val steadyLeak = Array(count) { c -> FloatArray(count) { u -> if (u == c) 0f else response[c][u][RESPONSE_HOPS - 1] } }

    /** Each band's level per hop. */
    private val levels = Array(count) { FloatArray(HISTORY) }
    private val floor = FloatArray(count)

    /** Per hop, the energy of the input's second difference: the click of a finger on a tine, above the tones. */
    private val click = FloatArray(HISTORY)
    private var x1 = 0f
    private var x2 = 0f

    // After a pluck a tine waits for its level to peak; the next rise is measured from there.
    private val waiting = BooleanArray(count)
    private val peak = FloatArray(count)
    private val peakHop = LongArray(count)
    private val triggerHop = LongArray(count)
    private val armedFrom = LongArray(count)

    private class Candidate(val tine: Int, val hop: Long, val from: Long, val base: Float, val threshold: Float)

    /** A pluck found: [start] is the hop where it began. */
    private class Onset(val tine: Int, val start: Double, val amplitude: Float)

    private val candidates = ArrayList<Candidate>()
    private var clusterEnd = -1L
    private val recent = ArrayList<Onset>()

    private val block = FloatArray(hop)
    private var filled = 0
    private var hops = 0L

    /** Feeds [n] samples of [input]; returns the tines found to have been plucked, if any. */
    fun process(input: FloatArray, n: Int = input.size): List<HeardTine> {
        var found: MutableList<HeardTine>? = null
        var i = 0
        while (i < n) {
            val take = min(hop - filled, n - i)
            input.copyInto(block, filled, i, i + take)
            filled += take
            i += take
            if (filled == hop) {
                filled = 0
                analyzeHop()?.let { (found ?: ArrayList<HeardTine>().also { found = it }).addAll(it) }
            }
        }
        return found ?: emptyList()
    }

    private fun analyzeHop(): List<HeardTine>? {
        val now = hops++
        val at = slot(now)
        var energy = 0f
        for (x in block) {
            val d = x - 2 * x1 + x2
            energy += d * d
            x2 = x1
            x1 = x
        }
        click[at] = energy
        for (t in 0 until count) {
            bands[t].filter(block)
            levels[t][at] = bands[t].level
        }
        if (now < WARMUP) {
            for (t in 0 until count) floor[t] = max(floor[t], levels[t][at])
            return null
        }
        val softest = MIN_LEVEL * 10f.pow((0.5f - sensitivity) * 2)

        for (t in 0 until count) {
            val level = levels[t][at]
            // The noise floor: about the level exceeded a fifth of the time, not moved by plucks.
            if (level < floor[t]) {
                floor[t] *= FLOOR_DOWN
            } else if (level < floor[t] * SIGNAL) {
                floor[t] *= FLOOR_UP
            }
            if (waiting[t]) {
                // Rearmed once the level has peaked, or after a while for a pluck that kept rising.
                if (level > peak[t]) {
                    peak[t] = level
                    peakHop[t] = now
                } else if (now - triggerHop[t] >= MIN_REARM && level < peak[t] * PEAK_DROP || now - triggerHop[t] > MAX_WAIT) {
                    waiting[t] = false
                    armedFrom[t] = peakHop[t]
                }
                continue
            }
            val from = max(now - lookback[t], armedFrom[t])
            val base = lowest(levels[t], from, now)
            val threshold = max(max(REL_RISE * base, floor[t] * NOISE_MULT), softest)
            val rise = level - base
            // Leaks of other ringing tines beat in the band, going up and down by up to twice their sum.
            if (rise > WEAK * threshold && rise > LEAK_MARGIN * ringingLeak(t, at)) {
                if (candidates.isEmpty()) clusterEnd = now + CLUSTER
                candidates += Candidate(t, now, from, base, threshold)
                waiting[t] = true
                peak[t] = level
                peakHop[t] = now
                triggerHop[t] = now
            }
        }
        if (candidates.isEmpty() || now < clusterEnd) return null
        return judge(now).also { candidates.clear() }
    }

    /**
     * Decides on the rises of a closed cluster, measured now: the loudest pluck first (how loud,
     * from the rise and how far the band has risen by now), each against the plucks taken before it.
     * (Not the largest rise first: a finger damping a ringing tine to pluck it again holds back its
     * own band's rise, while the neighbors' bands catch the change at once.)
     */
    private fun judge(now: Long): List<HeardTine> {
        val at = slot(now)
        recent.removeAll { now - it.start >= RESPONSE_HOPS - 1 }
        class Rise(val c: Candidate, val rise: Float, val start: Double, val amplitude: Float)
        val rises = candidates.mapNotNull { c ->
            val rise = levels[c.tine][at] - c.base
            if (rise < WEAK * c.threshold) {
                rearm(c) // a flicker that didn't keep rising
                return@mapNotNull null
            }
            val start = onset(c, now)
            val shape = response[c.tine][c.tine][age(now, start)]
            Rise(c, rise, start, rise / max(shape, MIN_SHAPE))
        }.sortedByDescending { it.amplitude }

        val heard = ArrayList<HeardTine>()
        val fresh = FloatArray(count)
        for (r in rises) {
            val t = r.c.tine
            fresh.fill(0f)
            for (o in recent) if (o.tine != t) fresh[o.tine] = max(fresh[o.tine], o.amplitude * leakBound[t][o.tine][age(now, o.start)])
            var leak = 0.0
            for (u in 0 until count) leak += max(fresh[u], levels[u][at] * steadyLeak[t][u])
            if (r.rise < LEAK_MARGIN * leak) {
                rearm(r.c)
                continue
            }
            val overtone = recent.any { o ->
                pitch[o.tine] < pitch[t] && isOvertone(freq[t] / freq[o.tine]) && o.amplitude * OVERTONE_SHARE > r.amplitude
            }
            recent += Onset(t, r.start, r.amplitude)
            heard += HeardTine(t, startFrame(r.start, now), r.amplitude, sure = r.rise >= r.c.threshold && !overtone)
        }
        return heard
    }

    /**
     * A rise not taken may still be the start of a pluck that a neighbor's start hid: the tine
     * goes on measuring its rise from where it was.
     */
    private fun rearm(c: Candidate) {
        waiting[c.tine] = false
        armedFrom[c.tine] = c.from
    }

    /**
     * The hop where a sound began: the band's level rises fastest one time constant after a tone
     * starts. (The lowest point before the rise would do no better: the start of a neighbor's sound,
     * or a finger damping the tine, makes a dip before it.)
     */
    private fun onset(c: Candidate, now: Long): Double {
        val history = levels[c.tine]
        var steepest = c.hop
        var slope = -Float.MAX_VALUE
        for (h in c.from + 1..now) {
            val d = history[slot(h)] - history[slot(h - 1)]
            if (d > slope) {
                slope = d
                steepest = h
            }
        }
        return (steepest - tauHops[c.tine]).coerceIn(c.from.toDouble(), now.toDouble())
    }

    /**
     * The frame where a sound began: at the click of the pluck when there is one near the start
     * found from the band's level, which a ringing neighbor can shift by tens of milliseconds.
     */
    private fun startFrame(start: Double, now: Long): Long {
        var best = -1L
        val from = max(start.toLong() - CLICK_BEFORE, max(CLICK_REF.toLong(), hops - HISTORY + CLICK_REF))
        for (h in from..min(start.toLong() + CLICK_AFTER, now)) {
            var ref = 0f
            for (k in h - CLICK_REF until h - CLICK_GAP) ref += click[slot(k)]
            ref /= CLICK_REF - CLICK_GAP
            // The click nearest to that start: in a strummed chord every tine has its own.
            if (click[slot(h)] > CLICK_JUMP * max(ref, 1e-12f) && (best < 0 || abs(h - start) < abs(best - start))) best = h
        }
        return if (best >= 0) best * hop + hop / 2 else ((start + 1) * hop).toLong()
    }

    private fun age(now: Long, start: Double) = (now - start).roundToInt().coerceIn(0, RESPONSE_HOPS - 1)

    private fun slot(h: Long) = (h % HISTORY).toInt()

    private fun lowest(history: FloatArray, from: Long, to: Long): Float {
        var m = Float.MAX_VALUE
        for (h in max(from, max(0L, to - HISTORY + 1))..to) m = min(m, history[slot(h)])
        return m
    }

    /** The most the other tines ringing now can show in the band of [t]. */
    private fun ringingLeak(t: Int, at: Int): Float {
        var sum = 0f
        for (u in 0 until count) sum += levels[u][at] * steadyLeak[t][u]
        return sum
    }

    /** Whether a frequency ratio is an overtone of a tine: harmonics 2 to 4, or the tine's own bending mode near 6.3. */
    private fun isOvertone(ratio: Double): Boolean =
        (2..4).any { abs(ratio / it - 1) < 0.03 } || ratio in 5.8..6.8

    /**
     * One tine's band: the input shifted by the tine's frequency down to 0 Hz with a rotating
     * phasor, then low-passed twice. [level] is the amplitude of the tine's frequency.
     */
    private class Band(frequency: Double, private val a: Double, sampleRate: Int) {
        private val cw = cos(2 * PI * frequency / sampleRate)
        private val sw = sin(2 * PI * frequency / sampleRate)
        private var pr = 1.0
        private var pi = 0.0
        private var r1 = 0.0
        private var i1 = 0.0
        private var r2 = 0.0
        private var i2 = 0.0
        var level = 0f
            private set

        fun filter(block: FloatArray) {
            val b = 1 - a
            for (x in block) {
                r1 += b * (x * pr - r1)
                i1 += b * (x * pi - i1)
                r2 += b * (r1 - r2)
                i2 += b * (i1 - i2)
                // The phasor turns by -w: e^(-iw(k+1)) = e^(-iwk) * (cos w - i sin w).
                val nr = pr * cw + pi * sw
                pi = pi * cw - pr * sw
                pr = nr
            }
            // Rounding errors would slowly change the phasor's length.
            val norm = 1 / sqrt(pr * pr + pi * pi)
            pr *= norm
            pi *= norm
            // A sine of amplitude A shifted to 0 Hz is A/2.
            level = (2 * sqrt(r2 * r2 + i2 * i2)).toFloat()
        }
    }

    private companion object {
        const val HISTORY = 512 // hops of levels kept, about half a second
        const val RESPONSE_HOPS = 300

        /** A click is a hop with this many times the energy of the hops [CLICK_GAP] to [CLICK_REF] before it, */
        const val CLICK_JUMP = 4f
        const val CLICK_REF = 10
        const val CLICK_GAP = 2

        /** looked for this many hops before and after the start found from a band (after: a finger damps a ringing tine before plucking it). */
        const val CLICK_BEFORE = 40L
        const val CLICK_AFTER = 40L

        /** A band reaches this share of the distance to the nearest tine in pitch. */
        const val GAP_SHARE = 0.3
        const val MIN_CUTOFF = 4.0
        const val MAX_CUTOFF = 40.0

        /** A rise is measured over this many time constants of the band filter. */
        const val RISE_TAUS = 2.5
        const val MIN_LOOKBACK = 15
        const val MAX_LOOKBACK = 150

        /** Hops after the first rise during which other tines join the same pluck, e.g. a chord. */
        const val CLUSTER = 50L
        const val WARMUP = 100L
        const val MAX_WAIT = 300L

        /** A tine plucked is heard again no sooner than this many hops later. */
        const val MIN_REARM = 60L
        const val PEAK_DROP = 0.95f

        /** The noise floor moves up 4 dB a second, down 1 dB; a level this far above it is a signal and doesn't move it. */
        val FLOOR_UP = 10.0.pow(4.0 / 20 / 1000).toFloat()
        val FLOOR_DOWN = 10.0.pow(-1.0 / 20 / 1000).toFloat()
        const val SIGNAL = 3f

        /** A pluck rises this many times above the noise floor, */
        const val NOISE_MULT = 4f

        /** by this share of the level it rises from (a ringing tine plucked again), */
        const val REL_RISE = 0.5f

        /**
         * and by this much at the middle sensitivity, in input amplitude. The phone's own speaker at a
         * low volume, heard through its unprocessed microphone, comes in at about 0.002.
         */
        const val MIN_LEVEL = 0.0012f

        /** A rise this share of the threshold counts only where the song expects the tine. */
        const val WEAK = 0.5f

        /** A rise must be this many times what other tines can leak into its band. */
        const val LEAK_MARGIN = 2.5f
        const val LEAK_SPREAD = 12

        /** A rise may be an overtone when a lower tine was plucked more than twice as loud. */
        const val OVERTONE_SHARE = 0.5f

        /** A band's own rise is taken as at least this share when it estimates how loud the pluck was. */
        const val MIN_SHAPE = 0.1f
    }
}
