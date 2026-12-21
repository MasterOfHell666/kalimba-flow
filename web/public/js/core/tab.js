import { eventEnd, measureBeats } from "./song.js";

// The tab notation of SONG_FORMAT.md, section 7; a port of the converter's core/tab.py,
// so the app and the converter's .txt show the same text.

/** [NONE] hides labels on falling notes; a tab can't do without them and shows digits. */
export const LabelMode = Object.freeze({ DIGITS: "digits", LETTERS: "letters", SOLFEGE: "solfege", NONE: "none" });

const SOLFEGE_RU = ["До", "Ре", "Ми", "Фа", "Соль", "Ля", "Си"];
const SOLFEGE_EN = ["Do", "Re", "Mi", "Fa", "Sol", "La", "Si"];
export const OCTAVE_UP = "’";
export const OCTAVE_DOWN = ",";

/** Octaves above (positive) or below (negative) the middle octave, which is written without a mark. */
export function octaveShift(tine, middleOctave) {
  return tine.octave - middleOctave;
}

export function tineLabel(tine, mode, lang, middleOctave) {
  let name;
  switch (mode) {
    case LabelMode.LETTERS:
      name = tine.letter;
      break;
    case LabelMode.SOLFEGE:
      name = (lang === "ru" ? SOLFEGE_RU : SOLFEGE_EN)[tine.degree - 1];
      break;
    default: // digits, and none
      name = String(tine.degree);
  }
  const shift = octaveShift(tine, middleOctave);
  return name + (shift > 0 ? OCTAVE_UP.repeat(shift) : OCTAVE_DOWN.repeat(-shift));
}

/**
 * A note (or chord) or a dash of the tab: { event, text, beat, joinNext, originalBeat }.
 * [event] indexes song.events for notes and is -1 for dashes; [beat] is where the item starts,
 * so dashes are highlighted during playback too. [joinNext]: the next note is closer than an eighth,
 * no space between them. [originalBeat] is where the item is in the song's file: [beat] moves when
 * pauses are cut, it doesn't.
 */
export function tabItem(event, text, beat, joinNext = false, originalBeat = beat) {
  return { event, text, beat, joinNext, originalBeat };
}

export function isNote(item) {
  return item.event >= 0;
}

const EPS = 1e-6;

/** Eighth-note slot of a beat: the tab is a row of eighths. */
function slotOf(beat) {
  return Math.floor(beat * 2 + EPS);
}

/** The tab as measures, each a list of notes and dashes. */
export function buildTab(song, instrument, label) {
  const events = song.events;
  if (events.length === 0) return [];
  const measure = measureBeats(song);
  const firstMeasure = Math.floor(events[0].beat / measure + EPS);
  const measures = [];

  const put = (item) => {
    const index = Math.floor(item.beat / measure + EPS) - firstMeasure;
    while (measures.length <= index) measures.push([]);
    measures[index].push(item);
  };

  /** A dash for every empty eighth between two slots. */
  const dashes = (afterSlot, beforeSlot) => {
    for (let slot = afterSlot + 1; slot < beforeSlot; slot++) put(tabItem(-1, "-", slot / 2));
  };

  const slots = events.map((e) => slotOf(e.beat));
  dashes(slotOf(firstMeasure * measure) - 1, slots[0]);
  events.forEach((event, i) => {
    const labels = event.notes.map((n) => label(instrument.tines[n.tine]));
    const text = labels.length === 1 ? labels[0] : `(${labels.join(" ")})`;
    const last = i === events.length - 1;
    put(tabItem(i, text, event.beat, !last && slots[i + 1] === slots[i]));
    if (!last) {
      dashes(slots[i], slots[i + 1]);
    } else {
      dashes(slots[i], Math.ceil(eventEnd(event) * 2 - EPS));
    }
  });
  return measures;
}

export function tabText(measures, measuresPerLine = 4) {
  const rendered = measures.map((measure) => {
    let text = "";
    for (const item of measure) {
      text += item.text;
      if (!item.joinNext) text += " ";
    }
    return text.trim() || "-";
  });
  const lines = [];
  for (let i = 0; i < rendered.length; i += measuresPerLine) lines.push(rendered.slice(i, i + measuresPerLine).join(" | "));
  return lines.join("\n") + "\n";
}
