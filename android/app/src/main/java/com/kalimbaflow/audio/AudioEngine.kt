package com.kalimbaflow.audio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTimestamp
import android.media.AudioTrack
import android.os.Process
import com.kalimbaflow.core.ClickGrid
import com.kalimbaflow.core.LoadedSong
import com.kalimbaflow.core.SongEvent
import com.kalimbaflow.core.TempoChange
import com.kalimbaflow.core.TempoMap
import kotlin.math.abs
import kotlin.math.sign
import kotlin.math.tanh

/**
 * Plays a song through one streaming AudioTrack. The song clock is the audio itself: notes start at
 * exact frames inside a block, and the position shown on screen is the frame the speaker is playing
 * now, so the highlight follows the sound rather than the render-ahead.
 *
 * Methods may be called from any thread; the state is guarded by [lock], which the audio thread
 * holds only while it renders one short block.
 */
class AudioEngine(private val bank: ToneBank) {
    private val sampleRate = bank.sampleRate
    private val lock = Any()

    private var events: List<SongEvent> = emptyList()
    private var tempo = TempoMap(listOf(TempoChange(0.0, 120.0)))
    private var endBeat = 0.0
    private var beat = 0.0
    private var next = 0
    private var playing = false
    private var tempoFactor = 1.0

    /** Loop over events [loopFirst]..[loopLast]; -1 when there is no loop. */
    private var loopFirst = -1
    private var loopLast = -1
    private var loopStartBeat = 0.0
    private var loopEndBeat = 0.0

    /** Silent beats before each repeat of the loop, so falling notes have time to come down. */
    private var loopGap = 0.0

    /** Where playing from the start begins: before beat 0 when notes must first fall into view. */
    private var startBeat = 0.0

    /**
     * Waiting mode (REQUIREMENTS.md, section 14): the song stops at each note until it is played,
     * that is until [release] lets it through. Events up to [releasedThrough] may pass.
     */
    private var waiting = false
    private var releasedThrough = -1

    /** Seeks so far, and the last one: its beat and the first frame written after it. */
    private var seeks = 0L
    private var seekBeat = 0.0
    private var seekFrame = 0L

    /** The song's notes are not played, the metronome is: while the microphone listens to the kalimba. */
    private var songMuted = false

    private var metronomeOn = false
    private var metronomeBpm = 80.0
    private var metronomeNextFrame = 0.0

    /** The metronome clicks on the song's beats ([clickBeats], accented [clickAccents]) rather than at [metronomeBpm]. */
    private var metronomeSync = false
    private var clickBeats = DoubleArray(0)
    private var clickAccents = BooleanArray(0)
    private var nextClick = 0

    private class Voice(val data: FloatArray, var pos: Int, val key: Int) {
        var fade = -1 // samples left of a fade-out, -1 = not fading
        var fadeAt = 0 // the sample of [data] where the fade-out starts: where the same tine is plucked again
    }

    private val voices = ArrayList<Voice>()

    // Song position at the start of each rendered block, to map the played frame back to a beat.
    private val markFrame = LongArray(MARKS)
    private val markBeat = DoubleArray(MARKS)
    private val markRate = DoubleArray(MARKS)
    private val markEnd = DoubleArray(MARKS) // where the block stopped: short of its end when the song waits for a note
    private var marks = 0L
    private var framesWritten = 0L

    private var track: AudioTrack? = null
    private var thread: Thread? = null

    @Volatile
    private var running = false

    fun start() {
        if (running) return
        val minBuffer = AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_FLOAT)
        val audioTrack = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build(),
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setSampleRate(sampleRate)
                    .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build(),
            )
            .setBufferSizeInBytes(maxOf(minBuffer, BLOCK * 4 * 4))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
            .build()
        audioTrack.play()
        track = audioTrack
        running = true
        thread = Thread({ renderLoop(audioTrack) }, "kalimba-audio").apply { start() }
    }

    fun release() {
        running = false
        thread?.join()
        thread = null
        track?.run {
            stop()
            release()
        }
        track = null
    }

    fun load(song: LoadedSong) = synchronized(lock) {
        events = song.song.events
        tempo = song.tempoMap
        endBeat = song.song.endBeat
        playing = false
        loopFirst = -1
        loopLast = -1
        voices.clear()
        seekLocked(0.0)
    }

    fun play() = synchronized(lock) {
        if (loopFirst < 0 && beat >= endBeat - EPS) seekLocked(startBeat)
        playing = true
        metronomeNextFrame = 0.0
    }

    fun pause() = synchronized(lock) { playing = false }

    fun seek(toBeat: Double) = synchronized(lock) { seekLocked(toBeat) }

    fun setTempoFactor(factor: Double) = synchronized(lock) { tempoFactor = factor }

    /**
     * Plays events [first]..[last] in a circle, with [gap] silent beats before each repeat.
     * The position stays where it is: switching modes keeps the place in the song.
     */
    fun setLoop(first: Int, last: Int, gap: Double) = synchronized(lock) {
        loopFirst = first
        loopLast = last
        loopStartBeat = events[first].beat
        loopEndBeat = (first..last).maxOf { events[it].end }
        loopGap = gap
    }

    fun setStartBeat(beat: Double) = synchronized(lock) { startBeat = beat }

    fun clearLoop() = synchronized(lock) {
        loopFirst = -1
        loopLast = -1
    }

    /** [sync]: clicks on the song's beats from [setClickGrid]; otherwise at [bpm]. */
    fun setMetronome(on: Boolean, bpm: Int, sync: Boolean) = synchronized(lock) {
        if (on && !metronomeOn) metronomeNextFrame = 0.0
        metronomeOn = on
        metronomeBpm = bpm.toDouble()
        metronomeSync = sync
    }

    fun setClickGrid(grid: ClickGrid) = synchronized(lock) {
        clickBeats = grid.beats
        clickAccents = grid.accents
        nextClick = firstClickAtOrAfter(beat)
    }

    private fun firstClickAtOrAfter(b: Double): Int {
        var lo = 0
        var hi = clickBeats.size
        while (lo < hi) {
            val mid = (lo + hi) ushr 1
            if (clickBeats[mid] < b - EPS) lo = mid + 1 else hi = mid
        }
        return lo
    }

    fun setSongMuted(muted: Boolean) = synchronized(lock) { songMuted = muted }

    fun setWaiting(on: Boolean) = synchronized(lock) {
        // Switched on: the next note is awaited, not those before the present place.
        if (on && !waiting) releasedThrough = next - 1
        waiting = on
    }

    /** In waiting mode, the event the song waits for (or will, once it gets there); -1 otherwise. */
    fun awaitedEvent(): Int = synchronized(lock) {
        val last = if (loopFirst >= 0) loopLast else events.lastIndex
        if (waiting && releasedThrough + 1 <= last) releasedThrough + 1 else -1
    }

    /** Lets the song go on through event [event]: it was played. */
    fun release(event: Int) = synchronized(lock) { releasedThrough = maxOf(releasedThrough, event) }

    fun isPlaying(): Boolean = synchronized(lock) { playing }

    /** Whether the song has played to its end (not a loop, which has none). */
    fun isAtEnd(): Boolean = synchronized(lock) { loopFirst < 0 && beat >= endBeat - EPS }

    /**
     * The beat being heard now. Right after a seek it is the new place already, though the speaker
     * still plays the last few milliseconds before it.
     */
    fun position(): Double {
        val head = track?.playbackHeadPosition?.toLong()?.and(0xFFFFFFFFL)
        synchronized(lock) {
            return when {
                head == null -> beat
                head < seekFrame -> seekBeat
                else -> beatAtFrame(head)
            }
        }
    }

    /** Grows with every seek, a loop's repeat included: the song goes on from another place. */
    fun seekCount(): Long = synchronized(lock) { seeks }

    /**
     * The beat the speaker was playing (or will play) at [time], a System.nanoTime() moment close to
     * now: where in the song a tine heard by the microphone was plucked.
     */
    fun beatAt(time: Long): Double {
        val t = track ?: return synchronized(lock) { beat }
        val stamp = AudioTimestamp()
        val frame = if (t.getTimestamp(stamp)) {
            stamp.framePosition + (time - stamp.nanoTime) * sampleRate / 1_000_000_000L
        } else {
            (t.playbackHeadPosition.toLong() and 0xFFFFFFFFL) + (time - System.nanoTime()) * sampleRate / 1_000_000_000L
        }
        synchronized(lock) { return beatAtFrame(frame) }
    }

    private fun beatAtFrame(frame: Long): Double {
        if (marks == 0L) return beat
        var k = marks - 1
        val oldest = maxOf(0L, marks - MARKS)
        while (k > oldest && markFrame[(k % MARKS).toInt()] > frame) k--
        val i = (k % MARKS).toInt()
        return minOf(markBeat[i] + maxOf(0L, frame - markFrame[i]) * markRate[i], markEnd[i])
    }

    private fun seekLocked(toBeat: Double) {
        seeks++
        seekBeat = toBeat
        seekFrame = framesWritten
        beat = toBeat
        next = events.indexOfFirst { it.beat >= toBeat - EPS }.let { if (it < 0) events.size else it }
        // In the pause before a loop repeat the notes preceding the loop stay silent.
        if (loopFirst >= 0 && toBeat < loopStartBeat && toBeat >= loopStartBeat - loopGap - EPS) next = loopFirst
        releasedThrough = next - 1
        nextClick = firstClickAtOrAfter(toBeat)
    }

    private fun renderLoop(audioTrack: AudioTrack) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        val buffer = FloatArray(BLOCK)
        while (running) {
            synchronized(lock) { render(buffer) }
            audioTrack.write(buffer, 0, BLOCK, AudioTrack.WRITE_BLOCKING)
        }
    }

    private fun render(out: FloatArray) {
        out.fill(0f)
        val n = out.size
        val looping = loopFirst >= 0
        if (playing && looping && beat >= loopEndBeat - EPS) seekLocked(loopStartBeat - loopGap)

        val rate = if (playing) tempo.bpmAt(beat) * tempoFactor / 60.0 / sampleRate else 0.0 // beats per frame
        val m = (marks % MARKS).toInt()
        markFrame[m] = framesWritten
        markBeat[m] = beat
        markRate[m] = rate
        markEnd[m] = beat
        marks++

        if (playing) {
            var blockEnd = beat + n * rate
            val lastEvent = if (looping) loopLast else events.lastIndex
            // Waiting for a note: the song goes up to it and stays there.
            if (waiting && next <= lastEvent && next > releasedThrough && events[next].beat < blockEnd) {
                blockEnd = maxOf(beat, events[next].beat)
            }
            while (next <= lastEvent && events[next].beat < blockEnd) {
                val event = events[next]
                val offset = ((event.beat - beat) / rate).toInt().coerceIn(0, n - 1)
                if (!songMuted) event.notes.forEach { startVoice(bank.tone(it.pitch), offset, it.tine) }
                next++
            }
            if (metronomeOn && metronomeSync) {
                // On the song's beats in this block: none while the song waits for a note.
                while (nextClick < clickBeats.size && clickBeats[nextClick] < blockEnd) {
                    val b = clickBeats[nextClick++]
                    if (b < beat - EPS) continue
                    val offset = ((b - beat) / rate).toInt().coerceIn(0, n - 1)
                    startVoice(if (clickAccents[nextClick - 1]) bank.accent else bank.click, offset, CLICK_KEY)
                }
            } else if (metronomeOn) {
                while (metronomeNextFrame < n) {
                    startVoice(bank.click, metronomeNextFrame.toInt(), CLICK_KEY)
                    metronomeNextFrame += sampleRate * 60.0 / metronomeBpm
                }
                metronomeNextFrame -= n
            }
            beat = blockEnd
            markEnd[m] = blockEnd
            if (!looping && beat >= endBeat) {
                beat = endBeat
                playing = false
            }
        }
        mix(out)
        framesWritten += n
    }

    private fun startVoice(data: FloatArray, offset: Int, key: Int) {
        // Plucking a ringing tine again restarts its vibration: the old sound stops, from the new pluck's frame on.
        voices.forEach {
            if (it.key == key && it.fade < 0) {
                it.fade = FADE
                it.fadeAt = it.pos + offset
            }
        }
        if (voices.size >= MAX_VOICES) voices.removeAt(0)
        voices.add(Voice(data, -offset, key))
    }

    private fun mix(out: FloatArray) {
        val iterator = voices.iterator()
        while (iterator.hasNext()) {
            val v = iterator.next()
            var finished = false
            for (i in out.indices) {
                val p = v.pos + i
                if (p < 0) continue
                if (p >= v.data.size) {
                    finished = true
                    break
                }
                var s = v.data[p]
                if (v.fade >= 0 && p >= v.fadeAt) {
                    if (v.fade == 0) {
                        finished = true
                        break
                    }
                    s *= v.fade.toFloat() / FADE
                    v.fade--
                }
                out[i] += s
            }
            v.pos += out.size
            if (finished) iterator.remove()
        }
        for (i in out.indices) out[i] = softClip(out[i] * MASTER)
    }

    /** Linear up to 0.8, then a gentle tanh knee instead of hard clipping on loud chords. */
    private fun softClip(x: Float): Float {
        val a = abs(x)
        if (a <= 0.8f) return x
        return sign(x) * (0.8f + 0.2f * tanh((a - 0.8f) / 0.2f))
    }

    private companion object {
        const val BLOCK = 256
        const val MARKS = 512
        const val MAX_VOICES = 32
        const val FADE = 240 // ~5 ms
        const val CLICK_KEY = -1
        const val MASTER = 0.8f
        const val EPS = 1e-6
    }
}
