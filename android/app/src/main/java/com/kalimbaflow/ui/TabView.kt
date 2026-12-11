package com.kalimbaflow.ui

import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.kalimbaflow.core.LabelMode
import com.kalimbaflow.core.LoadedSong
import com.kalimbaflow.core.OCTAVE_DOWN
import com.kalimbaflow.core.OCTAVE_UP
import com.kalimbaflow.core.Performance
import com.kalimbaflow.core.TabItem
import com.kalimbaflow.core.octaveShift
import com.kalimbaflow.core.tineLabel
import kotlinx.coroutines.flow.distinctUntilChanged

private val HighlightColor = Color(0xFF8A5A1E)
private val LoopColor = Color(0xFF4FA3E0)

/** How long the highlight stays red after a wrong note, in nanoseconds. */
private const val WRONG_NANOS = 400_000_000L
private const val EPS = 1e-6

/**
 * One measure as a single text; [starts]/[ends] are the character range of each of its items.
 * Backgrounds are drawn, not text spans, so the playback highlight can go on top of the loop band:
 * [loopFrom] until [loopTo] is the loop's character range here (-1 if none), [picked] the item
 * chosen as the loop start.
 */
private class MeasureText(
    val text: AnnotatedString,
    val firstItem: Int,
    val starts: IntArray,
    val ends: IntArray,
    val loopFrom: Int,
    val loopTo: Int,
    val picked: Int,
    val isNote: BooleanArray,
    /** The song event of each item, -1 for a dash. */
    val events: IntArray,
)

/**
 * The tab (REQUIREMENTS.md, section 5): measures flow into lines, the rhythm is the spacing of
 * notes and dashes, as in the converter's text. The item being heard is filled (a whole chord,
 * brackets included), and the view scrolls to keep it in the upper part of the screen.
 *
 * While the microphone listens ([performance] is given), the notes graded take the color of their
 * grade (green when played in waiting mode), and the highlight turns red for a moment on a wrong note.
 *
 * A tap reaches notes only; a long press reaches dashes too, to put a note in a pause.
 *
 * Each measure is one Text: a composable per note made opening a long song visibly slow.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TabView(
    measures: List<List<TabItem>>,
    loaded: LoadedSong,
    position: State<Double>,
    loopRange: IntRange?,
    loopOn: Boolean,
    pickedFirst: Int,
    labelMode: LabelMode,
    lang: String,
    middleOctave: Int,
    octaveColors: Boolean,
    fontSize: Float,
    performance: Performance?,
    /** Changes with [performance], to redraw. */
    revision: State<Int>,
    /** The screen frame's time, System.nanoTime(), while the microphone listens. */
    clock: State<Long>,
    /** While a loop is being chosen the tab doesn't scroll by itself: the user is looking for a note in it. */
    autoScroll: Boolean,
    onNoteTap: (event: Int) -> Unit,
    onLongPress: (item: TabItem) -> Unit,
    modifier: Modifier = Modifier,
) {
    val events = loaded.song.events
    val flat = remember(measures) { measures.flatten() }
    val beats = remember(flat) { DoubleArray(flat.size) { flat[it].beat } }
    val measureOfItem = remember(measures) { measures.flatMapIndexed { m, items -> List(items.size) { m } } }
    // Recomputed only when the heard item changes, not on every frame of the clock.
    val current = remember(beats) { derivedStateOf { lastAtOrBefore(beats, position.value) } }

    val defaultColor = MaterialTheme.colorScheme.onSurface
    val dashColor = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f)
    val pickColor = MaterialTheme.colorScheme.primary
    val texts = remember(measures, loopRange, pickedFirst, octaveColors, defaultColor) {
        val loopStart = loopRange?.let { events[it.first].beat }
        val loopEnd = loopRange?.let { range -> range.maxOf { events[it].end } }
        var firstItem = 0
        measures.mapIndexed { m, items ->
            val starts = IntArray(items.size)
            val ends = IntArray(items.size)
            val isNote = BooleanArray(items.size) { items[it].isNote }
            val itemEvents = IntArray(items.size) { if (items[it].isNote) items[it].event else -1 }
            var loopFrom = -1
            var loopTo = -1
            var picked = -1
            val text = buildAnnotatedString {
                items.forEachIndexed { k, item ->
                    val inLoop = loopStart != null && loopEnd != null &&
                        item.beat >= loopStart - EPS && item.beat < loopEnd - EPS
                    if (inLoop && loopFrom < 0) loopFrom = length
                    if (item.isNote && item.event == pickedFirst) picked = k
                    starts[k] = length
                    if (item.isNote) {
                        appendNote(loaded, item.event, labelMode, lang, middleOctave, octaveColors, defaultColor)
                    } else {
                        withStyle(SpanStyle(color = dashColor)) { append(item.text) }
                    }
                    ends[k] = length
                    if (!item.joinNext) append(' ')
                    if (inLoop) loopTo = length
                }
                if (m < measures.lastIndex) withStyle(SpanStyle(color = dashColor)) { append("| ") }
            }
            MeasureText(text, firstItem, starts, ends, loopFrom, loopTo, picked, isNote, itemEvents).also { firstItem += items.size }
        }
    }

    val scroll = rememberScrollState()
    val measureTops = remember(measures) { FloatArray(measures.size) }
    var viewport by remember { mutableIntStateOf(0) }
    LaunchedEffect(measures, autoScroll) {
        if (!autoScroll) return@LaunchedEffect
        snapshotFlow { current.value.let { if (it < 0) -1 else measureOfItem[it] } }
            .distinctUntilChanged()
            .collect { m ->
                if (m < 0 || viewport == 0) return@collect
                val y = measureTops[m]
                val top = scroll.value
                if (y < top + viewport * 0.05f || y > top + viewport * 0.55f) {
                    scroll.animateScrollTo((y - viewport * 0.2f).toInt().coerceAtLeast(0))
                }
            }
    }

    val style = TextStyle(fontFamily = FontFamily.Monospace, fontSize = fontSize.sp, lineHeight = (fontSize * 1.5f).sp)
    Box(
        modifier
            .fillMaxWidth()
            .onSizeChanged { viewport = it.height }
            .verticalScroll(scroll),
    ) {
        FlowRow(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
        ) {
            texts.forEachIndexed { m, measure ->
                MeasureView(
                    measure, current, style, defaultColor, loopOn, pickColor, performance, revision, clock,
                    onTap = { k -> onNoteTap(measures[m][k].event) },
                    onLongPress = { k -> onLongPress(measures[m][k]) },
                    modifier = Modifier.onGloballyPositioned { measureTops[m] = it.positionInParent().y })
            }
        }
    }
}

@Composable
private fun MeasureView(
    measure: MeasureText,
    current: State<Int>,
    style: TextStyle,
    color: Color,
    loopOn: Boolean,
    pickColor: Color,
    performance: Performance?,
    revision: State<Int>,
    clock: State<Long>,
    onTap: (item: Int) -> Unit,
    onLongPress: (item: Int) -> Unit,
    modifier: Modifier,
) {
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    Text(
        text = measure.text,
        style = style,
        color = color,
        softWrap = false,
        onTextLayout = { layout = it },
        modifier = modifier
            // Read in the draw phase: a new highlight redraws one measure, it doesn't recompose the tab.
            .drawBehind {
                val l = layout ?: return@drawBehind
                val radius = CornerRadius(6.dp.toPx())
                fun fill(from: Int, to: Int, color: Color, pad: Float = 0f) {
                    val box = l.getPathForRange(from, to).getBounds()
                    drawRoundRect(color, Offset(box.left - pad, box.top), Size(box.width + 2 * pad, box.height), radius)
                }
                if (measure.loopFrom >= 0) fill(measure.loopFrom, measure.loopTo, LoopColor.copy(alpha = if (loopOn) 0.3f else 0.12f))
                if (measure.picked >= 0) fill(measure.starts[measure.picked], measure.ends[measure.picked], pickColor.copy(alpha = 0.45f))
                if (performance != null) {
                    revision.value
                    for (j in measure.events.indices) {
                        val e = measure.events[j]
                        if (e < 0) continue
                        // Waiting mode grades nothing: a note played is just played.
                        val color = performance.grade(e)?.let(::gradeColor) ?: PlayedColor.takeIf { performance.isPlayed(e) } ?: continue
                        fill(measure.starts[j], measure.ends[j], color.copy(alpha = 0.35f))
                    }
                }
                val k = current.value - measure.firstItem
                if (k >= 0 && k < measure.starts.size) {
                    // Only the measure being played follows the clock.
                    val wrong = performance?.wrongNotes?.lastOrNull()?.let { clock.value - it.time < WRONG_NANOS } == true
                    fill(measure.starts[k], measure.ends[k], if (wrong) WrongColor else HighlightColor, 2.dp.toPx())
                }
            }
            .pointerInput(measure) {
                // The note (or, with [dashes], the item) nearest to the finger, if it is within a
                // character of it: a note can be a single narrow character, and the offset under
                // a finger is a cursor position, which on the right half of a character already
                // belongs to the next item.
                fun itemAt(position: Offset, dashes: Boolean): Int? {
                    val l = layout ?: return null
                    val reach = l.getBoundingBox(0).width
                    var best: Int? = null
                    var bestDistance = Float.MAX_VALUE
                    for (k in measure.starts.indices) {
                        if (!dashes && !measure.isNote[k]) continue
                        val left = l.getBoundingBox(measure.starts[k]).left
                        val right = l.getBoundingBox(measure.ends[k] - 1).right
                        val distance = maxOf(left - position.x, position.x - right, 0f)
                        if (distance < bestDistance) {
                            best = k
                            bestDistance = distance
                        }
                    }
                    return best?.takeIf { bestDistance <= reach }
                }
                detectTapGestures(
                    onTap = { position -> itemAt(position, dashes = false)?.let(onTap) },
                    onLongPress = { position -> itemAt(position, dashes = true)?.let(onLongPress) },
                )
            },
    )
}

/** A note or chord with octave colors; notes moved or replaced by the converter are underlined. */
private fun AnnotatedString.Builder.appendNote(
    loaded: LoadedSong,
    event: Int,
    labelMode: LabelMode,
    lang: String,
    middleOctave: Int,
    octaveColors: Boolean,
    defaultColor: Color,
) {
    val notes = loaded.song.events[event].notes
    val chord = notes.size > 1
    if (chord) append("(")
    notes.forEachIndexed { i, note ->
        if (i > 0) append(" ")
        val tine = loaded.instrument.tines[note.tine]
        val span = SpanStyle(
            color = if (octaveColors) OctaveColors.of(octaveShift(tine, middleOctave)) else defaultColor,
            textDecoration = if (note.status != null && note.status != "exact") TextDecoration.Underline else null,
        )
        val label = tineLabel(tine, labelMode, lang, middleOctave)
        val name = label.trimEnd(OCTAVE_UP[0], OCTAVE_DOWN[0])
        withStyle(span) {
            append(name)
            // In a monospace font a mark takes a whole cell and drifts off its note: "1 ’". Pull it in.
            withStyle(SpanStyle(letterSpacing = (-0.4).em)) { append(label.substring(name.length)) }
        }
    }
    if (chord) append(")")
}

/** Index of the last item starting at or before [beat], or -1. */
private fun lastAtOrBefore(beats: DoubleArray, beat: Double): Int {
    var lo = 0
    var hi = beats.size - 1
    var found = -1
    while (lo <= hi) {
        val mid = (lo + hi) ushr 1
        if (beats[mid] <= beat + EPS) {
            found = mid
            lo = mid + 1
        } else {
            hi = mid - 1
        }
    }
    return found
}
