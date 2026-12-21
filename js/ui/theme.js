// Colors drawn by scripts (the Hero canvas, the tab's octave colors); the same as app.css's.

export const PRIMARY = "#ffc46b";
export const ON_SURFACE_VARIANT = "#cfc4b8";

/** Note colors by octave, from the lowest (written with a comma) up. */
const OCTAVE_COLORS = { below: "#7ec8ff", middle: "#f2ebe3", above: "#ffc46b", twoAbove: "#ff8fb8" };

export function octaveColor(shift) {
  if (shift < 0) return OCTAVE_COLORS.below;
  if (shift === 0) return OCTAVE_COLORS.middle;
  if (shift === 1) return OCTAVE_COLORS.above;
  return OCTAVE_COLORS.twoAbove;
}

export const PLAYED_COLOR = "#5bd46a";
export const OFF_TIME_COLOR = "#f2b33d";
export const WRONG_COLOR = "#e5484d";

/** Exact green, early or late amber, missed red: the colors of a note's grade everywhere. */
export function gradeColor(grade) {
  if (grade === "exact") return PLAYED_COLOR;
  if (grade === "early" || grade === "late") return OFF_TIME_COLOR;
  return WRONG_COLOR;
}

/** [color] (#rrggbb) with [alpha]. */
export function withAlpha(color, alpha) {
  const n = parseInt(color.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
