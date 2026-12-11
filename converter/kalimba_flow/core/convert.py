"""Fits MIDI notes onto a kalimba: picks the melody (and optionally chords), transposes, maps to tines."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from typing import Literal

from .instruments import Instrument, build_instrument
from .midi_reader import MidiData

NoteStatus = Literal["exact", "octave", "replaced"]
OutOfScale = Literal["nearest", "drop"]
Quantize = Literal["1/8", "1/16", "off"]

AUTO_TRANSPOSE_RANGE = range(-24, 25)

# Costs used to rank transpositions: an exact note is free, an octave fold is a small change,
# a replaced or dropped note changes the melody.
COST_OCTAVE = 1
COST_OUT_OF_SCALE = 3


@dataclass
class ConvertOptions:
    instrument: str
    tuning: str
    parts: list[int] | None = None  # None = every non-drum part
    chords: bool = False
    max_chord: int = 3
    transpose: int | None = None  # None = pick automatically
    out_of_scale: OutOfScale = "nearest"
    quantize: Quantize = "1/16"


@dataclass
class TabNote:
    tine: int
    pitch: int  # pitch played on the kalimba
    source_pitch: int  # original MIDI pitch, before transposition
    status: NoteStatus


@dataclass
class Event:
    tick: int
    duration: int  # ticks
    notes: list[TabNote]  # sorted by pitch, ascending


@dataclass
class Report:
    total: int = 0
    exact: int = 0
    octave: int = 0
    replaced: int = 0
    dropped: int = 0
    transpose: int = 0
    auto_transpose: bool = True


@dataclass
class Conversion:
    midi: MidiData
    instrument: Instrument
    options: ConvertOptions
    events: list[Event] = field(default_factory=list)
    report: Report = field(default_factory=Report)


def grid_ticks(midi: MidiData, quantize: Quantize) -> int:
    if quantize == "1/8":
        return max(1, midi.ticks_per_beat // 2)
    if quantize == "1/16":
        return max(1, midi.ticks_per_beat // 4)
    return 1


def _onsets(midi: MidiData, options: ConvertOptions) -> list[tuple[int, int, list[int]]]:
    """Groups the selected notes by quantized start: (tick, duration, pitches high to low).

    Without chords only the highest pitch of each onset is kept (the melody).
    """
    selected = set(options.parts) if options.parts is not None else {p.id for p in midi.parts if not p.is_drum}
    grid = grid_ticks(midi, options.quantize)
    groups: dict[int, dict[int, int]] = defaultdict(dict)  # tick -> pitch -> duration
    for note in midi.notes:
        if note.part not in selected:
            continue
        tick = round(note.start / grid) * grid
        duration = max(grid, round((note.end - note.start) / grid) * grid)
        pitches = groups[tick]
        pitches[note.pitch] = max(pitches.get(note.pitch, 0), duration)

    onsets = []
    for tick in sorted(groups):
        pitches = sorted(groups[tick], reverse=True)
        if not options.chords:
            pitches = pitches[:1]
        onsets.append((tick, groups[tick][pitches[0]], pitches))
    return onsets


def _fold_into_range(pitch: int, instrument: Instrument) -> int:
    while pitch < instrument.min_pitch:
        pitch += 12
    while pitch > instrument.max_pitch:
        pitch -= 12
    return pitch


def _map_pitch(pitch: int, instrument: Instrument, out_of_scale: OutOfScale) -> tuple[int, NoteStatus] | None:
    """Maps a (transposed) pitch to a tine pitch, or None when the note is dropped."""
    if instrument.tine_for_pitch(pitch):
        return pitch, "exact"
    if pitch % 12 in instrument.pitch_classes:
        folded = _fold_into_range(pitch, instrument)
        if instrument.tine_for_pitch(folded):
            return folded, "octave"
    if out_of_scale == "drop":
        return None
    for neighbour in (pitch - 1, pitch + 1):
        if neighbour % 12 in instrument.pitch_classes:
            folded = _fold_into_range(neighbour, instrument)
            if instrument.tine_for_pitch(folded):
                return folded, "replaced"
    return None


def _transpose_cost(pitches: list[int], instrument: Instrument) -> int:
    cost = 0
    for pitch in pitches:
        if instrument.tine_for_pitch(pitch):
            continue
        cost += COST_OCTAVE if pitch % 12 in instrument.pitch_classes else COST_OUT_OF_SCALE
    return cost


def best_transpose(pitches: list[int], instrument: Instrument) -> int:
    """The transposition with the fewest changed notes; ties go to the smallest shift."""
    return min(
        AUTO_TRANSPOSE_RANGE,
        key=lambda t: (_transpose_cost([p + t for p in pitches], instrument), abs(t), t < 0),
    )


def convert(midi: MidiData, options: ConvertOptions) -> Conversion:
    instrument = build_instrument(options.instrument, options.tuning)
    onsets = _onsets(midi, options)
    result = Conversion(midi=midi, instrument=instrument, options=options)

    all_pitches = [p for _, _, pitches in onsets for p in pitches]
    if options.transpose is None:
        transpose = best_transpose(all_pitches, instrument) if all_pitches else 0
    else:
        transpose = options.transpose
    report = result.report
    report.transpose = transpose
    report.auto_transpose = options.transpose is None

    for tick, duration, pitches in onsets:
        notes: dict[int, TabNote] = {}  # by tine; several source notes may land on one tine
        for source in pitches:
            mapped = _map_pitch(source + transpose, instrument, options.out_of_scale)
            if mapped is None:
                report.total += 1
                report.dropped += 1
                continue
            pitch, status = mapped
            tine = instrument.tine_for_pitch(pitch)
            if tine.index in notes or len(notes) >= options.max_chord:
                continue  # chord simplification, not a fitting problem: not counted in the report
            notes[tine.index] = TabNote(tine=tine.index, pitch=pitch, source_pitch=source, status=status)
            report.total += 1
            setattr(report, status, getattr(report, status) + 1)
        if notes:
            result.events.append(Event(tick=tick, duration=duration, notes=sorted(notes.values(), key=lambda n: n.pitch)))
    return result
