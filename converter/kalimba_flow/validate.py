"""Checks a Kalimba Flow song file against shared/SONG_FORMAT.md.

    python -m kalimba_flow.validate song.kalimba.json [...]
"""

from __future__ import annotations

import json
import sys
from functools import cache
from pathlib import Path

import jsonschema

from .core.instruments import CATALOG_PATH, UnknownProfileError, build_instrument

SCHEMA_PATH = CATALOG_PATH.with_name("song.schema.json")


@cache
def _validator() -> jsonschema.Draft202012Validator:
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    return jsonschema.Draft202012Validator(schema)


def validate_song(song: dict) -> list[str]:
    """All problems found; an empty list means the song is valid."""
    errors = [
        f"{'/'.join(map(str, e.absolute_path)) or '(root)'}: {e.message}" for e in _validator().iter_errors(song)
    ]
    if errors:
        return errors  # the checks below rely on the structure

    try:
        instrument = build_instrument(song["instrument"], song["tuning"])
    except UnknownProfileError as e:
        return [str(e)]

    tempo_beats = [t["beat"] for t in song["tempo"]]
    if tempo_beats[0] != 0:
        errors.append("tempo/0: the first tempo must be at beat 0")
    if tempo_beats != sorted(set(tempo_beats)):
        errors.append("tempo: beats must be strictly increasing")

    previous = -1.0
    for i, event in enumerate(song["events"]):
        if event["beat"] <= previous:
            errors.append(f"events/{i}: beat {event['beat']} must be greater than the previous event's")
        previous = event["beat"]
        tines = [n["tine"] for n in event["notes"]]
        if len(set(tines)) != len(tines):
            errors.append(f"events/{i}: a tine appears twice")
        pitches = [n["pitch"] for n in event["notes"]]
        if pitches != sorted(pitches):
            errors.append(f"events/{i}: notes must be sorted by pitch, low to high")
        for j, note in enumerate(event["notes"]):
            if note["tine"] >= len(instrument.tines):
                errors.append(f"events/{i}/notes/{j}: {instrument.id} has no tine {note['tine']}")
            elif instrument.tines[note["tine"]].pitch != note["pitch"]:
                expected = instrument.tines[note["tine"]].pitch
                errors.append(
                    f"events/{i}/notes/{j}: tine {note['tine']} sounds {expected} in {instrument.tuning_id},"
                    f" not {note['pitch']}"
                )
    return errors


def main() -> int:
    status = 0
    for name in sys.argv[1:]:
        try:
            song = json.loads(Path(name).read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            print(f"{name}: cannot read: {e}")
            status = 1
            continue
        errors = validate_song(song)
        print(f"{name}: OK" if not errors else f"{name}:\n  " + "\n  ".join(errors))
        status |= bool(errors)
    return status


if __name__ == "__main__":
    sys.exit(main())
