"""Reads a MIDI file into a flat list of notes grouped by part (track + channel)."""

from __future__ import annotations

import bisect
import io
from collections import defaultdict, deque
from dataclasses import dataclass, field

import mido

DRUM_CHANNEL = 9
DEFAULT_TEMPO = 500_000  # microseconds per beat (120 BPM)


class MidiReadError(ValueError):
    pass


@dataclass
class Note:
    start: int  # ticks
    end: int  # ticks
    pitch: int
    velocity: int
    part: int


@dataclass
class Part:
    id: int
    track: int
    channel: int
    name: str
    program: int
    is_drum: bool
    note_count: int = 0
    min_pitch: int = 127
    max_pitch: int = 0


@dataclass
class MidiData:
    ticks_per_beat: int
    tempo_map: list[tuple[int, int]]  # (tick, microseconds per beat), sorted, starts at tick 0
    time_signature: tuple[int, int]
    parts: list[Part]
    notes: list[Note]  # sorted by start, then pitch
    end_tick: int
    _seconds_at: list[float] = field(init=False, repr=False)

    def __post_init__(self) -> None:
        # Seconds elapsed at each tempo change, to convert ticks to seconds in O(log n).
        self._tempo_ticks = [tick for tick, _ in self.tempo_map]
        self._seconds_at = [0.0]
        for (tick, tempo), (next_tick, _) in zip(self.tempo_map, self.tempo_map[1:]):
            self._seconds_at.append(self._seconds_at[-1] + (next_tick - tick) * tempo / 1e6 / self.ticks_per_beat)

    def seconds(self, tick: int) -> float:
        i = bisect.bisect_right(self._tempo_ticks, tick) - 1
        seg_tick, tempo = self.tempo_map[i]
        return self._seconds_at[i] + (tick - seg_tick) * tempo / 1e6 / self.ticks_per_beat

    @property
    def bpm(self) -> float:
        return 60e6 / self.tempo_map[0][1]

    @property
    def measure_ticks(self) -> int:
        numerator, denominator = self.time_signature
        return self.ticks_per_beat * 4 * numerator // denominator


def read_midi(data: bytes) -> MidiData:
    try:
        # Files from the web often carry broken SysEx (e.g. a 0xFF data byte); clip=True reads those
        # instead of rejecting the whole file. Data bytes of a valid file are never over 127, so it changes nothing there.
        mid = mido.MidiFile(file=io.BytesIO(data), clip=True)
    except Exception as e:  # mido raises several unrelated types on malformed input
        raise MidiReadError(f"not a valid MIDI file: {e}") from e

    tempo_events: list[tuple[int, int]] = []
    time_signature: tuple[int, int] | None = None
    parts: dict[tuple[int, int], Part] = {}
    programs: dict[tuple[int, int], int] = {}
    notes: list[Note] = []
    end_tick = 0

    for track_index, track in enumerate(mid.tracks):
        track_name = ""
        tick = 0
        # Open notes per (channel, pitch); a FIFO pairs overlapping repeats of the same pitch in order.
        open_notes: dict[tuple[int, int], deque[tuple[int, int]]] = defaultdict(deque)
        track_notes: list[tuple[int, int, int, int, int]] = []  # channel, start, end, pitch, velocity

        for msg in track:
            tick += msg.time
            if msg.type == "set_tempo":
                tempo_events.append((tick, msg.tempo))
            elif msg.type == "time_signature" and time_signature is None:
                time_signature = (msg.numerator, msg.denominator)
            elif msg.type == "track_name" and not track_name:
                track_name = msg.name.strip()
            elif msg.type == "program_change":
                programs.setdefault((track_index, msg.channel), msg.program)
            elif msg.type == "note_on" and msg.velocity > 0:
                open_notes[(msg.channel, msg.note)].append((tick, msg.velocity))
            elif msg.type in ("note_off", "note_on"):
                queue = open_notes.get((msg.channel, msg.note))
                if queue:
                    start, velocity = queue.popleft()
                    track_notes.append((msg.channel, start, tick, msg.note, velocity))

        # Notes never released end with the track.
        for (channel, pitch), queue in open_notes.items():
            for start, velocity in queue:
                track_notes.append((channel, start, tick, pitch, velocity))
        end_tick = max(end_tick, tick)

        for channel, start, end, pitch, velocity in track_notes:
            key = (track_index, channel)
            part = parts.get(key)
            if part is None:
                part = Part(
                    id=len(parts),
                    track=track_index,
                    channel=channel,
                    name=track_name,
                    program=0,
                    is_drum=channel == DRUM_CHANNEL,
                )
                parts[key] = part
            part.note_count += 1
            part.min_pitch = min(part.min_pitch, pitch)
            part.max_pitch = max(part.max_pitch, pitch)
            notes.append(Note(start=start, end=max(end, start), pitch=pitch, velocity=velocity, part=part.id))

    for key, part in parts.items():
        part.program = programs.get(key, 0)

    tempo_events.sort(key=lambda e: e[0])
    tempo_map: list[tuple[int, int]] = []
    for tick, tempo in tempo_events:
        if tempo_map and tempo_map[-1][0] == tick:
            tempo_map[-1] = (tick, tempo)
        else:
            tempo_map.append((tick, tempo))
    if not tempo_map or tempo_map[0][0] != 0:
        tempo_map.insert(0, (0, DEFAULT_TEMPO))

    notes.sort(key=lambda n: (n.start, n.pitch))
    return MidiData(
        ticks_per_beat=mid.ticks_per_beat,
        tempo_map=tempo_map,
        time_signature=time_signature or (4, 4),
        parts=sorted(parts.values(), key=lambda p: p.id),
        notes=notes,
        end_tick=end_tick,
    )
