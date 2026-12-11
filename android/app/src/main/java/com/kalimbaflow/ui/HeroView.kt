package com.kalimbaflow.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.kalimbaflow.R
import com.kalimbaflow.core.Grade
import com.kalimbaflow.core.LabelMode
import com.kalimbaflow.core.LoadedSong
import com.kalimbaflow.core.Performance
import com.kalimbaflow.core.octaveShift
import com.kalimbaflow.core.tineLabel
import com.kalimbaflow.data.LaneCalibration
import kotlin.math.roundToInt

private val LaneColor = Color(0xFF221E1A)
private val LaneColorAlt = Color(0xFF1B1815)
private val HitZoneColor = Color(0x33FFC46B)
private val NoteTextColor = Color(0xFF15120F)

/** How long a lane glows after its note reaches the hit line, in song seconds. */
private const val GLOW_SECONDS = 0.3

/** How long the hit strip of a tine lights up after the microphone heard it, in nanoseconds. */
private const val HEARD_NANOS = 400_000_000L

/** How long a note's grade shows over the hit line, in nanoseconds. */
private const val GRADE_NANOS = 700_000_000L

/**
 * Hero-mode (REQUIREMENTS.md, section 4): notes fall down lanes that lie over the real tines and
 * reach the bottom edge of the screen when the tine is to be plucked. A chord is several notes
 * on one row, joined by a line. The field is drawn from the engine's clock every frame without
 * recomposition.
 *
 * With a loop, only its notes are drawn once the position reaches [loopFrom], the start of the
 * pause before the loop: the notes before it are not played then.
 *
 * While the microphone listens ([performance] is given), a note heard played leaves the field and
 * its tine's strip lights up in the color of its grade, a chord once most of it is heard; a wrong
 * tine's strip lights up red. The grade shows over the hit line for a moment.
 */
@Composable
fun HeroView(
    loaded: LoadedSong,
    position: State<Double>,
    tempoFactor: Double,
    fallSeconds: Float,
    calibration: LaneCalibration,
    loopRange: IntRange?,
    loopFrom: Double,
    labelMode: LabelMode,
    /** Label text size in sp; the notes and the hit strip grow to fit it. */
    fontSize: Float,
    lang: String,
    middleOctave: Int,
    octaveColors: Boolean,
    /** The hit strip lights up under a falling note, brighter as it comes closer. */
    approachGlow: Boolean,
    performance: Performance?,
    /** Changes with [performance], to redraw. */
    revision: State<Int>,
    /** The screen frame's time, System.nanoTime(), while the microphone listens. */
    clock: State<Long>,
    calibrating: Boolean,
    onCalibrationChange: (LaneCalibration) -> Unit,
    onCalibrationDone: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val events = loaded.song.events
    val tines = loaded.instrument.tines
    val eventSeconds = remember(loaded) { DoubleArray(events.size) { loaded.tempoMap.secondsAt(events[it].beat) } }
    val metrics = LocalContext.current.resources.displayMetrics
    val pxPerMm = metrics.xdpi / 25.4f
    val textMeasurer = rememberTextMeasurer()
    val primary = MaterialTheme.colorScheme.primary
    val dim = MaterialTheme.colorScheme.onSurfaceVariant
    val currentCalibration by rememberUpdatedState(calibration)
    val closeness = remember(tines.size) { FloatArray(tines.size) } // per tine, filled on every frame
    val gradeNames = Grade.entries.map { stringResource(gradeName(it)) }
    val gradeLabels = remember(gradeNames) {
        gradeNames.map { textMeasurer.measure(it, TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Bold), softWrap = false) }
    }

    BoxWithConstraints(modifier.fillMaxSize()) {
        val widthPx = constraints.maxWidth.toFloat()
        // A screen narrower than the tines (a folded phone, portrait) can't lie over them: the lanes
        // fill the screen instead, the calibration waits for a screen it fits.
        val calibratedWidth = calibration.widthMm * pxPerMm
        val fits = calibratedWidth <= widthPx
        val blockWidth = if (fits) calibratedWidth else widthPx
        val laneWidth = blockWidth / tines.size
        val blockLeft = if (fits) (widthPx - blockWidth) / 2 + calibration.offsetMm * pxPerMm else 0f
        val showLabels = labelMode != LabelMode.NONE || calibrating
        val density = LocalDensity.current
        val padding = with(density) { TEXT_PADDING.toPx() }

        // Text layouts per tine, made once for this size rather than on every frame. A size whose
        // widest label doesn't fit a lane is scaled down to fit it.
        val labels: List<TextLayoutResult> = remember(laneWidth, labelMode, fontSize, lang, calibrating) {
            val mode = if (labelMode == LabelMode.NONE) LabelMode.DIGITS else labelMode
            fun measure(size: Float) = tines.map { tine ->
                textMeasurer.measure(
                    tineLabel(tine, mode, lang, middleOctave),
                    // The line as tall as the font, without the spacing above and below it, so a note
                    // fits its text closely.
                    TextStyle(
                        fontSize = size.sp,
                        fontWeight = FontWeight.Bold,
                        lineHeight = 1.em,
                        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.Both),
                    ),
                    softWrap = false,
                )
            }
            val chosen = measure(fontSize)
            val widest = chosen.maxOf { it.size.width }
            val room = laneWidth - 2 * padding
            if (widest <= room) chosen else measure(fontSize * room / widest)
        }
        val textWidth = if (showLabels) labels.maxOf { it.size.width } else 0
        val textHeight = if (showLabels) labels.maxOf { it.size.height } else 0
        val noteHeight = maxOf(laneWidth * 0.55f, with(density) { 18.dp.toPx() }, textHeight + 2 * padding)
        val noteWidth = maxOf(laneWidth * 0.8f, textWidth + 2 * padding).coerceAtMost(laneWidth)
        val tineColors = remember(octaveColors, primary) {
            tines.map { if (octaveColors) OctaveColors.of(octaveShift(it, middleOctave)) else primary }
        }

        Canvas(
            Modifier
                .fillMaxSize()
                .pointerInput(calibrating) {
                    if (!calibrating) return@pointerInput
                    // Two fingers stretch or squeeze the block, a drag moves it.
                    detectTransformGestures { _, pan, zoom, _ ->
                        val c = currentCalibration
                        onCalibrationChange(
                            LaneCalibration(
                                widthMm = (c.widthMm * zoom).coerceIn(MIN_WIDTH_MM, MAX_WIDTH_MM),
                                offsetMm = c.offsetMm + pan.x / pxPerMm,
                            ),
                        )
                    }
                },
        ) {
            val hitY = size.height - noteHeight / 2 // a note's center when its tine is to be plucked
            val stripTop = size.height - noteHeight

            for (i in tines.indices) {
                val x = blockLeft + i * laneWidth
                drawRect(if (i % 2 == 0) LaneColor else LaneColorAlt, Offset(x, 0f), Size(laneWidth, size.height))
                if (calibrating) {
                    drawLine(primary.copy(alpha = 0.5f), Offset(x + laneWidth / 2, 0f), Offset(x + laneWidth / 2, size.height), 2f)
                }
            }
            drawRect(HitZoneColor, Offset(blockLeft, stripTop), Size(blockWidth, noteHeight))

            val beat = position.value
            val now = loaded.tempoMap.secondsAt(beat)
            val visibleFrom = if (loopRange != null && beat >= loopFrom) loopRange.first else 0
            val visibleTo = loopRange?.last ?: events.lastIndex
            val window = fallSeconds * tempoFactor // song seconds a note takes to fall
            if (approachGlow && !calibrating) {
                closeness.fill(0f)
                var i = firstAtOrAfter(eventSeconds, now).coerceAtLeast(visibleFrom)
                while (i <= visibleTo && i < events.size && eventSeconds[i] <= now + window) {
                    val c = (1 - (eventSeconds[i] - now) / window).toFloat()
                    events[i].notes.forEach { note -> closeness[note.tine] = maxOf(closeness[note.tine], c) }
                    i++
                }
                for (t in tines.indices) {
                    if (closeness[t] > 0f) {
                        drawRect(
                            tineColors[t].copy(alpha = 0.7f * closeness[t]),
                            Offset(blockLeft + t * laneWidth, stripTop),
                            Size(laneWidth, noteHeight),
                        )
                    }
                }
            }
            drawLine(primary, Offset(blockLeft, stripTop), Offset(blockLeft + blockWidth, stripTop), 3f)
            if (showLabels) {
                for (i in tines.indices) {
                    val label = labels[i]
                    val cx = blockLeft + (i + 0.5f) * laneWidth
                    drawText(
                        label,
                        color = when {
                            calibrating -> tineColors[i]
                            // Dark on a strip lit brightly enough.
                            approachGlow && closeness[i] > 0.5f -> NoteTextColor
                            else -> dim.copy(alpha = 0.7f)
                        },
                        topLeft = Offset(cx - label.size.width / 2f, hitY - label.size.height / 2f),
                    )
                }
            }
            if (calibrating) return@Canvas

            if (performance != null) {
                revision.value
                val frameTime = clock.value
                fun flash(tine: Int, color: Color, time: Long) {
                    val age = frameTime - time
                    if (age < 0 || age > HEARD_NANOS) return
                    drawRect(
                        color.copy(alpha = 0.8f * (1 - age.toFloat() / HEARD_NANOS)),
                        Offset(blockLeft + tine * laneWidth, stripTop),
                        Size(laneWidth, noteHeight),
                    )
                }
                var k = firstAtOrAfter(eventSeconds, now - HEARD_SPAN).coerceAtLeast(visibleFrom)
                while (k <= visibleTo && k < events.size && eventSeconds[k] <= now + window) {
                    val color = gradeColor(performance.grade(k) ?: Grade.EXACT)
                    events[k].notes.forEachIndexed { j, note -> flash(note.tine, color, performance.heardAt(k, j)) }
                    k++
                }
                performance.wrongNotes.forEach { flash(it.tine, WrongColor, it.time) }
            }

            val pxPerSecond = hitY / window
            var i = firstAtOrAfter(eventSeconds, now - GLOW_SECONDS).coerceAtLeast(visibleFrom)
            while (i <= visibleTo && i < events.size && eventSeconds[i] <= now + window) {
                val event = events[i]
                if (performance?.isPlayed(i) == true) {
                    i++
                    continue
                }
                val dt = eventSeconds[i] - now
                val y = (hitY - dt * pxPerSecond).toFloat()
                if (dt <= 0) {
                    // Just reached the line: the lanes glow, fading out.
                    val alpha = (1 - (-dt / GLOW_SECONDS)).toFloat().coerceIn(0f, 1f)
                    event.notes.forEach { note ->
                        drawRect(
                            tineColors[note.tine].copy(alpha = 0.35f * alpha),
                            Offset(blockLeft + note.tine * laneWidth, 0f),
                            Size(laneWidth, size.height),
                        )
                    }
                } else {
                    if (event.notes.size > 1) {
                        val a = blockLeft + (event.notes.minOf { it.tine } + 0.5f) * laneWidth
                        val b = blockLeft + (event.notes.maxOf { it.tine } + 0.5f) * laneWidth
                        drawLine(dim.copy(alpha = 0.6f), Offset(a, y), Offset(b, y), 4f)
                    }
                    event.notes.forEachIndexed { j, note ->
                        if (performance != null && performance.heardAt(i, j) != 0L) return@forEachIndexed
                        val cx = blockLeft + (note.tine + 0.5f) * laneWidth
                        drawRoundRect(
                            tineColors[note.tine],
                            Offset(cx - noteWidth / 2, y - noteHeight / 2),
                            Size(noteWidth, noteHeight),
                            CornerRadius(noteHeight / 2),
                        )
                        if (labelMode != LabelMode.NONE) {
                            val label = labels[note.tine]
                            drawText(label, NoteTextColor, Offset(cx - label.size.width / 2f, y - label.size.height / 2f))
                        }
                    }
                }
                i++
            }

            // Grades over the hit line, above the event's lowest-sounding tine.
            if (performance != null) {
                val frameTime = clock.value
                var k = firstAtOrAfter(eventSeconds, now - HEARD_SPAN).coerceAtLeast(visibleFrom)
                while (k <= visibleTo && k < events.size && eventSeconds[k] <= now + window) {
                    val grade = performance.grade(k)
                    val age = frameTime - performance.gradedAt(k)
                    if (grade != null && age in 0..GRADE_NANOS) {
                        val label = gradeLabels[grade.ordinal]
                        val cx = (blockLeft + (events[k].notes[0].tine + 0.5f) * laneWidth)
                            .coerceIn(blockLeft + label.size.width / 2f, blockLeft + blockWidth - label.size.width / 2f)
                        val rise = age.toFloat() / GRADE_NANOS
                        drawText(
                            label,
                            color = gradeColor(grade).copy(alpha = 1 - rise),
                            topLeft = Offset(cx - label.size.width / 2f, stripTop - label.size.height * (1.2f + rise)),
                        )
                    }
                    k++
                }
            }
        }

        if (calibrating) {
            CalibrationPanel(calibration, onCalibrationChange, onCalibrationDone, Modifier.align(Alignment.TopCenter))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CalibrationPanel(
    calibration: LaneCalibration,
    onChange: (LaneCalibration) -> Unit,
    onDone: () -> Unit,
    modifier: Modifier,
) {
    Surface(
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        shape = MaterialTheme.shapes.large,
        modifier = modifier.padding(16.dp).widthIn(max = 720.dp),
    ) {
        Column(Modifier.padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(stringResource(R.string.calibration_hint), style = MaterialTheme.typography.bodyLarge)
            // Two rows on a narrow screen.
            FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally)) {
                Stepper(
                    stringResource(R.string.calibration_width, calibration.widthMm.roundToInt()),
                    onMinus = { onChange(calibration.copy(widthMm = (calibration.widthMm - 1).coerceAtLeast(MIN_WIDTH_MM))) },
                    onPlus = { onChange(calibration.copy(widthMm = (calibration.widthMm + 1).coerceAtMost(MAX_WIDTH_MM))) },
                )
                Stepper(
                    stringResource(R.string.calibration_offset, "%+.1f".format(calibration.offsetMm)),
                    onMinus = { onChange(calibration.copy(offsetMm = calibration.offsetMm - 0.5f)) },
                    onPlus = { onChange(calibration.copy(offsetMm = calibration.offsetMm + 0.5f)) },
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { onChange(LaneCalibration.DEFAULT) }) { Text(stringResource(R.string.calibration_reset)) }
                Button(onClick = onDone) { Text(stringResource(R.string.calibration_done)) }
            }
        }
    }
}

@Composable
private fun Stepper(text: String, onMinus: () -> Unit, onPlus: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        TextButton(onClick = onMinus) { Text("−", style = MaterialTheme.typography.headlineSmall) }
        Text(text, style = MaterialTheme.typography.titleMedium)
        TextButton(onClick = onPlus) { Text("+", style = MaterialTheme.typography.headlineSmall) }
    }
}

/** The least room between a label and the edge of its note. */
private val TEXT_PADDING = 2.dp

/** Song seconds back from now where notes heard may still be lighting up: played late, at a slow tempo. */
private const val HEARD_SPAN = 2.0

private const val MIN_WIDTH_MM = 40f
private const val MAX_WIDTH_MM = 250f

/** Index of the first value at or after [x], or the array size. */
private fun firstAtOrAfter(values: DoubleArray, x: Double): Int {
    var lo = 0
    var hi = values.size
    while (lo < hi) {
        val mid = (lo + hi) ushr 1
        if (values[mid] < x) lo = mid + 1 else hi = mid
    }
    return lo
}
