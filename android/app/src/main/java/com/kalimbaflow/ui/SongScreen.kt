package com.kalimbaflow.ui

import android.Manifest
import android.content.pm.PackageManager
import android.media.AudioManager
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledIconToggleButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.kalimbaflow.KalimbaApp
import com.kalimbaflow.R
import com.kalimbaflow.audio.AudioEngine
import com.kalimbaflow.audio.PluckListener
import com.kalimbaflow.core.LabelMode
import com.kalimbaflow.core.LoadedSong
import com.kalimbaflow.core.Song
import com.kalimbaflow.core.ClickGrid
import com.kalimbaflow.core.FittedSong
import com.kalimbaflow.core.Grade
import com.kalimbaflow.core.PauseCut
import com.kalimbaflow.core.Performance
import com.kalimbaflow.core.Pluck
import com.kalimbaflow.core.Score
import com.kalimbaflow.core.SongFormatException
import com.kalimbaflow.core.SongNote
import com.kalimbaflow.core.buildTab
import com.kalimbaflow.core.onInstrument
import com.kalimbaflow.core.tineLabel
import com.kalimbaflow.core.withNoteAdded
import com.kalimbaflow.core.withNoteChanged
import com.kalimbaflow.core.withPausesCut
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

private enum class LoopPick { NONE, FIRST, LAST }

@Composable
fun SongScreen(app: KalimbaApp, songId: String, onBack: () -> Unit) {
    var loaded by remember { mutableStateOf<LoadedSong?>(null) }
    // The song as its file has it; [loaded] differs from it while there are unsaved edits.
    var saved by remember { mutableStateOf<LoadedSong?>(null) }
    val edited = loaded !== saved
    var confirmLeave by remember { mutableStateOf(false) }
    var showSettings by rememberSaveable { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    // The song has notes the user's kalimba doesn't: it opens on its own kalimba, if at all.
    var mismatch by remember { mutableStateOf<FittedSong?>(null) }
    LaunchedEffect(songId) {
        try {
            val fitted = withContext(Dispatchers.Default) {
                app.songs.load(songId).onInstrument(app.settings.instrument, app.catalog)
                    .also { song -> app.tones.prepare(song.loaded.instrument.tines.map { it.pitch }) }
            }
            if (fitted.missing > 0) {
                mismatch = fitted
            } else {
                loaded = fitted.loaded
                saved = loaded
            }
        } catch (e: IOException) {
            error = e.message
        } catch (e: SongFormatException) {
            error = e.message
        }
    }

    val engine = remember { AudioEngine(app.tones) }
    DisposableEffect(engine) {
        engine.start()
        onDispose { engine.release() }
    }
    // The music stops when the app goes to the background.
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) engine.pause() }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    val view = LocalView.current
    DisposableEffect(view) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }

    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current

    /** Writes the edits to the song's file; returns whether they were written. */
    suspend fun save(): Boolean {
        val song = loaded ?: return false
        return try {
            withContext(Dispatchers.IO) { app.songs.save(songId, song.song) }
            saved = song
            true
        } catch (e: IOException) {
            snackbar.showSnackbar(context.getString(R.string.note_save_failed, e.message ?: ""))
            false
        }
    }

    // Edits are not lost by leaving: the system back gesture asks too.
    fun leave() {
        if (edited) confirmLeave = true else onBack()
    }
    BackHandler(enabled = edited) { leave() }

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 4.dp)) {
                IconButton(onClick = ::leave) { Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.back)) }
                Text(
                    loaded?.song?.let { s -> listOfNotNull(s.title, s.artist?.takeIf { it.isNotBlank() }).joinToString(" — ") } ?: "",
                    style = MaterialTheme.typography.titleLarge,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = { loaded = saved }, enabled = edited) { Icon(UndoIcon, stringResource(R.string.edits_discard)) }
                IconButton(onClick = { scope.launch { save() } }, enabled = edited) { Icon(SaveIcon, stringResource(R.string.edits_save)) }
                IconButton(onClick = { showSettings = true }) { Icon(Icons.Filled.Settings, stringResource(R.string.settings)) }
            }
            val song = loaded
            when {
                song != null -> SongPlayer(
                    app,
                    song,
                    engine,
                    onEdit = { loaded = LoadedSong(it, song.instrument) },
                    showSettings = showSettings,
                    onSettingsDismiss = { showSettings = false },
                )
                error != null -> Text(
                    stringResource(R.string.song_broken, error ?: ""),
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.padding(16.dp),
                )
                mismatch != null -> {} // the question is on the screen
                else -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            }
        }
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
    }

    // With the song loaded, its player shows the settings: they can calibrate its lanes.
    if (showSettings && loaded == null) SettingsDialog(app.settings, onDismiss = { showSettings = false })

    mismatch?.let { fitted ->
        val song = fitted.loaded
        AlertDialog(
            onDismissRequest = onBack,
            title = { Text(stringResource(R.string.kalimba_mismatch_title)) },
            text = {
                Text(
                    stringResource(
                        R.string.kalimba_mismatch_message,
                        app.catalog.instrumentDef(app.settings.instrument)!!.tines.size,
                        song.instrument.tines.size,
                        fitted.missing,
                        song.song.events.sumOf { it.notes.size },
                    ),
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    loaded = song
                    saved = song
                    mismatch = null
                }) { Text(stringResource(R.string.open_anyway)) }
            },
            dismissButton = { TextButton(onClick = onBack) { Text(stringResource(R.string.cancel)) } },
        )
    }

    if (confirmLeave) {
        AlertDialog(
            onDismissRequest = { confirmLeave = false },
            title = { Text(stringResource(R.string.edits_unsaved_title)) },
            text = { Text(stringResource(R.string.edits_unsaved_message)) },
            confirmButton = {
                TextButton(onClick = {
                    confirmLeave = false
                    scope.launch { if (save()) onBack() }
                }) { Text(stringResource(R.string.edits_save)) }
            },
            dismissButton = {
                Row {
                    TextButton(onClick = { confirmLeave = false }) { Text(stringResource(R.string.cancel)) }
                    TextButton(onClick = {
                        confirmLeave = false
                        onBack()
                    }) { Text(stringResource(R.string.edits_dont_save)) }
                }
            },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SongPlayer(
    app: KalimbaApp,
    original: LoadedSong,
    engine: AudioEngine,
    onEdit: (Song) -> Unit,
    showSettings: Boolean,
    onSettingsDismiss: () -> Unit,
) {
    val settings = app.settings
    val pauseCut = remember(original, settings.maxPauseDashes) { PauseCut.of(original.song, settings.maxPauseDashes) }
    val loaded = remember(pauseCut) { original.withPausesCut(pauseCut) }
    val events = loaded.song.events
    remember(loaded) {
        // An edited song is loaded again: the place in it stays.
        val at = engine.position()
        engine.load(loaded)
        engine.seek(at)
    }

    var tempoPercent by rememberSaveable { mutableIntStateOf(100) }
    LaunchedEffect(tempoPercent) { engine.setTempoFactor(tempoPercent / 100.0) }
    val tempoFactor by rememberUpdatedState(tempoPercent / 100.0)

    // The microphone (REQUIREMENTS.md, section 12): plucked tines are matched to the song's notes.
    val context = LocalContext.current
    var micOn by remember { mutableStateOf(false) }
    val listener = remember(original.instrument) {
        PluckListener(context.getSystemService(AudioManager::class.java), original.instrument.tines.map { it.pitch })
    }
    val performance = remember(loaded, micOn, settings.micLatencyMs) { Performance(loaded, settings.micLatencyMs / 1000.0) }
    var showScore by remember { mutableStateOf(false) }
    val revision = remember { mutableIntStateOf(0) }
    SideEffect { listener.sensitivity = settings.micSensitivity }
    LaunchedEffect(micOn, settings.micSongSound) { engine.setSongMuted(micOn && !settings.micSongSound) }
    val waitMode = micOn && settings.practiceWaiting
    LaunchedEffect(waitMode) { engine.setWaiting(waitMode) }
    val waiting by rememberUpdatedState(waitMode)
    DisposableEffect(micOn, listener) {
        if (micOn) {
            val allowed = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
            if (!allowed || !listener.start()) {
                micOn = false
                Toast.makeText(context, R.string.mic_failed, Toast.LENGTH_LONG).show()
            }
        }
        onDispose { listener.stop() }
    }
    val askMic = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) micOn = true else Toast.makeText(context, R.string.mic_denied, Toast.LENGTH_LONG).show()
    }
    fun toggleMic() {
        when {
            micOn -> micOn = false
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED -> micOn = true
            else -> askMic.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
    // No listening in the background.
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) micOn = false }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    var metronomeOn by remember { mutableStateOf(false) }
    var metronomeBpm by remember { mutableIntStateOf(loaded.song.tempo[0].bpm.roundToInt().coerceIn(MIN_BPM, MAX_BPM)) }
    var editMetronome by remember { mutableStateOf(false) }
    var editTempo by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<Int?>(null) } // the event whose note is being changed
    var adding by remember { mutableStateOf<Double?>(null) } // the beat of the pause a note is being put in
    LaunchedEffect(metronomeOn, metronomeBpm, settings.metronomeSync) { engine.setMetronome(metronomeOn, metronomeBpm, settings.metronomeSync) }
    val clickGrid = remember(original, pauseCut) { ClickGrid.of(original.song, pauseCut) }
    LaunchedEffect(engine, clickGrid) { engine.setClickGrid(clickGrid) }

    val hero = settings.heroMode
    var calibrating by remember { mutableStateOf(false) }
    var calibration by remember { mutableStateOf(settings.calibration(loaded.song.instrument)) }
    // Hero-mode starts this many beats before the song, and pauses as long before each loop
    // repeat, so the first notes have time to fall into view.
    val songStart = if (settings.skipLeadingPause) events.firstOrNull()?.beat ?: 0.0 else 0.0
    val leadBeats = settings.fallSeconds * loaded.tempoMap.bpmAt(songStart) * (tempoPercent / 100.0) / 60.0
    val startBeat = if (hero) songStart - leadBeats else songStart
    val loopGap = if (hero) leadBeats else 0.0

    // The loop's notes are indices into the song they were chosen in: an edit moves them along,
    // discarding the edits brings back another song and drops the loop.
    var loop by remember { mutableStateOf<Pair<Song, IntRange>?>(null) }
    val loopRange = loop?.takeIf { it.first === original.song }?.second
    var loopSwitch by remember { mutableStateOf(false) }
    val loopOn = loopSwitch && loopRange != null
    var loopSeekPending by remember { mutableStateOf(false) } // a loop just switched on starts from its beginning
    var pick by remember { mutableStateOf(LoopPick.NONE) }
    var pickedFirst by remember { mutableIntStateOf(-1) }
    LaunchedEffect(loaded, loopOn, loopRange, loopGap) {
        val range = loopRange?.takeIf { loopOn }
        if (range != null) {
            engine.setLoop(range.first, range.last, loopGap)
            if (loopSeekPending) engine.seek(events[range.first].beat - loopGap)
        } else {
            engine.clearLoop()
        }
        loopSeekPending = false
    }
    var appliedStart by remember { mutableDoubleStateOf(0.0) }
    LaunchedEffect(loaded, startBeat) {
        engine.setStartBeat(startBeat)
        // Still at the start (a mode switch, a new tempo, a song just loaded at beat 0): move to the new starting point.
        val at = engine.position()
        if (!engine.isPlaying() && !loopOn && (abs(at - appliedStart) < 1e-6 || abs(at) < 1e-6)) engine.seek(startBeat)
        appliedStart = startBeat
    }

    fun switchMode(toHero: Boolean) {
        settings.updateHeroMode(toHero)
        if (toHero) {
            pick = LoopPick.NONE
            pickedFirst = -1
        } else {
            calibrating = false
        }
    }

    /** Fragments are chosen on the tab (REQUIREMENTS.md, section 9). */
    fun chooseLoop() {
        switchMode(false)
        pick = LoopPick.FIRST
    }

    // The engine's clock, read once per screen frame; the frame's time too while the microphone
    // listens, for what it heard to light up for a moment.
    val position = remember { mutableDoubleStateOf(0.0) }
    val clock = remember { mutableLongStateOf(0L) }
    var playing by remember { mutableStateOf(false) }
    LaunchedEffect(engine, performance) {
        var seeks = engine.seekCount()
        while (true) {
            val frame = withFrameNanos { it }
            val now = engine.position()
            // Another place (a loop's repeat, a jump): its notes are to be played again, those jumped over are not missed.
            val seek = engine.seekCount()
            if (seek != seeks) {
                performance.jumpTo(now)
                seeks = seek
            }
            position.doubleValue = now
            val wasPlaying = playing
            playing = engine.isPlaying()
            listener.poll { tine ->
                if (!playing) return@poll
                val pluck = Pluck(tine.tine, engine.beatAt(tine.time), tine.sure, tine.time)
                if (waiting) {
                    val awaited = engine.awaitedEvent()
                    if (performance.hearAwaited(pluck, awaited, tempoFactor)) engine.release(awaited)
                } else {
                    performance.hear(pluck, tempoFactor)
                }
            }
            if (playing && !waiting) performance.advance(now, tempoFactor, frame)
            // Played to the end: the notes left are missed, and the score comes up.
            if (wasPlaying && !playing && micOn && engine.isAtEnd()) {
                performance.advance(Double.MAX_VALUE, tempoFactor, frame)
                if (performance.score.judged > 0) showScore = true
            }
            revision.intValue = performance.revision
            if (micOn) clock.longValue = frame
        }
    }

    val lang = currentLang()
    val middleOctave = app.catalog.labelMiddleOctave
    // The original song's tab, so the bar lines stay between the notes they were between.
    val measures = remember(pauseCut, settings.labelMode, lang) {
        buildTab(original.song, original.instrument) { tineLabel(it, settings.labelMode, lang, middleOctave) }.withPausesCut(pauseCut)
    }

    Column(Modifier.fillMaxSize()) {
        // Wraps onto a second line on a narrow screen (a folded phone, portrait).
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
        ) {
            val center = Modifier.align(Alignment.CenterVertically)
            IconButton(onClick = {
                val range = loopRange?.takeIf { loopOn }
                engine.seek(if (range != null) events[range.first].beat - loopGap else startBeat)
                performance.resetScore()
            }, modifier = center) { Icon(ToStartIcon, stringResource(R.string.to_start)) }
            FilledIconButton(onClick = { if (playing) engine.pause() else engine.play() }, modifier = center.size(56.dp)) {
                if (playing) {
                    Icon(PauseIcon, stringResource(R.string.pause), Modifier.size(32.dp))
                } else {
                    Icon(Icons.Filled.PlayArrow, stringResource(R.string.play), Modifier.size(32.dp))
                }
            }
            // The tempo and the metronome side by side, alike: round, filled while they change the playback.
            val tempoLabel = stringResource(R.string.tempo, tempoPercent)
            FilledIconToggleButton(
                checked = tempoPercent != 100,
                onCheckedChange = { editTempo = true },
                modifier = center.semantics { contentDescription = tempoLabel },
            ) {
                Text("$tempoPercent", style = MaterialTheme.typography.labelLarge)
            }
            // Filled while the metronome ticks; a tap opens its settings, where it is switched on and off.
            FilledIconToggleButton(checked = metronomeOn, onCheckedChange = { editMetronome = true }, modifier = center) {
                Icon(MetronomeIcon, stringResource(R.string.metronome))
            }
            FilledIconToggleButton(checked = micOn, onCheckedChange = { toggleMic() }, modifier = center) {
                Icon(MicIcon, stringResource(R.string.microphone))
            }
            if (micOn) ScoreButton(performance, revision, waitMode, onClick = { showScore = true }, modifier = center)
            FilterChip(
                selected = loopOn,
                onClick = {
                    if (loopRange == null) {
                        chooseLoop()
                    } else {
                        loopSwitch = !loopOn
                        loopSeekPending = loopSwitch
                    }
                },
                label = { Text(stringResource(R.string.loop)) },
                leadingIcon = { Icon(LoopIcon, null, Modifier.size(18.dp)) },
                // Colored and shaped as the metronome's button.
                shape = CircleShape,
                colors = FilterChipDefaults.filterChipColors(
                    containerColor = MaterialTheme.colorScheme.surfaceContainerHighest,
                    labelColor = MaterialTheme.colorScheme.primary,
                    iconColor = MaterialTheme.colorScheme.primary,
                    selectedContainerColor = MaterialTheme.colorScheme.primary,
                    selectedLabelColor = MaterialTheme.colorScheme.onPrimary,
                    selectedLeadingIconColor = MaterialTheme.colorScheme.onPrimary,
                ),
                border = null,
                modifier = center.height(40.dp),
            )
            if (loopRange != null) {
                IconButton(onClick = { chooseLoop() }, modifier = center) { Icon(Icons.Filled.Edit, stringResource(R.string.loop_choose)) }
            }
            ModeSwitch(hero, onChange = ::switchMode, modifier = center)
        }

        if (pick != LoopPick.NONE) {
            Surface(color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.fillMaxWidth()) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = 16.dp)) {
                    Text(
                        stringResource(if (pick == LoopPick.FIRST) R.string.loop_pick_first else R.string.loop_pick_last),
                        modifier = Modifier.weight(1f),
                    )
                    IconButton(onClick = {
                        pick = LoopPick.NONE
                        pickedFirst = -1
                    }) { Icon(Icons.Filled.Close, stringResource(R.string.cancel)) }
                }
            }
        }

        if (hero) {
            HeroView(
                loaded = loaded,
                position = position,
                tempoFactor = tempoPercent / 100.0,
                fallSeconds = settings.fallSeconds,
                calibration = calibration,
                loopRange = if (loopOn) loopRange else null,
                loopFrom = loopRange?.let { events[it.first].beat - loopGap } ?: 0.0,
                labelMode = settings.labelMode,
                fontSize = settings.heroFontSize,
                lang = lang,
                middleOctave = middleOctave,
                octaveColors = settings.octaveColors,
                approachGlow = settings.approachGlow,
                performance = performance.takeIf { micOn },
                revision = revision,
                clock = clock,
                calibrating = calibrating,
                onCalibrationChange = { calibration = it },
                onCalibrationDone = {
                    settings.updateCalibration(loaded.song.instrument, calibration)
                    calibrating = false
                },
                modifier = Modifier.weight(1f),
            )
        } else {
            TabView(
                measures = measures,
                loaded = loaded,
                position = position,
                loopRange = loopRange,
                loopOn = loopOn,
                pickedFirst = pickedFirst,
                labelMode = settings.labelMode,
                lang = lang,
                middleOctave = middleOctave,
                octaveColors = settings.octaveColors,
                fontSize = settings.tabFontSize,
                performance = performance.takeIf { micOn },
                revision = revision,
                clock = clock,
                autoScroll = pick == LoopPick.NONE,
                onNoteTap = { event ->
                    when (pick) {
                        LoopPick.FIRST -> {
                            pickedFirst = event
                            pick = LoopPick.LAST
                        }
                        LoopPick.LAST -> {
                            loop = original.song to min(pickedFirst, event)..max(pickedFirst, event)
                            loopSwitch = true
                            loopSeekPending = true
                            pick = LoopPick.NONE
                            pickedFirst = -1
                        }
                        LoopPick.NONE -> engine.seek(events[event].beat)
                    }
                },
                onLongPress = { item ->
                    if (pick == LoopPick.NONE) {
                        if (item.isNote) editing = item.event else adding = item.originalBeat
                    }
                },
                modifier = Modifier.weight(1f),
            )
        }
    }

    editing?.let { event ->
        fun change(note: Int, tine: Int?) {
            val edited = original.song.withNoteChanged(original.instrument, event, note, tine)
            loop = loopRange?.let { range ->
                if (edited.events.size < events.size) {
                    // The event is gone: the loop's notes after it move up by one.
                    val first = if (event < range.first) range.first - 1 else range.first
                    val last = if (event <= range.last) range.last - 1 else range.last
                    if (last >= first) edited to first..last else null
                } else {
                    edited to range
                }
            }
            editing = null
            onEdit(edited)
        }
        NoteEditDialog(
            loaded = original,
            notes = original.song.events[event].notes,
            labelMode = settings.labelMode,
            lang = lang,
            middleOctave = middleOctave,
            onPick = { note, tine -> change(note, tine) },
            onRemove = { note -> change(note, null) },
            onDismiss = { editing = null },
        )
    }

    adding?.let { beat ->
        NoteEditDialog(
            loaded = original,
            notes = emptyList(),
            labelMode = settings.labelMode,
            lang = lang,
            middleOctave = middleOctave,
            onPick = { _, tine ->
                val edited = original.song.withNoteAdded(original.instrument, beat, tine)
                // The loop's notes after the new one move on by one; a note put among them joins the loop.
                val at = original.song.events.count { it.beat < beat }
                loop = loopRange?.let { range ->
                    val first = if (at <= range.first) range.first + 1 else range.first
                    val last = if (at <= range.last) range.last + 1 else range.last
                    edited to first..last
                }
                adding = null
                onEdit(edited)
            },
            onRemove = null,
            onDismiss = { adding = null },
        )
    }

    if (showSettings) {
        SettingsDialog(settings, onDismiss = onSettingsDismiss, onCalibrate = {
            onSettingsDismiss()
            switchMode(true)
            calibrating = true
        })
    }

    if (showScore) {
        ScoreDialog(
            score = performance.score,
            waiting = waitMode,
            onApplyOffset = { ms ->
                settings.updateMicLatency((settings.micLatencyMs + ms).coerceIn(MIN_LATENCY, MAX_LATENCY))
                showScore = false
            },
            onReset = {
                performance.resetScore()
                showScore = false
            },
            onDismiss = { showScore = false },
        )
    }

    if (editTempo) {
        ValueDialog(
            title = stringResource(R.string.tempo_title),
            valueText = "$tempoPercent%",
            value = tempoPercent,
            range = MIN_TEMPO..MAX_TEMPO,
            step = TEMPO_STEP,
            onValueChange = { tempoPercent = it },
            onDismiss = { editTempo = false },
        )
    }

    if (editMetronome) {
        val sync = settings.metronomeSync
        ValueDialog(
            title = stringResource(R.string.metronome),
            valueText = stringResource(R.string.bpm, metronomeBpm),
            value = metronomeBpm,
            range = MIN_BPM..MAX_BPM,
            step = 1,
            onValueChange = { metronomeBpm = it },
            onDismiss = { editMetronome = false },
            // In the song's tempo there is no tempo of its own to set.
            showValue = !sync,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(R.string.metronome_on), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                Switch(checked = metronomeOn, onCheckedChange = { metronomeOn = it })
            }
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(R.string.metronome_sync), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                Switch(checked = sync, onCheckedChange = settings::updateMetronomeSync)
            }
            if (sync) {
                val bpm = (loaded.tempoMap.bpmAt(position.doubleValue) * tempoPercent / 100).roundToInt()
                Text(
                    stringResource(R.string.metronome_sync_hint, bpm),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                )
            }
        }
    }
}

/** Tab or Hero: a pill as small as its two words, colored as the buttons beside it. */
@Composable
private fun ModeSwitch(hero: Boolean, onChange: (hero: Boolean) -> Unit, modifier: Modifier) {
    val colors = MaterialTheme.colorScheme
    Row(
        modifier
            .height(40.dp)
            .clip(CircleShape)
            .background(colors.surfaceContainerHighest)
            .selectableGroup(),
    ) {
        listOf(false to R.string.mode_tab, true to R.string.mode_hero).forEach { (value, label) ->
            val selected = hero == value
            Box(
                Modifier
                    .fillMaxHeight()
                    .clip(CircleShape)
                    .background(if (selected) colors.primary else Color.Transparent)
                    .selectable(selected = selected, role = Role.RadioButton, onClick = { onChange(value) })
                    .padding(horizontal = 12.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(stringResource(label), style = MaterialTheme.typography.labelLarge, color = if (selected) colors.onPrimary else colors.primary)
            }
        }
    }
}

/** The notes played out of those judged so far; recomposed alone as they change. */
@Composable
private fun ScoreButton(
    performance: Performance,
    revision: androidx.compose.runtime.State<Int>,
    waiting: Boolean,
    onClick: () -> Unit,
    modifier: Modifier,
) {
    revision.value
    val score = performance.score
    TextButton(onClick = onClick, modifier = modifier) {
        Text(
            if (waiting) {
                stringResource(R.string.score_short_waiting, score.awaitedPlayed, score.wrongNotes)
            } else {
                stringResource(R.string.score_short, score.played, score.judged)
            },
            style = MaterialTheme.typography.titleMedium,
        )
    }
}

/**
 * The score of a run (REQUIREMENTS.md, section 14). How early or late the notes were on average
 * can be taken off later plucks: the microphone's and the player's latency.
 */
@Composable
private fun ScoreDialog(score: Score, waiting: Boolean, onApplyOffset: (ms: Int) -> Unit, onReset: () -> Unit, onDismiss: () -> Unit) {
    val offsetMs = (score.meanOffset * 1000).roundToInt()
    val showOffset = !waiting && score.played >= MIN_FOR_OFFSET && abs(offsetMs) >= MIN_OFFSET_MS
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.score_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (score.judged > 0 && !waiting) {
                    Text(
                        stringResource(R.string.score_accuracy, score.played * 100 / score.judged),
                        style = MaterialTheme.typography.headlineSmall,
                    )
                }
                // Waiting mode grades nothing: what was played, and the wrong notes.
                val rows = if (waiting) {
                    listOf(R.string.score_played to score.awaitedPlayed)
                } else {
                    listOf(
                        R.string.grade_exact to score[Grade.EXACT],
                        R.string.grade_early to score[Grade.EARLY],
                        R.string.grade_late to score[Grade.LATE],
                        R.string.grade_missed to score[Grade.MISSED],
                    )
                }
                (rows + (R.string.score_wrong to score.wrongNotes)).forEach { (label, n) ->
                    Row(Modifier.fillMaxWidth()) {
                        Text(stringResource(label), modifier = Modifier.weight(1f))
                        Text("$n", style = MaterialTheme.typography.titleMedium)
                    }
                }
                if (showOffset) {
                    Text(
                        stringResource(if (offsetMs > 0) R.string.score_offset_late else R.string.score_offset_early, abs(offsetMs)),
                        modifier = Modifier.padding(top = 8.dp),
                    )
                    OutlinedButton(onClick = { onApplyOffset(offsetMs) }) { Text(stringResource(R.string.score_apply_offset)) }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.ok)) } },
        dismissButton = { TextButton(onClick = onReset) { Text(stringResource(R.string.score_reset)) } },
    )
}

/** Notes played before how early or late they were on average is worth taking off. */
private const val MIN_FOR_OFFSET = 8
private const val MIN_OFFSET_MS = 15

/**
 * Changes a note of the tab: to another tine, or to nothing ([onRemove]). In a chord, the note to
 * change is chosen first; the tines already in the chord can't be chosen. Without [notes], picks
 * the tine of a new note.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NoteEditDialog(
    loaded: LoadedSong,
    notes: List<SongNote>,
    labelMode: LabelMode,
    lang: String,
    middleOctave: Int,
    onPick: (note: Int, tine: Int) -> Unit,
    onRemove: ((note: Int) -> Unit)?,
    onDismiss: () -> Unit,
) {
    val adding = notes.isEmpty()
    val tines = loaded.instrument.tines
    // A tab can't do without labels: without them, digits.
    val mode = if (labelMode == LabelMode.NONE) LabelMode.DIGITS else labelMode
    fun label(tine: Int) = tineLabel(tines[tine], mode, lang, middleOctave)
    var note by remember(notes) { mutableIntStateOf(0) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(if (adding) R.string.note_add_title else R.string.note_edit_title)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (notes.size > 1) {
                    Text(stringResource(R.string.note_edit_chord))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        notes.forEachIndexed { j, n ->
                            FilterChip(selected = note == j, onClick = { note = j }, label = { Text(label(n.tine)) })
                        }
                    }
                }
                Text(stringResource(if (adding) R.string.note_add_hint else R.string.note_edit_hint))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    // Low to high, as notes are read.
                    tines.sortedBy { it.pitch }.forEach { tine ->
                        val current = tine.index == notes.getOrNull(note)?.tine
                        val inChord = !current && notes.any { it.tine == tine.index }
                        val onClick = { if (!current) onPick(note, tine.index) else onDismiss() }
                        if (current) {
                            Button(onClick = onClick, contentPadding = TineButtonPadding) { Text(label(tine.index)) }
                        } else {
                            OutlinedButton(onClick = onClick, enabled = !inChord, contentPadding = TineButtonPadding) {
                                Text(label(tine.index))
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { onRemove?.let { TextButton(onClick = { it(note) }) { Text(stringResource(R.string.note_remove)) } } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

private val TineButtonPadding = PaddingValues(horizontal = 8.dp)

/** A number set with − / + buttons and a slider, e.g. the playback tempo or the metronome's. */
@Composable
private fun ValueDialog(
    title: String,
    valueText: String,
    value: Int,
    range: IntRange,
    step: Int,
    onValueChange: (Int) -> Unit,
    onDismiss: () -> Unit,
    showValue: Boolean = true,
    header: @Composable () -> Unit = {},
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                header()
                if (showValue) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        TextButton(onClick = { onValueChange((value - step).coerceAtLeast(range.first)) }) {
                            Text("−", style = MaterialTheme.typography.headlineMedium)
                        }
                        Text(valueText, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(horizontal = 16.dp))
                        TextButton(onClick = { onValueChange((value + step).coerceAtMost(range.last)) }) {
                            Text("+", style = MaterialTheme.typography.headlineMedium)
                        }
                    }
                    Slider(
                        value = value.toFloat(),
                        onValueChange = { onValueChange((it / step).roundToInt() * step) },
                        valueRange = range.first.toFloat()..range.last.toFloat(),
                        // Tick marks only for coarse steps: one per beat per minute would blur into a line.
                        steps = if (step > 1) (range.last - range.first) / step - 1 else 0,
                    )
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.ok)) } },
    )
}

private const val MIN_TEMPO = 25
private const val MAX_TEMPO = 150
private const val TEMPO_STEP = 5
private const val MIN_BPM = 30
private const val MAX_BPM = 240
