package com.kalimbaflow

import android.app.Application
import android.media.AudioManager
import com.kalimbaflow.audio.SynthToneBank
import com.kalimbaflow.core.Catalog
import com.kalimbaflow.data.Settings
import com.kalimbaflow.data.SongRepository

class KalimbaApp : Application() {
    lateinit var catalog: Catalog
        private set
    lateinit var songs: SongRepository
        private set
    lateinit var settings: Settings
        private set
    lateinit var tones: SynthToneBank
        private set

    override fun onCreate() {
        super.onCreate()
        catalog = Catalog.parse(assets.open("instruments.json").bufferedReader().use { it.readText() })
        songs = SongRepository(this, catalog).apply { installExamplesOnce() }
        settings = Settings(this)
        // The device's own output rate keeps AudioTrack on the low-latency path, without resampling.
        val audio = getSystemService(AudioManager::class.java)
        val rate = audio.getProperty(AudioManager.PROPERTY_OUTPUT_SAMPLE_RATE)?.toIntOrNull() ?: 48000
        tones = SynthToneBank(rate)
    }
}
