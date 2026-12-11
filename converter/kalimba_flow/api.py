"""HTTP API over the core. Stateless: every request carries the MIDI file and the options."""

from __future__ import annotations

import json
from dataclasses import asdict
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ValidationError

from .core.convert import Conversion, ConvertOptions, convert
from .core.instruments import UnknownProfileError, load_catalog
from .core.midi_reader import MidiData, MidiReadError, read_midi
from .core.song import SONG_FORMAT, load_song, song_json
from .core.tab import build_tab, tab_text, tine_label
from .validate import validate_song

MAX_MIDI_BYTES = 2 * 1024 * 1024
MAX_SONG_BYTES = 2 * 1024 * 1024
WEB_DIR = Path(__file__).parent / "web"

app = FastAPI(title="Kalimba Flow Converter")


@app.middleware("http")
async def revalidate_ui_files(request, call_next):
    """Makes the browser check page files for changes, so an updated page never mixes with cached old files."""
    response = await call_next(request)
    if not request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-cache"
    return response


class ConvertRequest(BaseModel):
    instrument: str
    tuning: str
    parts: list[int] | None = None
    chords: bool = False
    max_chord: int = 3
    transpose: int | None = None
    out_of_scale: Literal["nearest", "drop"] = "nearest"
    quantize: Literal["1/8", "1/16", "off"] = "1/16"
    labels: Literal["digits", "letters", "solfege"] = "digits"
    lang: Literal["ru", "en"] = "ru"
    title: str = ""


async def _read_upload(file: UploadFile) -> MidiData:
    data = await file.read(MAX_MIDI_BYTES + 1)
    if len(data) > MAX_MIDI_BYTES:
        raise HTTPException(413, "MIDI file is too large")
    try:
        return read_midi(data)
    except MidiReadError as e:
        raise HTTPException(400, str(e)) from e


@app.get("/api/instruments")
def instruments() -> dict:
    return load_catalog()


@app.post("/api/analyze")
async def analyze(file: UploadFile = File(...)) -> dict:
    midi = await _read_upload(file)
    return {
        "bpm": midi.bpm,
        "timeSignature": list(midi.time_signature),
        "duration": midi.seconds(midi.end_tick),
        "parts": [asdict(p) for p in midi.parts],
        # Every note, for playing the original in the browser.
        "notes": [
            {
                "time": midi.seconds(n.start),
                "duration": midi.seconds(n.end) - midi.seconds(n.start),
                "pitch": n.pitch,
                "velocity": n.velocity,
                "part": n.part,
            }
            for n in midi.notes
        ],
    }


@app.post("/api/convert")
async def convert_midi(file: UploadFile = File(...), options: str = Form(...)) -> dict:
    try:
        request = ConvertRequest.model_validate_json(options)
    except ValidationError as e:
        raise HTTPException(422, e.errors(include_url=False)) from e
    midi = await _read_upload(file)
    try:
        conversion = convert(midi, ConvertOptions(**request.model_dump(exclude={"labels", "lang", "title"})))
    except UnknownProfileError as e:
        raise HTTPException(400, str(e)) from e

    source = {"type": "midi", "file": file.filename or "", "transpose": conversion.report.transpose}
    return _result(conversion, request, song_json(conversion, request.title, source=source))


class OpenSongRequest(BaseModel):
    labels: Literal["digits", "letters", "solfege"] = "digits"
    lang: Literal["ru", "en"] = "ru"


@app.post("/api/open-song")
async def open_song(file: UploadFile = File(...), options: str = Form("{}")) -> dict:
    """Opens a ready .kalimba.json tab to view and play it."""
    try:
        request = OpenSongRequest.model_validate_json(options)
    except ValidationError as e:
        raise HTTPException(422, e.errors(include_url=False)) from e
    data = await file.read(MAX_SONG_BYTES + 1)
    if len(data) > MAX_SONG_BYTES:
        raise HTTPException(413, "song file is too large")
    try:
        song = json.loads(data.decode("utf-8-sig"))
    except ValueError as e:
        raise HTTPException(400, f"not a JSON file: {e}") from e
    if not isinstance(song, dict) or song.get("format") != SONG_FORMAT:
        raise HTTPException(400, "not a Kalimba Flow song file")
    errors = validate_song(song)
    if errors:
        raise HTTPException(400, "invalid song file: " + "; ".join(errors[:5]))
    return _result(load_song(song), request, song)


def _result(conversion: Conversion, request: ConvertRequest | OpenSongRequest, song: dict) -> dict:
    # Times for playback are not sent: the page computes them from the song's beats and tempo.
    measures = build_tab(conversion, request.labels, request.lang)
    return {
        "report": asdict(conversion.report),
        "tab": [[asdict(item) for item in measure] for measure in measures],
        "text": tab_text(measures),
        "song": song,
        # The kalimba's tines in physical order, for picking a note when editing the tab.
        "tines": [
            {"label": tine_label(tine, request.labels, request.lang), "pitch": tine.pitch}
            for tine in conversion.instrument.tines
        ],
    }


app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
