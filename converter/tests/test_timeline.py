"""The page's beats-to-seconds conversion (web/timeline.js) must agree with the Python core."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from kalimba_flow.core.convert import ConvertOptions, convert
from kalimba_flow.core.instruments import CATALOG_PATH
from kalimba_flow.core.midi_reader import read_midi
from kalimba_flow.core.song import load_song, song_json

from .midi_factory import TPB, make_midi, melody

TIMELINE_JS = Path(__file__).parents[1] / "kalimba_flow" / "web" / "timeline.js"

NODE_SCRIPT = """
const { timedEvents } = await import(process.argv[1]);
let input = "";
for await (const chunk of process.stdin) input += chunk;
console.log(JSON.stringify(timedEvents(JSON.parse(input))));
"""


def js_timed_events(song: dict) -> list[dict]:
    result = subprocess.run(
        ["node", "--input-type=module", "-e", NODE_SCRIPT, TIMELINE_JS.as_uri()],
        input=json.dumps(song),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(result.stdout)


def songs() -> list[dict]:
    example = json.loads((CATALOG_PATH.parent / "examples" / "format-example.kalimba.json").read_text(encoding="utf-8"))
    # Tempo changes, including one between notes.
    midi = read_midi(make_midi([melody(*range(60, 72), step=TPB)], bpm=120, tempo_changes=[(TPB * 3, 60), (TPB * 7 + TPB // 2, 90)]))
    converted = song_json(convert(midi, ConvertOptions(instrument="kalimba-21", tuning="c-major")), "x")
    return [example, converted]


@pytest.mark.skipif(shutil.which("node") is None, reason="Node.js is not installed")
@pytest.mark.parametrize("song", songs())
def test_js_seconds_match_python(song):
    conversion = load_song(song)
    seconds = conversion.midi.seconds
    expected = [x for e in conversion.events for x in (seconds(e.tick), seconds(e.tick + e.duration) - seconds(e.tick))]
    timed = js_timed_events(song)
    actual = [x for e in timed for x in (e["time"], e["duration"])]
    assert actual == pytest.approx(expected, abs=1e-5)
    assert all(n["status"] for e in timed for n in e["notes"])
