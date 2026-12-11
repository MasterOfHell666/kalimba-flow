package com.kalimbaflow.audio

import android.Manifest
import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTimestamp
import android.media.MediaRecorder
import android.os.Process
import androidx.annotation.RequiresPermission
import java.util.concurrent.ConcurrentLinkedQueue

/** A tine heard plucked; [time] is when its sound began, in System.nanoTime(). */
class TimedTine(val tine: Int, val time: Long, val sure: Boolean)

/**
 * Listens to the microphone on a thread of its own and finds plucked tines with [PluckDetector].
 * The tines heard wait in a queue for [poll], with the moment their sound began: the recorder's
 * timestamps place a frame of input on the System.nanoTime() clock.
 */
class PluckListener(private val audio: AudioManager, private val pitches: List<Int>) {
    private val heard = ConcurrentLinkedQueue<TimedTine>()

    @Volatile
    var sensitivity = 0.5f

    @Volatile
    private var running = false
    private var thread: Thread? = null

    /** Starts listening; false when the microphone can't be opened. */
    @RequiresPermission(Manifest.permission.RECORD_AUDIO)
    fun start(): Boolean {
        if (running) return true
        val record = open() ?: return false
        running = true
        thread = Thread({ listen(record) }, "kalimba-listen").apply { start() }
        return true
    }

    fun stop() {
        running = false
        thread?.join()
        thread = null
        heard.clear()
    }

    /** Hands over the tines heard since the last call. */
    fun poll(onTine: (TimedTine) -> Unit) {
        while (true) onTine(heard.poll() ?: return)
    }

    @SuppressLint("MissingPermission") // start() requires it
    private fun open(): AudioRecord? {
        // Unprocessed input where the device has it: noise suppression would take ringing tines for noise.
        val source = if (audio.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED) == "true") {
            MediaRecorder.AudioSource.UNPROCESSED
        } else {
            MediaRecorder.AudioSource.VOICE_RECOGNITION
        }
        // 16 kHz is plenty for tines up to E6 and a third of the work; 48 kHz where a device refuses it.
        for (rate in intArrayOf(16000, 48000, 44100)) {
            val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            if (min <= 0) continue
            val record = try {
                AudioRecord(source, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min, rate / 5 * 2))
            } catch (e: IllegalArgumentException) {
                continue
            }
            if (record.state == AudioRecord.STATE_INITIALIZED) return record
            record.release()
        }
        return null
    }

    private fun listen(record: AudioRecord) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
        val rate = record.sampleRate
        val detector = PluckDetector(rate, pitches)
        val chunk = rate / 100 // 10 ms
        val pcm = ShortArray(chunk)
        val samples = FloatArray(chunk)
        val stamp = AudioTimestamp()
        var frames = 0L
        record.startRecording()
        try {
            while (running) {
                val n = record.read(pcm, 0, chunk)
                if (n <= 0) {
                    if (n < 0) break
                    continue
                }
                for (i in 0 until n) samples[i] = pcm[i] / 32768f
                frames += n
                detector.sensitivity = sensitivity
                val found = detector.process(samples, n)
                if (found.isEmpty()) continue
                // Frame -> time: from the recorder's timestamp, or else from now and the frames just read.
                val hasStamp = record.getTimestamp(stamp, AudioTimestamp.TIMEBASE_MONOTONIC) == AudioRecord.SUCCESS
                val refFrame = if (hasStamp) stamp.framePosition else frames
                val refTime = if (hasStamp) stamp.nanoTime else System.nanoTime()
                for (h in found) heard += TimedTine(h.tine, refTime + (h.frame - refFrame) * 1_000_000_000L / rate, h.sure)
            }
        } finally {
            record.stop()
            record.release()
        }
    }
}
