package com.kalimbaflow.ui

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

// Icons missing from material-icons-core; the extended set is too large to pull in for a few icons.

private fun icon(name: String, block: androidx.compose.ui.graphics.vector.PathBuilder.() -> Unit): ImageVector =
    ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f)
        .path(fill = SolidColor(Color.Black), pathBuilder = block)
        .build()

val PauseIcon: ImageVector = icon("Pause") {
    moveTo(6f, 5f); horizontalLineTo(10f); verticalLineTo(19f); horizontalLineTo(6f); close()
    moveTo(14f, 5f); horizontalLineTo(18f); verticalLineTo(19f); horizontalLineTo(14f); close()
}

val ToStartIcon: ImageVector = icon("ToStart") {
    moveTo(6f, 6f); horizontalLineTo(8f); verticalLineTo(18f); horizontalLineTo(6f); close()
    moveTo(9.5f, 12f); lineTo(18f, 6f); verticalLineTo(18f); close()
}

val LoopIcon: ImageVector = icon("Loop") {
    moveTo(7f, 7f); horizontalLineTo(17f); verticalLineTo(10f); lineTo(21f, 6f); lineTo(17f, 2f); verticalLineTo(5f)
    horizontalLineTo(5f); verticalLineTo(11f); horizontalLineTo(7f); close()
    moveTo(17f, 17f); horizontalLineTo(7f); verticalLineTo(14f); lineTo(3f, 18f); lineTo(7f, 22f); verticalLineTo(19f)
    horizontalLineTo(19f); verticalLineTo(13f); horizontalLineTo(17f); close()
}

/** A pyramid metronome: the body with a cut-out window and a tilted pendulum. */
val MetronomeIcon: ImageVector = ImageVector.Builder("Metronome", 24.dp, 24.dp, 24f, 24f)
    .path(fill = SolidColor(Color.Black), pathFillType = PathFillType.EvenOdd) {
        moveTo(9f, 2.5f); horizontalLineTo(15f); lineTo(19.5f, 21.5f); horizontalLineTo(4.5f); close()
        moveTo(10.9f, 6f); horizontalLineTo(13.1f); lineTo(15.9f, 18.5f); horizontalLineTo(8.1f); close()
        moveTo(11.2f, 17.5f); horizontalLineTo(12.8f); lineTo(17.8f, 6.6f); lineTo(16.6f, 6f); close()
    }
    .build()

/** A microphone: the capsule, its holder and the stand. */
val MicIcon: ImageVector = icon("Mic") {
    moveTo(9f, 3f); horizontalLineTo(15f); verticalLineTo(13f); horizontalLineTo(9f); close()
    moveTo(5f, 10f); horizontalLineTo(7f); verticalLineTo(12f); curveTo(7f, 14.8f, 9.2f, 17f, 12f, 17f)
    curveTo(14.8f, 17f, 17f, 14.8f, 17f, 12f); verticalLineTo(10f); horizontalLineTo(19f); verticalLineTo(12f)
    curveTo(19f, 15.5f, 16.4f, 18.4f, 13f, 18.9f); verticalLineTo(21f); horizontalLineTo(11f); verticalLineTo(18.9f)
    curveTo(7.6f, 18.4f, 5f, 15.5f, 5f, 12f); close()
}

/** Kalimba tines over a two-way arrow: fitting the lanes to the tines. */
val CalibrationIcon: ImageVector = icon("Calibration") {
    moveTo(3.2f, 8f); horizontalLineTo(4.8f); verticalLineTo(14f); horizontalLineTo(3.2f); close()
    moveTo(7.2f, 5.5f); horizontalLineTo(8.8f); verticalLineTo(14f); horizontalLineTo(7.2f); close()
    moveTo(11.2f, 3f); horizontalLineTo(12.8f); verticalLineTo(14f); horizontalLineTo(11.2f); close()
    moveTo(15.2f, 5.5f); horizontalLineTo(16.8f); verticalLineTo(14f); horizontalLineTo(15.2f); close()
    moveTo(19.2f, 8f); horizontalLineTo(20.8f); verticalLineTo(14f); horizontalLineTo(19.2f); close()
    moveTo(2f, 19.5f); lineTo(6f, 16.5f); verticalLineTo(18.75f); horizontalLineTo(18f); verticalLineTo(16.5f)
    lineTo(22f, 19.5f); lineTo(18f, 22.5f); verticalLineTo(20.25f); horizontalLineTo(6f); verticalLineTo(22.5f); close()
}

/** Bars from long to short: the order of a list. */
val SortIcon: ImageVector = icon("Sort") {
    moveTo(3f, 6f); horizontalLineTo(21f); verticalLineTo(8f); horizontalLineTo(3f); close()
    moveTo(3f, 11f); horizontalLineTo(15f); verticalLineTo(13f); horizontalLineTo(3f); close()
    moveTo(3f, 16f); horizontalLineTo(9f); verticalLineTo(18f); horizontalLineTo(3f); close()
}

/** A five-pointed star, its points from the top clockwise. */
private fun androidx.compose.ui.graphics.vector.PathBuilder.star() {
    for (i in 0 until 10) {
        val radius = if (i % 2 == 0) 10f else 4.2f
        val angle = -PI / 2 + i * PI / 5
        val x = 12f + radius * cos(angle).toFloat()
        val y = 12.8f + radius * sin(angle).toFloat()
        if (i == 0) moveTo(x, y) else lineTo(x, y)
    }
    close()
}

val StarIcon: ImageVector = icon("Star") { star() }

val StarOutlineIcon: ImageVector = ImageVector.Builder("StarOutline", 24.dp, 24.dp, 24f, 24f)
    .path(stroke = SolidColor(Color.Black), strokeLineWidth = 1.8f, strokeLineJoin = StrokeJoin.Round) { star() }
    .build()

/** An icon from the path data of a Material icon. */
private fun materialIcon(name: String, pathData: String): ImageVector =
    ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f)
        .addPath(addPathNodes(pathData), fill = SolidColor(Color.Black))
        .build()

val FileIcon: ImageVector = materialIcon(
    "File",
    "M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11z",
)

/** A note: the MIDI converter. */
val ConverterIcon: ImageVector = materialIcon(
    "Converter",
    "M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z",
)

/** A person: the user's own songs. */
val PersonIcon: ImageVector = materialIcon(
    "Person",
    "M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z",
)

val PersonOutlineIcon: ImageVector = materialIcon(
    "PersonOutline",
    "M12 5.9c1.16 0 2.1.94 2.1 2.1s-.94 2.1-2.1 2.1S9.9 9.16 9.9 8s.94-2.1 2.1-2.1m0 9c2.97 0 6.1 1.46 6.1 2.1v1.1H5.9V17c0-.64 3.13-2.1 6.1-2.1" +
        "M12 4C9.79 4 8 5.79 8 8s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm0 9c-2.67 0-8 1.34-8 4v3h16v-3c0-2.66-5.33-4-8-4z",
)

val UndoIcon: ImageVector = materialIcon(
    "Undo",
    "M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z",
)

val SaveIcon: ImageVector = materialIcon(
    "Save",
    "M17 3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V7l-4-4zm-5 16c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3zm3-10H5V5h10v4z",
)
