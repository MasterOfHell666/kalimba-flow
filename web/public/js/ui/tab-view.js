import { eventEnd } from "../core/song.js";
import { LabelMode, OCTAVE_DOWN, OCTAVE_UP, isNote, octaveShift, tineLabel } from "../core/tab.js";
import { h } from "./dom.js";
import { octaveColor } from "./theme.js";

/** How long the highlight stays red after a wrong note, in milliseconds. */
const WRONG_MS = 400;
/** A press this long, in milliseconds, is a long press. */
const LONG_PRESS_MS = 500;
/** A finger moving this far, in CSS px, scrolls rather than taps. */
const TOUCH_SLOP = 10;
const EPS = 1e-6;

/** What the text of the tab is made of: a change of any of these builds it again. */
const STRUCTURE = ["measures", "loaded", "loopRange", "pickedFirst", "labelMode", "lang", "middleOctave", "octaveColors"];

/**
 * The tab (REQUIREMENTS.md, section 5; port of TabView.kt): measures flow into lines, the rhythm is
 * the spacing of notes and dashes, as in the converter's text. The item being heard is filled (a
 * whole chord, brackets included), and the view scrolls to keep it in the upper part of the screen.
 *
 * While the microphone listens (a performance is given), the notes graded take the color of their
 * grade (green when played in waiting mode), and the highlight turns red for a moment on a wrong note.
 *
 * A tap reaches notes only; a long press reaches dashes too, to put a note in a pause.
 *
 * Returns { element, render(props), frame(position, now) }: render builds the text again only when
 * what it is made of changes; frame, on every screen frame, moves the highlight and the grades.
 */
export function tabView({ onNoteTap, onLongPress }) {
  const flow = h("div", { class: "tab-flow" });
  const element = h("div", { class: "tab-view tab-text" }, flow);

  let props = null;
  /** Every item of the tab in order: { item, span, measure }. */
  let items = [];
  let beats = new Float64Array(0);
  let measureElements = [];
  let current = -1;
  let shownMeasure = -1;
  let shownRevision = -1;
  let wrongShown = false;

  function render(next) {
    const rebuild = !props || STRUCTURE.some((key) => props[key] !== next[key]);
    props = next;
    element.style.fontSize = `${props.fontSize}px`;
    element.classList.toggle("loop-on", props.loopOn);
    if (rebuild) build();
  }

  function build() {
    const { measures, loaded, loopRange, pickedFirst } = props;
    const events = loaded.song.events;
    const loopStart = loopRange ? events[loopRange[0]].beat : null;
    let loopEnd = null;
    if (loopRange) for (let i = loopRange[0]; i <= loopRange[1]; i++) loopEnd = Math.max(loopEnd ?? 0, eventEnd(events[i]));
    const inLoop = (beat) => loopStart !== null && beat >= loopStart - EPS && beat < loopEnd - EPS;

    items = [];
    measureElements = measures.map((measure, m) => {
      const element = h("span", { class: "measure" });
      measure.forEach((item, k) => {
        const span = h("span", { class: `it ${isNote(item) ? "note" : "dash"}` });
        if (isNote(item)) appendNote(span, loaded, item.event, props);
        else span.textContent = item.text;
        if (isNote(item) && item.event === pickedFirst) span.classList.add("picked");
        const loop = inLoop(item.beat);
        if (loop) span.classList.add("in-loop");
        element.append(span);
        // The space after an item belongs to the loop's band when the item does.
        if (!item.joinNext) element.append(loop && k < measure.length - 1 ? h("span", { class: "in-loop", text: " " }) : " ");
        items.push({ item, span, measure: m });
      });
      if (m < measures.length - 1) element.append(h("span", { class: "dash", text: "| " }));
      return element;
    });
    flow.replaceChildren(...measureElements);
    beats = Float64Array.from(items, (it) => it.item.beat);
    current = -1;
    shownMeasure = -1;
    shownRevision = -1;
    wrongShown = false;
  }

  function frame(position, now) {
    if (!props) return;
    const performance = props.performance;
    let wrong = false;
    if (performance) {
      if (performance.revision !== shownRevision) {
        shownRevision = performance.revision;
        showGrades(performance);
      }
      const last = performance.wrongNotes[performance.wrongNotes.length - 1];
      wrong = last !== undefined && now - last.time < WRONG_MS;
    } else if (shownRevision !== -1) {
      shownRevision = -1;
      for (const it of items) it.span.classList.remove("exact", "early", "late", "missed", "played");
    }
    const k = lastAtOrBefore(beats, position);
    if (k !== current || wrong !== wrongShown) {
      items[current]?.span.classList.remove("current", "wrong");
      current = k;
      wrongShown = wrong;
      items[k]?.span.classList.add("current");
      if (wrong) items[k]?.span.classList.add("wrong");
    }
    const m = k < 0 ? -1 : items[k].measure;
    if (m !== shownMeasure) {
      shownMeasure = m;
      if (props.autoScroll && m >= 0) scrollTo(measureElements[m]);
    }
  }

  /** The measure being heard stays in the upper part of the view. */
  function scrollTo(measure) {
    const viewport = element.clientHeight;
    if (viewport === 0) return;
    const y = measure.offsetTop;
    const top = element.scrollTop;
    if (y < top + viewport * 0.05 || y > top + viewport * 0.55) {
      element.scrollTo({ top: Math.max(0, y - viewport * 0.2), behavior: "smooth" });
    }
  }

  function showGrades(performance) {
    for (const { item, span } of items) {
      if (!isNote(item)) continue;
      // Waiting mode grades nothing: a note played is just played.
      const grade = performance.grade(item.event) ?? (performance.isPlayed(item.event) ? "played" : null);
      span.classList.remove("exact", "early", "late", "missed", "played");
      if (grade) span.classList.add(grade);
    }
  }

  // A tap and a long press, told from a scroll by how far the finger moves.
  let press = null;
  element.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary) return;
    const x = e.clientX;
    const y = e.clientY;
    const target = e.target;
    press = {
      x,
      y,
      timer: setTimeout(() => {
        press = null;
        const k = itemAt(target, x, true);
        if (k >= 0) onLongPress(items[k].item);
      }, LONG_PRESS_MS),
    };
  });
  element.addEventListener("pointermove", (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > TOUCH_SLOP) cancelPress();
  });
  element.addEventListener("pointerup", (e) => {
    if (!press) return;
    cancelPress();
    const k = itemAt(e.target, e.clientX, false);
    if (k >= 0) onNoteTap(items[k].item.event);
  });
  element.addEventListener("pointercancel", cancelPress);
  element.addEventListener("scroll", cancelPress, { passive: true });
  element.addEventListener("contextmenu", (e) => e.preventDefault());

  function cancelPress() {
    if (press) clearTimeout(press.timer);
    press = null;
  }

  /**
   * The note (or, with [dashes], the item) nearest to the finger in its measure, if it is within a
   * character of it: a note can be a single narrow character.
   */
  function itemAt(target, x, dashes) {
    const measure = target.closest?.(".measure");
    if (!measure) return -1;
    const reach = props.fontSize * 0.6; // a character of the monospace font
    let best = -1;
    let bestDistance = Infinity;
    items.forEach((it, k) => {
      if (it.span.parentElement !== measure || (!dashes && !isNote(it.item))) return;
      const box = it.span.getBoundingClientRect();
      const distance = Math.max(box.left - x, x - box.right, 0);
      if (distance < bestDistance) {
        best = k;
        bestDistance = distance;
      }
    });
    return bestDistance <= reach ? best : -1;
  }

  return { element, render, frame };
}

/** A note or chord with octave colors; notes moved or replaced by the converter are underlined. */
function appendNote(span, loaded, event, props) {
  const notes = loaded.song.events[event].notes;
  const chord = notes.length > 1;
  // A tab can't do without labels: without them, digits.
  const mode = props.labelMode === LabelMode.NONE ? LabelMode.DIGITS : props.labelMode;
  if (chord) span.append("(");
  notes.forEach((note, i) => {
    if (i > 0) span.append(" ");
    const tine = loaded.instrument.tines[note.tine];
    const label = tineLabel(tine, mode, props.lang, props.middleOctave);
    const name = label.replace(new RegExp(`[${OCTAVE_UP}${OCTAVE_DOWN}]+$`), "");
    const part = h("span", { class: note.status && note.status !== "exact" ? "moved" : null }, name);
    if (label.length > name.length) part.append(h("span", { class: "mark", text: label.slice(name.length) }));
    if (props.octaveColors) part.style.color = octaveColor(octaveShift(tine, props.middleOctave));
    span.append(part);
  });
  if (chord) span.append(")");
}

/** Index of the last item starting at or before [beat], or -1. */
function lastAtOrBefore(beats, beat) {
  let lo = 0;
  let hi = beats.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (beats[mid] <= beat + EPS) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}
