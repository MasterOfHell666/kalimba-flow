"""Kalimba Flow song file. The format is specified in shared/SONG_FORMAT.md."""

from __future__ import annotations

from .convert import Conversion, ConvertOptions, Event, Report, TabNote
from .instruments import build_instrument
from .midi_reader import MidiData

SONG_FORMAT = "kalimba-flow-song"
SONG_FORMAT_VERSION = 1

# Resolution used when a song file is opened: divisible by 3 and 4, so triplets and sixteenths land on ticks.
SONG_TICKS_PER_BEAT = 960


def _beats(ticks: int, ticks_per_beat: int) -> float:
    return round(ticks / ticks_per_beat, 4)


def song_json(conversion: Conversion, title: str, artist: str = "", source: dict | None = None) -> dict:
    """The song file for a conversion; `source` defaults to a MIDI source with the transposition used."""
    midi = conversion.midi
    tpb = midi.ticks_per_beat
    return {
        "format": SONG_FORMAT,
        "version": SONG_FORMAT_VERSION,
        "title": title,
        "artist": artist,
        "instrument": conversion.instrument.id,
        "tuning": conversion.instrument.tuning_id,
        "timeSignature": list(midi.time_signature),
        "tempo": [{"beat": _beats(tick, tpb), "bpm": round(60e6 / tempo, 3)} for tick, tempo in midi.tempo_map],
        "events": [
            {
                "beat": _beats(event.tick, tpb),
                "duration": _beats(event.duration, tpb),
                "notes": [{"tine": n.tine, "pitch": n.pitch, "status": n.status} for n in event.notes],
            }
            for event in conversion.events
        ],
        "source": source or {"type": "midi", "file": "", "transpose": conversion.report.transpose},
    }


def load_song(song: dict) -> Conversion:
    """Turns a valid song file (see kalimba_flow.validate) back into a conversion, to show and play its tab."""
    tpb = SONG_TICKS_PER_BEAT

    def ticks(beats: float) -> int:
        return round(beats * tpb)

    events = [
        Event(
            tick=ticks(e["beat"]),
            duration=max(1, ticks(e["duration"])),
            notes=[
                TabNote(tine=n["tine"], pitch=n["pitch"], source_pitch=n["pitch"], status=n.get("status", "exact"))
                for n in e["notes"]
            ],
        )
        for e in song["events"]
    ]
    end_tick = max((e.tick + e.duration for e in events), default=0)
    # The song has no MIDI behind it: a timeline with its tempo and meter is all the tab needs.
    timeline = MidiData(
        ticks_per_beat=tpb,
        tempo_map=[(ticks(t["beat"]), round(60e6 / t["bpm"])) for t in song["tempo"]],
        time_signature=tuple(song["timeSignature"]),
        parts=[],
        notes=[],
        end_tick=end_tick,
    )
    report = Report(transpose=song.get("source", {}).get("transpose", 0), auto_transpose=False)
    for event in events:
        for note in event.notes:
            report.total += 1
            setattr(report, note.status, getattr(report, note.status) + 1)
    return Conversion(
        midi=timeline,
        instrument=build_instrument(song["instrument"], song["tuning"]),
        options=ConvertOptions(instrument=song["instrument"], tuning=song["tuning"], chords=True),
        events=events,
        report=report,
    )
