import json

from fastapi.testclient import TestClient

from kalimba_flow.api import app

from .midi_factory import make_midi, melody

client = TestClient(app)


def test_analyze_and_convert():
    data = make_midi([melody(60, 62, 64)], names=["Melody"])
    analysis = client.post("/api/analyze", files={"file": ("song.mid", data)}).json()
    assert analysis["parts"][0]["name"] == "Melody"
    assert len(analysis["notes"]) == 3

    options = {"instrument": "kalimba-21", "tuning": "c-major", "labels": "letters", "title": "Song"}
    result = client.post("/api/convert", files={"file": ("song.mid", data)}, data={"options": json.dumps(options)}).json()
    assert result["text"] == "C D E\n"
    assert result["report"]["exact"] == 3
    assert result["song"]["title"] == "Song"
    assert [item["event"] for item in result["tab"][0]] == [0, 1, 2]
    assert len(result["tines"]) == 21
    assert result["tines"][10] == {"label": "F,", "pitch": 53}  # the lowest tine, in the middle
    assert result["tines"][12] == {"label": "C", "pitch": 60}


def test_bad_input():
    assert client.post("/api/analyze", files={"file": ("x.mid", b"junk")}).status_code == 400
    options = json.dumps({"instrument": "nope", "tuning": "c-major"})
    data = make_midi([melody(60)])
    response = client.post("/api/convert", files={"file": ("x.mid", data)}, data={"options": options})
    assert response.status_code == 400


def test_serves_ui():
    assert client.get("/").status_code == 200


def test_open_song():
    from kalimba_flow.core.instruments import CATALOG_PATH

    path = CATALOG_PATH.parent / "examples" / "format-example.kalimba.json"
    data = path.read_bytes()
    options = json.dumps({"labels": "digits"})
    result = client.post("/api/open-song", files={"file": ("x.kalimba.json", data)}, data={"options": options}).json()
    assert result["text"].startswith("(1 3 5) - 1 - 5")
    assert result["song"] == json.loads(data)
    assert "events" not in result  # playback times come from the song itself

    broken = json.loads(data)
    broken["events"][0]["notes"][0]["pitch"] = 61
    response = client.post("/api/open-song", files={"file": ("x.json", json.dumps(broken).encode())})
    assert response.status_code == 400
    assert "sounds 60" in response.json()["detail"]
    assert client.post("/api/open-song", files={"file": ("x.json", b"{}")}).status_code == 400


def test_ui_files_are_revalidated():
    assert client.get("/").headers["cache-control"] == "no-cache"
    assert "cache-control" not in client.get("/api/instruments").headers
