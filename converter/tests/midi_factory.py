"""Builds small MIDI files in memory for tests."""

from __future__ import annotations

import io

import mido

TPB = 480


def make_midi(
    tracks: list[list[tuple[int, int, int]]],
    *,
    channels: list[int] | None = None,
    programs: list[int] | None = None,
    names: list[str] | None = None,
    bpm: float = 120,
    time_signature: tuple[int, int] = (4, 4),
    tempo_changes: list[tuple[int, float]] = (),
) -> bytes:
    """Each track is a list of (start_tick, duration_ticks, pitch)."""
    mid = mido.MidiFile(ticks_per_beat=TPB)
    meta = mido.MidiTrack()
    meta_events = [(0, mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(bpm)))]
    meta_events.append((0, mido.MetaMessage("time_signature", numerator=time_signature[0], denominator=time_signature[1])))
    meta_events += [(tick, mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(b))) for tick, b in tempo_changes]
    _append_events(meta, meta_events)
    mid.tracks.append(meta)

    for i, notes in enumerate(tracks):
        channel = channels[i] if channels else i
        track = mido.MidiTrack()
        events = []
        if names:
            events.append((0, mido.MetaMessage("track_name", name=names[i])))
        if programs:
            events.append((0, mido.Message("program_change", channel=channel, program=programs[i])))
        for start, duration, pitch in notes:
            events.append((start, mido.Message("note_on", channel=channel, note=pitch, velocity=90)))
            events.append((start + duration, mido.Message("note_off", channel=channel, note=pitch, velocity=0)))
        _append_events(track, events)
        mid.tracks.append(track)

    buf = io.BytesIO()
    mid.save(file=buf)
    return buf.getvalue()


def _append_events(track: mido.MidiTrack, events: list[tuple[int, mido.Message]]) -> None:
    # note_off before note_on at the same tick, so repeated notes do not overlap.
    events.sort(key=lambda e: (e[0], 0 if e[1].type == "note_off" else 1))
    now = 0
    for tick, msg in events:
        track.append(msg.copy(time=tick - now))
        now = tick


def melody(*pitches: int, step: int = TPB // 2) -> list[tuple[int, int, int]]:
    """Consecutive eighth notes."""
    return [(i * step, step, p) for i, p in enumerate(pitches)]
