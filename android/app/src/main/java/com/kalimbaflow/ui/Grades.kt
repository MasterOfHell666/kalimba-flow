package com.kalimbaflow.ui

import androidx.compose.ui.graphics.Color
import com.kalimbaflow.R
import com.kalimbaflow.core.Grade

val PlayedColor = Color(0xFF5BD46A)
val OffTimeColor = Color(0xFFF2B33D)
val WrongColor = Color(0xFFE5484D)

/** Exact green, early or late amber, missed red: the colors of a note's grade everywhere. */
fun gradeColor(grade: Grade): Color = when (grade) {
    Grade.EXACT -> PlayedColor
    Grade.EARLY, Grade.LATE -> OffTimeColor
    Grade.MISSED -> WrongColor
}

fun gradeName(grade: Grade): Int = when (grade) {
    Grade.EXACT -> R.string.grade_exact
    Grade.EARLY -> R.string.grade_early
    Grade.LATE -> R.string.grade_late
    Grade.MISSED -> R.string.grade_missed
}
