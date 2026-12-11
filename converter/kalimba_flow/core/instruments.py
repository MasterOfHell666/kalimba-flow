"""Kalimba profiles and tunings, loaded from the shared instruments.json."""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import cache
from pathlib import Path

CATALOG_PATH = Path(__file__).resolve().parents[3] / "shared" / "instruments.json"

LETTERS = "CDEFGAB"
LETTER_PC = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


@dataclass(frozen=True)
class Tine:
    index: int  # physical position, left to right
    letter: str  # engraved note letter, e.g. "F" (stays the same after retuning)
    octave: int  # engraved octave, scientific pitch notation (C4 = middle C)
    pitch: int  # actual MIDI pitch in the selected tuning

    @property
    def degree(self) -> int:
        """Engraved digit 1-7 (C = 1)."""
        return LETTERS.index(self.letter) + 1


@dataclass
class Instrument:
    id: str
    tuning_id: str
    tines: tuple[Tine, ...]

    def __post_init__(self) -> None:
        self.min_pitch = min(t.pitch for t in self.tines)
        self.max_pitch = max(t.pitch for t in self.tines)
        self.pitch_classes = frozenset(t.pitch % 12 for t in self.tines)
        self._by_pitch = {t.pitch: t for t in self.tines}

    def tine_for_pitch(self, pitch: int) -> Tine | None:
        return self._by_pitch.get(pitch)


class UnknownProfileError(ValueError):
    pass


@cache
def load_catalog() -> dict:
    with CATALOG_PATH.open(encoding="utf-8") as f:
        return json.load(f)


def parse_note_name(name: str) -> tuple[str, int]:
    """'F3' -> ('F', 3)."""
    return name[0], int(name[1:])


def midi_pitch(letter: str, octave: int) -> int:
    return (octave + 1) * 12 + LETTER_PC[letter]


@cache
def build_instrument(instrument_id: str, tuning_id: str) -> Instrument:
    catalog = load_catalog()
    profile = next((i for i in catalog["instruments"] if i["id"] == instrument_id), None)
    tuning = next((t for t in catalog["tunings"] if t["id"] == tuning_id), None)
    if profile is None:
        raise UnknownProfileError(f"unknown instrument: {instrument_id}")
    if tuning is None:
        raise UnknownProfileError(f"unknown tuning: {tuning_id}")
    shifts = tuning["shifts"]
    tines = []
    for index, name in enumerate(profile["tines"]):
        letter, octave = parse_note_name(name)
        pitch = midi_pitch(letter, octave) + shifts.get(letter, 0)
        tines.append(Tine(index=index, letter=letter, octave=octave, pitch=pitch))
    return Instrument(id=instrument_id, tuning_id=tuning_id, tines=tuple(tines))
