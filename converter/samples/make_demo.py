"""Writes samples/ode_to_joy.mid: melody (flute), chords (piano), drums. G major, so F# needs fitting."""

from pathlib import Path

import mido

TPB = 480
Q = TPB
# Ode to Joy (Beethoven, public domain), G major: (pitch, quarters)
MELODY = [
    (71, 1), (71, 1), (72, 1), (74, 1), (74, 1), (72, 1), (71, 1), (69, 1),
    (67, 1), (67, 1), (69, 1), (71, 1), (71, 1.5), (69, 0.5), (69, 2),
    (71, 1), (71, 1), (72, 1), (74, 1), (74, 1), (72, 1), (71, 1), (69, 1),
    (67, 1), (67, 1), (69, 1), (71, 1), (69, 1.5), (67, 0.5), (67, 2),
    (69, 1), (69, 1), (71, 1), (67, 1), (69, 1), (71, 0.5), (72, 0.5), (71, 1), (67, 1),
    (69, 1), (71, 0.5), (72, 0.5), (71, 1), (69, 1), (67, 1), (69, 1), (62, 2),
]
CHORDS = [[55, 59, 62], [50, 54, 57, 60], [55, 59, 62], [50, 54, 57, 60]]  # G, D7 per measure


def track(name, channel, program, notes):
    t = mido.MidiTrack()
    t.append(mido.MetaMessage("track_name", name=name))
    t.append(mido.Message("program_change", channel=channel, program=program))
    events = []
    for start, dur, pitch in notes:
        events.append((start, 1, mido.Message("note_on", channel=channel, note=pitch, velocity=90)))
        events.append((start + dur, 0, mido.Message("note_off", channel=channel, note=pitch, velocity=0)))
    events.sort(key=lambda e: (e[0], e[1]))
    now = 0
    for tick, _, msg in events:
        t.append(msg.copy(time=tick - now))
        now = tick
    return t


melody, tick = [], 0
for pitch, q in MELODY:
    melody.append((tick, int(q * Q), pitch))
    tick += int(q * Q)
measures = tick // (4 * Q)
chords = [(m * 4 * Q, 4 * Q, p) for m in range(measures) for p in CHORDS[m % 4]]
drums = [(b * Q, Q // 2, 36 if b % 2 == 0 else 38) for b in range(measures * 4)] + [
    (b * Q // 2, Q // 4, 42) for b in range(measures * 8)
]

mid = mido.MidiFile(ticks_per_beat=TPB)
meta = mido.MidiTrack()
meta.append(mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(100)))
meta.append(mido.MetaMessage("time_signature", numerator=4, denominator=4))
mid.tracks += [meta, track("Melody", 0, 73, melody), track("Chords", 1, 0, chords), track("Drums", 9, 0, drums)]
mid.save(Path(__file__).with_name("ode_to_joy.mid"))
