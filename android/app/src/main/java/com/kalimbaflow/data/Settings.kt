package com.kalimbaflow.data

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.kalimbaflow.core.LabelMode

/** Display preferences (REQUIREMENTS.md, section 7), observable by Compose and kept between launches. */
class Settings(context: Context) {
    private val prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE)

    /** The user's kalimba, an instrument id of instruments.json: songs open on it when it has their notes. */
    var instrument by mutableStateOf(prefs.getString("instrument", null) ?: "kalimba-21")
        private set

    var labelMode by mutableStateOf(
        prefs.getString("labelMode", null)?.let { name -> LabelMode.entries.find { it.name == name } } ?: LabelMode.DIGITS,
    )
        private set

    var octaveColors by mutableStateOf(prefs.getBoolean("octaveColors", true))
        private set

    /** Tab text size in sp: the tab is read from a phone standing on the kalimba. */
    var tabFontSize by mutableFloatStateOf(prefs.getFloat("tabFontSize", 30f))
        private set

    /**
     * Text size in sp of the lane labels and the falling notes in hero-mode; the notes grow to fit it.
     * A size too wide for the lanes is drawn as large as they allow.
     */
    var heroFontSize by mutableFloatStateOf(prefs.getFloat("heroFontSize", 12f))
        private set

    /** Seconds a falling note takes to cross the field (REQUIREMENTS.md, section 4); independent of the tempo. */
    var fallSeconds by mutableFloatStateOf(prefs.getFloat("fallSeconds", 3f))
        private set

    /** The song screen opens in the mode used last. */
    var heroMode by mutableStateOf(prefs.getBoolean("heroMode", false))
        private set

    /** A pause between notes longer than this many dashes (eighths) of the tab is cut down to it. */
    var maxPauseDashes by mutableIntStateOf(prefs.getInt("maxPauseDashes", 3))
        private set

    /** Playback starts at the first note rather than at the silence some files open with. */
    var skipLeadingPause by mutableStateOf(prefs.getBoolean("skipLeadingPause", true))
        private set

    /** In hero-mode the hit strip lights up under a falling note, brighter as it comes closer. */
    var approachGlow by mutableStateOf(prefs.getBoolean("approachGlow", true))
        private set

    /** While the microphone listens, the phone plays the song too; off, it would hear itself (REQUIREMENTS.md, section 12). */
    var micSongSound by mutableStateOf(prefs.getBoolean("micSongSound", false))
        private set

    /** 0..1: the higher, the softer a pluck the microphone hears. */
    var micSensitivity by mutableFloatStateOf(prefs.getFloat("micSensitivity", 0.5f))
        private set

    /**
     * Milliseconds taken off every pluck the microphone hears before it is graded: what the
     * microphone, the screen and the player's habit add to it.
     */
    var micLatencyMs by mutableIntStateOf(prefs.getInt("micLatencyMs", 0))
        private set

    /** With the microphone on, the song waits at each note until it is played (REQUIREMENTS.md, section 14). */
    var practiceWaiting by mutableStateOf(prefs.getBoolean("practiceWaiting", false))
        private set

    /** The metronome clicks on the song's beats, accenting each measure's first, instead of at a tempo of its own. */
    var metronomeSync by mutableStateOf(prefs.getBoolean("metronomeSync", true))
        private set

    /** The order of the song list. */
    var songSort by mutableStateOf(
        prefs.getString("songSort", null)?.let { name -> SongSort.entries.find { it.name == name } } ?: SongSort.TITLE,
    )
        private set

    fun updateInstrument(id: String) {
        instrument = id
        prefs.edit().putString("instrument", id).apply()
    }

    fun updateMicSongSound(on: Boolean) {
        micSongSound = on
        prefs.edit().putBoolean("micSongSound", on).apply()
    }

    fun updateMicSensitivity(value: Float) {
        micSensitivity = value
        prefs.edit().putFloat("micSensitivity", value).apply()
    }

    fun updateMicLatency(ms: Int) {
        micLatencyMs = ms
        prefs.edit().putInt("micLatencyMs", ms).apply()
    }

    fun updatePracticeWaiting(on: Boolean) {
        practiceWaiting = on
        prefs.edit().putBoolean("practiceWaiting", on).apply()
    }

    fun updateMetronomeSync(on: Boolean) {
        metronomeSync = on
        prefs.edit().putBoolean("metronomeSync", on).apply()
    }

    fun updateApproachGlow(on: Boolean) {
        approachGlow = on
        prefs.edit().putBoolean("approachGlow", on).apply()
    }

    fun updateSongSort(sort: SongSort) {
        songSort = sort
        prefs.edit().putString("songSort", sort.name).apply()
    }

    fun updateMaxPauseDashes(dashes: Int) {
        maxPauseDashes = dashes
        prefs.edit().putInt("maxPauseDashes", dashes).apply()
    }

    fun updateSkipLeadingPause(on: Boolean) {
        skipLeadingPause = on
        prefs.edit().putBoolean("skipLeadingPause", on).apply()
    }

    fun updateHeroFontSize(size: Float) {
        heroFontSize = size
        prefs.edit().putFloat("heroFontSize", size).apply()
    }

    fun updateFallSeconds(seconds: Float) {
        fallSeconds = seconds
        prefs.edit().putFloat("fallSeconds", seconds).apply()
    }

    fun updateHeroMode(on: Boolean) {
        heroMode = on
        prefs.edit().putBoolean("heroMode", on).apply()
    }

    /** Where the lanes lie on the screen, fitted to the real tines; kept per instrument profile. */
    fun calibration(instrumentId: String) = LaneCalibration(
        widthMm = prefs.getFloat("laneWidthMm.$instrumentId", LaneCalibration.DEFAULT.widthMm),
        offsetMm = prefs.getFloat("laneOffsetMm.$instrumentId", LaneCalibration.DEFAULT.offsetMm),
    )

    fun updateCalibration(instrumentId: String, calibration: LaneCalibration) {
        prefs.edit()
            .putFloat("laneWidthMm.$instrumentId", calibration.widthMm)
            .putFloat("laneOffsetMm.$instrumentId", calibration.offsetMm)
            .apply()
    }

    fun updateLabelMode(mode: LabelMode) {
        labelMode = mode
        prefs.edit().putString("labelMode", mode.name).apply()
    }

    fun updateOctaveColors(on: Boolean) {
        octaveColors = on
        prefs.edit().putBoolean("octaveColors", on).apply()
    }

    fun updateTabFontSize(size: Float) {
        tabFontSize = size
        prefs.edit().putFloat("tabFontSize", size).apply()
    }
}

/** Song list orders: by title and by artist A to Z, the newest first, the shortest first. */
enum class SongSort { TITLE, ADDED, DURATION, ARTIST }

/**
 * The block of lanes, calibrated as a whole: its width and its shift from the screen center,
 * in millimeters, so a calibration fits the physical kalimba rather than a pixel density.
 */
data class LaneCalibration(val widthMm: Float, val offsetMm: Float) {
    companion object {
        /** A standard 13 cm kalimba has its tines over about 110 mm. */
        val DEFAULT = LaneCalibration(widthMm = 110f, offsetMm = 0f)
    }
}
