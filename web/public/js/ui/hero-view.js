import { LabelMode, octaveShift, tineLabel } from "../core/tab.js";
import { DEFAULT_CALIBRATION } from "../data/settings.js";
import { h } from "./dom.js";
import { t } from "./i18n.js";
import { ON_SURFACE_VARIANT, PRIMARY, WRONG_COLOR, gradeColor, octaveColor, withAlpha } from "./theme.js";

const LANE_COLOR = "#221e1a";
const LANE_COLOR_ALT = "#1b1815";
const HIT_ZONE_COLOR = "rgba(255, 196, 107, 0.2)";
const NOTE_TEXT_COLOR = "#15120f";
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

/** How long a lane glows after its note reaches the hit line, in song seconds. */
const GLOW_SECONDS = 0.3;
/** How long the hit strip of a tine lights up after the microphone heard it, in milliseconds. */
const HEARD_MS = 400;
/** How long a note's grade shows over the hit line, in milliseconds. */
const GRADE_MS = 700;
/** Song seconds back from now where notes heard may still be lighting up: played late, at a slow tempo. */
const HEARD_SPAN = 2;
/** The least room between a label and the edge of its note, in CSS px. */
const TEXT_PADDING = 2;
const MIN_WIDTH_MM = 40;
const MAX_WIDTH_MM = 250;

/**
 * CSS pixels in a millimeter. A page can't learn the screen's physical density; this is the one of
 * current iPhones (460 ppi at 3x). The calibration's gestures fit the lanes to the real tines anyway.
 */
export const PX_PER_MM = 460 / 3 / 25.4;

/**
 * Hero (REQUIREMENTS.md, section 4; port of HeroView.kt): notes fall down lanes that lie over the
 * real tines and reach the bottom edge of the screen when the tine is to be plucked. A chord is
 * several notes on one row, joined by a line. The field is drawn on a canvas on every frame.
 *
 * With a loop, only its notes are drawn once the position reaches loopFrom, the start of the
 * pause before the loop: the notes before it are not played then.
 *
 * While the microphone listens (a performance is given), a note heard played leaves the field and
 * its tine's strip lights up in the color of its grade, a chord once most of it is heard; a wrong
 * tine's strip lights up red. The grade shows over the hit line for a moment.
 *
 * Returns { element, render(props), frame(position, now), dispose }.
 */
export function heroView({ onCalibrationChange, onCalibrationDone }) {
  const canvas = h("canvas", { class: "hero-canvas" });
  const panel = calibrationPanel(onCalibrationChange, onCalibrationDone);
  const element = h("div", { class: "hero" }, canvas, panel.element);
  const ctx = canvas.getContext("2d");

  let props = null;
  let width = 0;
  let height = 0;
  let layout = null;
  let layoutKey = null;

  const resize = new ResizeObserver(() => {
    const dpr = window.devicePixelRatio || 1;
    width = element.clientWidth;
    height = element.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layoutKey = null;
  });
  resize.observe(element);

  function render(next) {
    props = next;
    panel.show(props.calibrating, props.calibration);
  }

  /** The lanes and the labels for this size, made once rather than on every frame. */
  function computeLayout() {
    const { loaded, calibration, labelMode, fontSize, lang, middleOctave, calibrating, octaveColors } = props;
    const key = [width, loaded, calibration, labelMode, fontSize, lang, calibrating, octaveColors];
    if (layoutKey && key.every((value, i) => value === layoutKey[i])) return layout;
    layoutKey = key;
    const tines = loaded.instrument.tines;
    // A screen narrower than the tines (a phone in portrait) can't lie over them: the lanes fill
    // the screen instead, the calibration waits for a screen it fits.
    const calibratedWidth = calibration.widthMm * PX_PER_MM;
    const fits = calibratedWidth <= width;
    const blockWidth = fits ? calibratedWidth : width;
    const laneWidth = blockWidth / tines.length;
    const blockLeft = fits ? (width - blockWidth) / 2 + calibration.offsetMm * PX_PER_MM : 0;
    const showLabels = labelMode !== LabelMode.NONE || calibrating;

    // A size whose widest label doesn't fit a lane is scaled down to fit it.
    const mode = labelMode === LabelMode.NONE ? LabelMode.DIGITS : labelMode;
    const texts = tines.map((tine) => tineLabel(tine, mode, lang, middleOctave));
    let size = fontSize;
    ctx.font = `bold ${size}px ${FONT}`;
    const widest = Math.max(...texts.map((text) => ctx.measureText(text).width));
    const room = laneWidth - 2 * TEXT_PADDING;
    if (widest > room) size = (size * room) / widest;
    const font = `bold ${size}px ${FONT}`;
    ctx.font = font;
    const textWidth = showLabels ? Math.max(...texts.map((text) => ctx.measureText(text).width)) : 0;
    // The line as tall as the font, so a note fits its text closely.
    const textHeight = showLabels ? size : 0;
    const noteHeight = Math.max(laneWidth * 0.55, 18, textHeight + 2 * TEXT_PADDING);
    const noteWidth = Math.min(Math.max(laneWidth * 0.8, textWidth + 2 * TEXT_PADDING), laneWidth);
    const tineColors = tines.map((tine) => (octaveColors ? octaveColor(octaveShift(tine, middleOctave)) : PRIMARY));
    const eventSeconds = Float64Array.from(loaded.song.events, (e) => loaded.tempoMap.secondsAt(e.beat));
    layout = { blockWidth, laneWidth, blockLeft, showLabels, texts, font, noteHeight, noteWidth, tineColors, eventSeconds, closeness: new Float32Array(tines.length) };
    return layout;
  }

  function frame(position, now) {
    if (!props || width === 0 || height === 0) return;
    const { loaded, tempoFactor, fallSeconds, loopRange, loopFrom, labelMode, approachGlow, performance, calibrating } = props;
    const L = computeLayout();
    const { blockWidth, laneWidth, blockLeft, noteHeight, noteWidth, tineColors, eventSeconds, closeness } = L;
    const events = loaded.song.events;
    const tines = loaded.instrument.tines;

    ctx.clearRect(0, 0, width, height);
    const hitY = height - noteHeight / 2; // a note's center when its tine is to be plucked
    const stripTop = height - noteHeight;

    for (let i = 0; i < tines.length; i++) {
      const x = blockLeft + i * laneWidth;
      ctx.fillStyle = i % 2 === 0 ? LANE_COLOR : LANE_COLOR_ALT;
      ctx.fillRect(x, 0, laneWidth, height);
      if (calibrating) line(x + laneWidth / 2, 0, x + laneWidth / 2, height, withAlpha(PRIMARY, 0.5), 2);
    }
    ctx.fillStyle = HIT_ZONE_COLOR;
    ctx.fillRect(blockLeft, stripTop, blockWidth, noteHeight);

    const nowSeconds = loaded.tempoMap.secondsAt(position);
    const visibleFrom = loopRange && position >= loopFrom ? loopRange[0] : 0;
    const visibleTo = loopRange ? loopRange[1] : events.length - 1;
    const window = fallSeconds * tempoFactor; // song seconds a note takes to fall
    if (approachGlow && !calibrating) {
      closeness.fill(0);
      for (let i = Math.max(firstAtOrAfter(eventSeconds, nowSeconds), visibleFrom); i <= visibleTo && eventSeconds[i] <= nowSeconds + window; i++) {
        const c = 1 - (eventSeconds[i] - nowSeconds) / window;
        for (const note of events[i].notes) closeness[note.tine] = Math.max(closeness[note.tine], c);
      }
      for (let t = 0; t < tines.length; t++) {
        if (closeness[t] > 0) {
          ctx.fillStyle = withAlpha(tineColors[t], 0.7 * closeness[t]);
          ctx.fillRect(blockLeft + t * laneWidth, stripTop, laneWidth, noteHeight);
        }
      }
    }
    line(blockLeft, stripTop, blockLeft + blockWidth, stripTop, PRIMARY, 3);
    ctx.font = L.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (L.showLabels) {
      for (let i = 0; i < tines.length; i++) {
        if (calibrating) ctx.fillStyle = tineColors[i];
        // Dark on a strip lit brightly enough.
        else if (approachGlow && closeness[i] > 0.5) ctx.fillStyle = NOTE_TEXT_COLOR;
        else ctx.fillStyle = withAlpha(ON_SURFACE_VARIANT, 0.7);
        ctx.fillText(L.texts[i], blockLeft + (i + 0.5) * laneWidth, hitY);
      }
    }
    if (calibrating) return;

    if (performance) {
      const flash = (tine, color, time) => {
        const age = now - time;
        if (time === 0 || age < 0 || age > HEARD_MS) return;
        ctx.fillStyle = withAlpha(color, 0.8 * (1 - age / HEARD_MS));
        ctx.fillRect(blockLeft + tine * laneWidth, stripTop, laneWidth, noteHeight);
      };
      for (let k = Math.max(firstAtOrAfter(eventSeconds, nowSeconds - HEARD_SPAN), visibleFrom); k <= visibleTo && eventSeconds[k] <= nowSeconds + window; k++) {
        const color = gradeColor(performance.grade(k) ?? "exact");
        events[k].notes.forEach((note, j) => flash(note.tine, color, performance.heardAt(k, j)));
      }
      for (const wrong of performance.wrongNotes) flash(wrong.tine, WRONG_COLOR, wrong.time);
    }

    const pxPerSecond = hitY / window;
    for (let i = Math.max(firstAtOrAfter(eventSeconds, nowSeconds - GLOW_SECONDS), visibleFrom); i <= visibleTo && eventSeconds[i] <= nowSeconds + window; i++) {
      if (performance?.isPlayed(i)) continue;
      const event = events[i];
      const dt = eventSeconds[i] - nowSeconds;
      const y = hitY - dt * pxPerSecond;
      if (dt <= 0) {
        // Just reached the line: the lanes glow, fading out.
        const alpha = Math.min(1, Math.max(0, 1 - -dt / GLOW_SECONDS));
        for (const note of event.notes) {
          ctx.fillStyle = withAlpha(tineColors[note.tine], 0.35 * alpha);
          ctx.fillRect(blockLeft + note.tine * laneWidth, 0, laneWidth, height);
        }
        continue;
      }
      if (event.notes.length > 1) {
        const tinesOf = event.notes.map((n) => n.tine);
        const a = blockLeft + (Math.min(...tinesOf) + 0.5) * laneWidth;
        const b = blockLeft + (Math.max(...tinesOf) + 0.5) * laneWidth;
        line(a, y, b, y, withAlpha(ON_SURFACE_VARIANT, 0.6), 4);
      }
      event.notes.forEach((note, j) => {
        if (performance && performance.heardAt(i, j) !== 0) return;
        const cx = blockLeft + (note.tine + 0.5) * laneWidth;
        ctx.fillStyle = tineColors[note.tine];
        roundRect(cx - noteWidth / 2, y - noteHeight / 2, noteWidth, noteHeight, noteHeight / 2);
        if (labelMode !== LabelMode.NONE) {
          ctx.fillStyle = NOTE_TEXT_COLOR;
          ctx.fillText(L.texts[note.tine], cx, y);
        }
      });
    }

    // Grades over the hit line, above the event's lowest-sounding tine.
    if (performance) {
      ctx.font = `bold 16px ${FONT}`;
      for (let k = Math.max(firstAtOrAfter(eventSeconds, nowSeconds - HEARD_SPAN), visibleFrom); k <= visibleTo && eventSeconds[k] <= nowSeconds + window; k++) {
        const grade = performance.grade(k);
        const age = now - performance.gradedAt(k);
        if (!grade || age < 0 || age > GRADE_MS) continue;
        const label = t(`grade_${grade}`);
        const half = ctx.measureText(label).width / 2;
        const cx = Math.min(Math.max(blockLeft + (events[k].notes[0].tine + 0.5) * laneWidth, blockLeft + half), blockLeft + blockWidth - half);
        const rise = age / GRADE_MS;
        ctx.fillStyle = withAlpha(gradeColor(grade), 1 - rise);
        ctx.fillText(label, cx, stripTop - 16 * (0.7 + rise));
      }
    }
  }

  function line(x1, y1, x2, y2, color, lineWidth) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function roundRect(x, y, w, hgt, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, hgt, r);
    ctx.fill();
  }

  // While calibrating, one finger moves the block, two stretch or squeeze it. (A touch keeps
  // sending its events to the canvas it started on.)
  const pointers = new Map();
  canvas.addEventListener("pointerdown", (e) => {
    if (!props?.calibrating) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener("pointermove", (e) => {
    const old = pointers.get(e.pointerId);
    if (!old || !props?.calibrating) return;
    const before = centroid();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = centroid();
    const c = props.calibration;
    onCalibrationChange({
      widthMm: clamp(c.widthMm * (before.spread > 0 ? after.spread / before.spread : 1), MIN_WIDTH_MM, MAX_WIDTH_MM),
      offsetMm: c.offsetMm + (after.x - before.x) / PX_PER_MM,
    });
  });
  const lift = (e) => pointers.delete(e.pointerId);
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);

  /** The fingers' middle, and how far apart they are (0 for one finger). */
  function centroid() {
    const points = [...pointers.values()];
    const x = points.reduce((s, p) => s + p.x, 0) / points.length;
    const y = points.reduce((s, p) => s + p.y, 0) / points.length;
    const spread = points.length < 2 ? 0 : points.reduce((s, p) => s + Math.hypot(p.x - x, p.y - y), 0) / points.length;
    return { x, spread };
  }

  return {
    element,
    render,
    frame,
    dispose() {
      resize.disconnect();
    },
  };
}

function calibrationPanel(onChange, onDone) {
  const hint = h("p", { class: "calibration-hint" });
  const widthText = h("span", { class: "stepper-text" });
  const offsetText = h("span", { class: "stepper-text" });
  let calibration = DEFAULT_CALIBRATION;
  const stepper = (text, minus, plus) =>
    h(
      "div",
      { class: "stepper" },
      h("button", { class: "text-button value-step", text: "−", onclick: () => onChange(minus(calibration)) }),
      text,
      h("button", { class: "text-button value-step", text: "+", onclick: () => onChange(plus(calibration)) }),
    );
  const reset = h("button", { class: "outlined-button", onclick: () => onChange(DEFAULT_CALIBRATION) });
  const done = h("button", { class: "filled-button", onclick: onDone });
  const element = h(
    "div",
    { class: "calibration-panel" },
    hint,
    // Two rows on a narrow screen.
    h(
      "div",
      { class: "steppers" },
      stepper(
        widthText,
        (c) => ({ ...c, widthMm: Math.max(MIN_WIDTH_MM, c.widthMm - 1) }),
        (c) => ({ ...c, widthMm: Math.min(MAX_WIDTH_MM, c.widthMm + 1) }),
      ),
      stepper(
        offsetText,
        (c) => ({ ...c, offsetMm: c.offsetMm - 0.5 }),
        (c) => ({ ...c, offsetMm: c.offsetMm + 0.5 }),
      ),
    ),
    h("div", { class: "calibration-buttons" }, reset, done),
  );
  return {
    element,
    show(shown, current) {
      element.hidden = !shown;
      if (!shown) return;
      calibration = current;
      hint.textContent = t("calibration_hint");
      widthText.textContent = t("calibration_width", Math.round(current.widthMm));
      offsetText.textContent = t("calibration_offset", `${current.offsetMm >= 0 ? "+" : ""}${current.offsetMm.toFixed(1)}`);
      reset.textContent = t("calibration_reset");
      done.textContent = t("calibration_done");
    },
  };
}

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

/** Index of the first value at or after [x], or the array size. */
function firstAtOrAfter(values, x) {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
