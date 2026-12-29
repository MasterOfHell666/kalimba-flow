package com.kalimbaflow.ui

import android.app.LocaleManager
import android.os.Build
import android.os.LocaleList
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.kalimbaflow.R
import com.kalimbaflow.core.InstrumentDef
import com.kalimbaflow.core.LabelMode
import com.kalimbaflow.data.Settings
import kotlin.math.roundToInt

/**
 * Settings as a dialog, so they can be changed over a playing song without leaving it.
 * [onCalibrate] fits the Hero lanes to the open song's kalimba; without a song there is none.
 * [instruments] are the kalimbas to choose from; none over an open song, which is already laid out
 * on one of them.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsDialog(
    settings: Settings,
    onDismiss: () -> Unit,
    instruments: List<InstrumentDef> = emptyList(),
    onCalibrate: (() -> Unit)? = null,
) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            shape = MaterialTheme.shapes.large,
            color = MaterialTheme.colorScheme.surfaceContainerHigh,
            modifier = Modifier.widthIn(max = 640.dp).padding(24.dp),
        ) {
            Column(
                Modifier.verticalScroll(rememberScrollState()).padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(stringResource(R.string.settings), style = MaterialTheme.typography.headlineSmall)

                if (instruments.isNotEmpty()) {
                    val lang = currentLang()
                    Text(stringResource(R.string.my_kalimba), style = MaterialTheme.typography.titleMedium)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        instruments.forEach { instrument ->
                            FilterChip(
                                selected = settings.instrument == instrument.id,
                                onClick = { settings.updateInstrument(instrument.id) },
                                label = { Text(instrument.name.get(lang)) },
                            )
                        }
                    }
                }

                Text(stringResource(R.string.note_labels), style = MaterialTheme.typography.titleMedium)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(
                        LabelMode.DIGITS to R.string.labels_digits,
                        LabelMode.LETTERS to R.string.labels_letters,
                        LabelMode.SOLFEGE to R.string.labels_solfege,
                        LabelMode.NONE to R.string.labels_none,
                    ).forEach { (mode, label) ->
                        FilterChip(
                            selected = settings.labelMode == mode,
                            onClick = { settings.updateLabelMode(mode) },
                            label = { Text(stringResource(label)) },
                        )
                    }
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.octave_colors), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    Switch(checked = settings.octaveColors, onCheckedChange = settings::updateOctaveColors)
                }

                Text(stringResource(R.string.tab_font_size), style = MaterialTheme.typography.titleMedium)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Slider(
                        value = settings.tabFontSize,
                        onValueChange = { settings.updateTabFontSize(it.roundToInt().toFloat()) },
                        valueRange = 18f..56f,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        buildAnnotatedString {
                            // The octave marks tightened as in the tab.
                            listOf("1" to "", "2" to "’", "6" to ",").forEachIndexed { i, (name, mark) ->
                                if (i > 0) append(' ')
                                append(name)
                                withStyle(SpanStyle(letterSpacing = (-0.4).em)) { append(mark) }
                            }
                        },
                        fontFamily = FontFamily.Monospace,
                        fontSize = settings.tabFontSize.sp,
                        modifier = Modifier.padding(start = 16.dp),
                    )
                }

                Text(stringResource(R.string.hero_font_size), style = MaterialTheme.typography.titleMedium)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Slider(
                        value = settings.heroFontSize,
                        onValueChange = { settings.updateHeroFontSize(it.roundToInt().toFloat()) },
                        valueRange = 8f..32f,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        "${settings.heroFontSize.roundToInt()} sp",
                        style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier.padding(start = 16.dp),
                    )
                }

                Text(
                    stringResource(R.string.fall_time, "%.1f".format(settings.fallSeconds)),
                    style = MaterialTheme.typography.titleMedium,
                )
                Slider(
                    value = settings.fallSeconds,
                    onValueChange = { settings.updateFallSeconds((it * 2).roundToInt() / 2f) },
                    valueRange = 1f..6f,
                    steps = 9,
                )

                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.approach_glow), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    Switch(checked = settings.approachGlow, onCheckedChange = settings::updateApproachGlow)
                }

                if (onCalibrate != null) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(stringResource(R.string.calibration_lanes), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                        OutlinedButton(onClick = onCalibrate, modifier = Modifier.padding(start = 16.dp)) {
                            Icon(CalibrationIcon, null, Modifier.size(18.dp))
                            Text(stringResource(R.string.calibration), modifier = Modifier.padding(start = 8.dp))
                        }
                    }
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.skip_leading_pause), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    Switch(checked = settings.skipLeadingPause, onCheckedChange = settings::updateSkipLeadingPause)
                }

                MaxPauseField(settings)

                Text(stringResource(R.string.microphone), style = MaterialTheme.typography.titleLarge)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.mic_song_sound), style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    Switch(checked = settings.micSongSound, onCheckedChange = settings::updateMicSongSound)
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(stringResource(R.string.mode_waiting), style = MaterialTheme.typography.titleMedium)
                        Text(
                            stringResource(R.string.mode_waiting_hint),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Switch(checked = settings.practiceWaiting, onCheckedChange = settings::updatePracticeWaiting)
                }
                Text(stringResource(R.string.mic_sensitivity), style = MaterialTheme.typography.titleMedium)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Slider(
                        value = settings.micSensitivity,
                        onValueChange = { settings.updateMicSensitivity((it * 10).roundToInt() / 10f) },
                        valueRange = 0f..1f,
                        steps = 9,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        "${(settings.micSensitivity * 10).roundToInt()}",
                        style = MaterialTheme.typography.titleMedium,
                        modifier = Modifier.padding(start = 16.dp),
                    )
                }
                Text(stringResource(R.string.mic_latency, settings.micLatencyMs), style = MaterialTheme.typography.titleMedium)
                Text(
                    stringResource(R.string.mic_latency_hint),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Slider(
                    value = settings.micLatencyMs.toFloat(),
                    onValueChange = { settings.updateMicLatency((it / LATENCY_STEP).roundToInt() * LATENCY_STEP) },
                    valueRange = MIN_LATENCY.toFloat()..MAX_LATENCY.toFloat(),
                )

                if (Build.VERSION.SDK_INT >= 33) LanguageChoice()

                TextButton(onClick = onDismiss, modifier = Modifier.align(Alignment.End)) { Text(stringResource(R.string.ok)) }
            }
        }
    }
}

/** The longest pause in dashes, typed as a number; a value that is not a whole number in range is not saved. */
@Composable
private fun MaxPauseField(settings: Settings) {
    var text by remember { mutableStateOf(settings.maxPauseDashes.toString()) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.max_pause), style = MaterialTheme.typography.titleMedium)
            Text(
                stringResource(R.string.max_pause_hint),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        OutlinedTextField(
            value = text,
            onValueChange = { new ->
                text = new
                parsePause(new)?.let(settings::updateMaxPauseDashes)
            },
            isError = parsePause(text) == null,
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            modifier = Modifier.padding(start = 16.dp).width(96.dp),
        )
    }
}

private fun parsePause(text: String) = text.trim().toIntOrNull()?.takeIf { it in MIN_PAUSE..MAX_PAUSE }

const val MIN_LATENCY = -200
const val MAX_LATENCY = 400
private const val LATENCY_STEP = 10

private const val MIN_PAUSE = 1
private const val MAX_PAUSE = 64

/** Per-app language (Android 13+); the activity is recreated with the new language. */
@Composable
private fun LanguageChoice() {
    if (Build.VERSION.SDK_INT < 33) return
    val manager = LocalContext.current.getSystemService(LocaleManager::class.java)
    val current = manager.applicationLocales.toLanguageTags()
    Text(stringResource(R.string.language), style = MaterialTheme.typography.titleMedium)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
        listOf("" to stringResource(R.string.language_system), "ru" to "Русский", "en" to "English").forEach { (tag, label) ->
            FilterChip(
                selected = current == tag,
                onClick = {
                    manager.applicationLocales = if (tag.isEmpty()) LocaleList.getEmptyLocaleList() else LocaleList.forLanguageTags(tag)
                },
                label = { Text(label) },
            )
        }
    }
}
