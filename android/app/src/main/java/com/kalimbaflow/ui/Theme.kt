package com.kalimbaflow.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val Colors = darkColorScheme(
    primary = Color(0xFFFFC46B),
    onPrimary = Color(0xFF2B1E14),
    primaryContainer = Color(0xFF5A3F22),
    onPrimaryContainer = Color(0xFFFFE2B8),
    secondary = Color(0xFF9CC8E8),
    background = Color(0xFF15120F),
    surface = Color(0xFF15120F),
    surfaceVariant = Color(0xFF2A2520),
    surfaceContainer = Color(0xFF221E1A),
    surfaceContainerHigh = Color(0xFF2A2520),
    onSurface = Color(0xFFF2EBE3),
    onSurfaceVariant = Color(0xFFCFC4B8),
)

/** Note colors by octave, from the lowest (written with a comma) up. */
object OctaveColors {
    val below = Color(0xFF7EC8FF)
    val middle = Color(0xFFF2EBE3)
    val above = Color(0xFFFFC46B)
    val twoAbove = Color(0xFFFF8FB8)

    fun of(shift: Int): Color = when {
        shift < 0 -> below
        shift == 0 -> middle
        shift == 1 -> above
        else -> twoAbove
    }
}

@Composable
fun KalimbaTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = Colors, content = content)
}
