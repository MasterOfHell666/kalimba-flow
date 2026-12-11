"""Manual tab edits (web/edit.js): the results must stay valid song files."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from kalimba_flow.validate import validate_song

EDIT_JS = Path(__file__).parents[1] / "kalimba_flow" / "web" / "edit.js"

NODE_SCRIPT = """
const edit = await import(process.argv[1]);
let input = "";
for await (const chunk of process.stdin) input += chunk;
const { song, op, args } = JSON.parse(input);
console.log(JSON.stringify(edit[op](song, ...args)));
"""

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="Node.js is not installed")


def run(op: str, song: dict, *args) -> dict:
    result = subprocess.run(
        ["node", "--input-type=module", "-e", NODE_SCRIPT, EDIT_JS.as_uri()],
        input=json.dumps({"song": song, "op": op, "args": args}),
        capture_output=True,
        text=True,
        check=True,
    )
    edited = json.loads(result.stdout)
    assert validate_song(edited) == []
    return edited


def note(tine: int, pitch: int) -> dict:
    return {"tine": tine, "pitch": pitch}


def make_song(beats: list[float], tempo: list[dict] | None = None) -> dict:
    """4/4, every event the middle C (tine 12 of kalimba-21)."""
    return {
        "format": "kalimba-flow-song",
        "version": 1,
        "title": "t",
        "instrument": "kalimba-21",
        "tuning": "c-major",
        "timeSignature": [4, 4],
        "tempo": tempo or [{"beat": 0, "bpm": 120}],
        "events": [{"beat": b, "duration": 0.5, "notes": [note(12, 60)]} for b in beats],
    }


def beats(song: dict) -> list[float]:
    return [e["beat"] for e in song["events"]]


def test_replace_note_and_build_chord():
    song = make_song([0, 1])
    replaced = run("setNotes", song, 1, [note(13, 64)])
    assert replaced["events"][1]["notes"] == [note(13, 64)]
    assert song["events"][1]["notes"][0]["pitch"] == 60  # the original stays for undo

    chord = run("setNotes", song, 0, [note(14, 67), note(12, 60), note(13, 64)])
    assert [n["pitch"] for n in chord["events"][0]["notes"]] == [60, 64, 67]


def test_rest_keeps_time():
    song = make_song([0, 1, 2])
    assert beats(run("setNotes", song, 1, [])) == [0, 2]
    assert beats(run("removeEvents", song, [0, 2])) == [1]


def test_note_into_an_empty_slot():
    song = make_song([0, 2])
    edited = run("insertEvent", song, 1, 0.5, [note(14, 67), note(13, 64)])
    assert beats(edited) == [0, 1, 2]
    assert edited["events"][1] == {"beat": 1, "duration": 0.5, "notes": [note(13, 64), note(14, 67)]}
    assert beats(run("insertEvent", song, 3.5, 0.5, [note(12, 60)])) == [0, 2, 3.5]


def test_delete_range_moves_the_rest_back():
    song = make_song([0, 1, 1.5, 2.25, 4])
    # Not bound to barlines: any passage goes, and what follows moves back by its length.
    assert beats(run("deleteRange", song, 1, 1.75)) == [0, 1.5, 3.25]
    assert beats(run("deleteRange", song, 0, 1)) == [0, 0.5, 1.25, 3]


def test_delete_range_keeps_tempo():
    tempo = [{"beat": 0, "bpm": 120}, {"beat": 5, "bpm": 90}, {"beat": 12, "bpm": 100}]
    song = make_song([0, 8, 12], tempo)
    # The change at beat 5 is removed with the passage, but its tempo goes on: it moves to the cut.
    assert run("deleteRange", song, 4, 6)["tempo"] == [
        {"beat": 0, "bpm": 120},
        {"beat": 4, "bpm": 90},
        {"beat": 10, "bpm": 100},
    ]
    # A change right after the cut wins over the one removed.
    assert run("deleteRange", song, 4, 12)["tempo"] == [{"beat": 0, "bpm": 120}, {"beat": 4, "bpm": 100}]
    # Cutting from the start keeps a tempo at beat 0.
    assert run("deleteRange", song, 0, 8)["tempo"] == [{"beat": 0, "bpm": 90}, {"beat": 4, "bpm": 100}]
