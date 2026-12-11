"""Builds a kalimba tab from a conversion: labels, rhythm and measures.

Notation (REQUIREMENTS.md, section 7):
- octave mark after the note: none for the middle octave, ’ per octave up, comma per octave down;
- chords in parentheses, low to high: (4, 6, 1);
- rhythm in eighth-note slots: notes in consecutive slots are separated by a space, each empty
  slot is a dash ("1 - 2" = a quarter), notes sharing one slot are written together ("12 3" =
  two sixteenths and an eighth).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from .convert import Conversion
from .instruments import LETTERS, Tine, load_catalog

LabelMode = Literal["digits", "letters", "solfege"]

SOLFEGE = {
    "ru": ["До", "Ре", "Ми", "Фа", "Соль", "Ля", "Си"],
    "en": ["Do", "Re", "Mi", "Fa", "Sol", "La", "Si"],
}
OCTAVE_UP = "’"
OCTAVE_DOWN = ","


def tine_label(tine: Tine, mode: LabelMode, lang: str = "ru") -> str:
    if mode == "letters":
        name = tine.letter
    elif mode == "solfege":
        name = SOLFEGE.get(lang, SOLFEGE["en"])[LETTERS.index(tine.letter)]
    else:
        name = str(tine.degree)
    shift = tine.octave - load_catalog()["labelMiddleOctave"]
    mark = OCTAVE_UP * shift if shift > 0 else OCTAVE_DOWN * -shift
    return name + mark


@dataclass
class TabItem:
    kind: Literal["note", "dash"]
    event: int | None = None  # index into conversion.events, for notes
    text: str = "-"
    join_next: bool = False  # the next note follows closer than an eighth: no space
    beat: float = 0.0  # where the item starts, in song beats: to highlight dashes during playback too


def build_tab(conversion: Conversion, mode: LabelMode = "digits", lang: str = "ru") -> list[list[TabItem]]:
    """The tab as measures, each a list of notes and dashes."""
    events = conversion.events
    if not events:
        return []
    midi = conversion.midi
    tines = conversion.instrument.tines
    eighth = max(1, midi.ticks_per_beat // 2)
    measure_ticks = midi.measure_ticks
    first_measure = events[0].tick // measure_ticks

    measures: list[list[TabItem]] = []

    def put(item: TabItem, tick: int) -> None:
        item.beat = round(tick / midi.ticks_per_beat, 4)  # as song.py writes beats
        index = tick // measure_ticks - first_measure
        while len(measures) <= index:
            measures.append([])
        measures[index].append(item)

    def dashes(after_slot: int, before_slot: int) -> None:
        """A dash for every empty eighth between two slots."""
        for slot in range(after_slot + 1, before_slot):
            put(TabItem(kind="dash"), slot * eighth)

    # The tab is a row of eighth-note slots; notes sharing a slot are written together.
    slots = [event.tick // eighth for event in events]
    dashes(first_measure * measure_ticks // eighth - 1, slots[0])

    for i, event in enumerate(events):
        labels = [tine_label(tines[n.tine], mode, lang) for n in event.notes]
        text = labels[0] if len(labels) == 1 else "(" + " ".join(labels) + ")"
        item = TabItem(kind="note", event=i, text=text)
        put(item, event.tick)
        if i + 1 < len(events):
            item.join_next = slots[i + 1] == slots[i]
            dashes(slots[i], slots[i + 1])
        else:
            end_slot = -(-(event.tick + event.duration) // eighth)  # ceiling
            dashes(slots[i], end_slot)
    return measures


def tab_text(measures: list[list[TabItem]], measures_per_line: int = 4) -> str:
    rendered = []
    for measure in measures:
        parts = []
        for item in measure:
            parts.append(item.text)
            if not item.join_next:
                parts.append(" ")
        rendered.append("".join(parts).strip() or "-")
    lines = [
        " | ".join(rendered[i : i + measures_per_line]) for i in range(0, len(rendered), measures_per_line)
    ]
    return "\n".join(lines) + "\n"
