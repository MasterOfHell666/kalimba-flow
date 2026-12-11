import io

import mido
import pytest

from kalimba_flow.core.convert import ConvertOptions, convert
from kalimba_flow.core.instruments import build_instrument
from kalimba_flow.core.midi_reader import MidiReadError, read_midi
from kalimba_flow.core.song import song_json
from kalimba_flow.core.tab import build_tab, tab_text, tine_label

from .midi_factory import TPB, make_midi, melody

EIGHTH = TPB // 2
QUARTER = TPB
MEASURE = TPB * 4


def options(**kw) -> ConvertOptions:
    return ConvertOptions(**({"instrument": "kalimba-21", "tuning": "c-major"} | kw))


def tab_of(tracks, label_mode="digits", **kw) -> str:
    conversion = convert(read_midi(make_midi(tracks)), options(**kw))
    return tab_text(build_tab(conversion, label_mode))


# --- instruments ---------------------------------------------------------------


@pytest.mark.parametrize(("instrument", "lowest"), [("kalimba-21", 53), ("kalimba-17", 60)])
def test_layout_lowest_in_centre_and_alternating(instrument, lowest):
    tines = build_instrument(instrument, "c-major").tines
    centre = len(tines) // 2
    assert tines[centre].pitch == lowest
    by_pitch = sorted(tines, key=lambda t: t.pitch)
    # Ascending notes alternate left and right of the centre, moving outwards.
    for k, tine in enumerate(by_pitch[1:], start=1):
        side = -1 if k % 2 else 1
        assert tine.index == centre + side * ((k + 1) // 2)


def test_tuning_shifts_pitch_but_keeps_engraving():
    c = build_instrument("kalimba-21", "c-major")
    g = build_instrument("kalimba-21", "g-major")
    for before, after in zip(c.tines, g.tines):
        assert after.letter == before.letter
        assert after.pitch == before.pitch + (1 if before.letter == "F" else 0)
    assert tine_label(g.tines[10], "digits") == "4,"  # F3 tuned to F#3 is still engraved 4


@pytest.mark.parametrize(
    ("note", "digits", "letters", "solfege"),
    [("F3", "4,", "F,", "Фа,"), ("C4", "1", "C", "До"), ("C5", "1’", "C’", "До’"), ("E6", "3’’", "E’’", "Ми’’")],
)
def test_labels(note, digits, letters, solfege):
    tine = next(t for t in build_instrument("kalimba-21", "c-major").tines if f"{t.letter}{t.octave}" == note)
    assert tine_label(tine, "digits") == digits
    assert tine_label(tine, "letters") == letters
    assert tine_label(tine, "solfege", "ru") == solfege


# --- MIDI reading --------------------------------------------------------------


def test_reads_parts_and_marks_drums():
    data = make_midi([melody(60, 64), melody(36, 38)], channels=[0, 9], programs=[73, 0], names=["Flute", "Drums"])
    midi = read_midi(data)
    flute, drums = midi.parts
    assert (flute.name, flute.program, flute.is_drum, flute.note_count) == ("Flute", 73, False, 2)
    assert (flute.min_pitch, flute.max_pitch) == (60, 64)
    assert drums.is_drum


def test_seconds_follow_tempo_changes():
    midi = read_midi(make_midi([melody(60)], bpm=120, tempo_changes=[(TPB * 2, 60)]))
    assert midi.seconds(TPB) == pytest.approx(0.5)
    assert midi.seconds(TPB * 2) == pytest.approx(1.0)
    assert midi.seconds(TPB * 3) == pytest.approx(2.0)


def test_tolerates_broken_sysex():
    # Real files from the web carry SysEx with data bytes over 127; strict reading rejected the whole file.
    sysex = mido.MidiTrack([mido.Message("sysex", data=[0x41, 0x7E])])
    mid = mido.MidiFile(file=io.BytesIO(make_midi([melody(60, 62)])))
    mid.tracks.insert(0, sysex)
    buf = io.BytesIO()
    mid.save(file=buf)
    data = buf.getvalue().replace(b"\xf0\x03\x41\x7e\xf7", b"\xf0\x03\x41\xff\xf7")
    assert [n.pitch for n in read_midi(data).notes] == [60, 62]


def test_rejects_garbage():
    with pytest.raises(MidiReadError):
        read_midi(b"not a midi file")


# --- conversion ----------------------------------------------------------------


def test_in_range_melody_is_exact():
    result = convert(read_midi(make_midi([melody(60, 62, 64)])), options())
    assert [e.notes[0].pitch for e in result.events] == [60, 62, 64]
    assert result.report.transpose == 0
    assert result.report.exact == 3


def test_auto_transpose_removes_sharps():
    g_major_scale = melody(67, 69, 71, 72, 74, 76, 78, 79)
    result = convert(read_midi(make_midi([g_major_scale])), options())
    assert result.report.transpose == 5  # -7 fits too; the smaller shift wins
    assert result.report.exact == 8


def test_out_of_range_note_folds_by_octave():
    result = convert(read_midi(make_midi([melody(100)])), options(transpose=0))
    note = result.events[0].notes[0]
    assert note.status == "octave"
    assert note.pitch % 12 == 100 % 12


def test_out_of_scale_note_replaced_or_dropped():
    midi = read_midi(make_midi([melody(61)]))  # C#4
    replaced = convert(midi, options(transpose=0))
    assert replaced.events[0].notes[0].pitch == 60
    assert replaced.events[0].notes[0].status == "replaced"
    dropped = convert(midi, options(transpose=0, out_of_scale="drop"))
    assert dropped.events == []
    assert dropped.report.dropped == 1


def test_chords_optional():
    chord = [(0, QUARTER, 60), (0, QUARTER, 64), (0, QUARTER, 67)]
    midi = read_midi(make_midi([chord]))
    assert [n.pitch for n in convert(midi, options()).events[0].notes] == [67]
    assert [n.pitch for n in convert(midi, options(chords=True)).events[0].notes] == [60, 64, 67]
    assert [n.pitch for n in convert(midi, options(chords=True, max_chord=2)).events[0].notes] == [64, 67]


def test_drums_skipped_by_default():
    midi = read_midi(make_midi([melody(60), melody(62)], channels=[0, 9]))
    assert [e.notes[0].pitch for e in convert(midi, options()).events] == [60]


# --- tab -----------------------------------------------------------------------


def test_tab_rhythm():
    assert tab_of([melody(60, 62, 64)]) == "1 2 3\n"
    assert tab_of([[(0, QUARTER, 60), (QUARTER, EIGHTH, 62)]]) == "1 - 2\n"
    assert tab_of([[(0, TPB // 4, 60), (TPB // 4, TPB // 4, 62), (EIGHTH, EIGHTH, 64)]]) == "12 3\n"
    assert tab_of([[(EIGHTH * 2, EIGHTH, 60)]]) == "- - 1\n"


def test_tab_items_carry_beats():
    conversion = convert(read_midi(make_midi([[(0, QUARTER, 60), (QUARTER, EIGHTH, 62)]])), options())
    (measure,) = build_tab(conversion)
    assert [(item.text, item.beat) for item in measure] == [("1", 0), ("-", 0.5), ("2", 1)]


def test_tab_barlines_and_chords():
    tracks = [[(0, MEASURE, 60), (MEASURE, EIGHTH, 62), (MEASURE, EIGHTH, 65), (MEASURE, EIGHTH, 69)]]
    assert tab_of(tracks, chords=True) == "1 - - - - - - - | (2 4 6)\n"


def test_tab_octave_marks():
    assert tab_of([melody(57, 72, 84)], transpose=0) == "6, 1’ 1’’\n"


# --- song file -----------------------------------------------------------------


def test_song_json():
    conversion = convert(read_midi(make_midi([melody(60, 64)], bpm=100)), options())
    song = song_json(conversion, "Test", source={"type": "midi", "file": "test.mid", "transpose": 0})
    assert song["format"] == "kalimba-flow-song"
    assert song["tempo"] == [{"beat": 0, "bpm": 100}]
    assert song["timeSignature"] == [4, 4]
    first, second = song["events"]
    assert (first["beat"], first["duration"]) == (0, 0.5)
    assert second["beat"] == 0.5
    assert second["notes"] == [{"tine": 13, "pitch": 64, "status": "exact"}]
    assert song["source"] == {"type": "midi", "file": "test.mid", "transpose": 0}


# --- the example in shared/SONG_FORMAT.md -------------------------------------


def test_format_example():
    import json

    from kalimba_flow.core.instruments import CATALOG_PATH
    from kalimba_flow.validate import validate_song

    song = json.loads((CATALOG_PATH.parent / "examples" / "format-example.kalimba.json").read_text(encoding="utf-8"))
    assert validate_song(song) == []

    # The same notes through the converter give the tab shown in SONG_FORMAT.md, and the same events.
    notes = [
        (round(e["beat"] * TPB), round(e["duration"] * TPB), n["pitch"]) for e in song["events"] for n in e["notes"]
    ]
    conversion = convert(read_midi(make_midi([notes], bpm=90)), options(chords=True, transpose=0))
    assert tab_text(build_tab(conversion)) == (
        "(1 3 5) - 1 - 5 - 5 - | 6 - 6 - 5 - - - | 4 4 3 - 21 - 6, - | 2’ - - - - - - -\n"
    )
    converted = song_json(conversion, "x")
    for event in converted["events"]:
        for note in event["notes"]:
            del note["status"]
    assert converted["events"] == song["events"]


def test_converter_output_is_valid():
    from kalimba_flow.validate import validate_song

    tracks = [melody(55, 61, 100), [(0, QUARTER, 60), (0, QUARTER, 64)]]
    for chords in (False, True):
        song = song_json(convert(read_midi(make_midi(tracks)), options(chords=chords)), "x")
        assert validate_song(song) == []


def test_validator_catches_wrong_pitch():
    from kalimba_flow.validate import validate_song

    song = song_json(convert(read_midi(make_midi([melody(60)])), options()), "x")
    song["events"][0]["notes"][0]["pitch"] = 61
    assert any("sounds 60" in e for e in validate_song(song))


def test_open_song_file():
    import json

    from kalimba_flow.core.instruments import CATALOG_PATH
    from kalimba_flow.core.song import load_song

    song = json.loads((CATALOG_PATH.parent / "examples" / "format-example.kalimba.json").read_text(encoding="utf-8"))
    conversion = load_song(song)
    assert tab_text(build_tab(conversion)) == (
        "(1 3 5) - 1 - 5 - 5 - | 6 - 6 - 5 - - - | 4 4 3 - 21 - 6, - | 2’ - - - - - - -\n"
    )
    assert conversion.midi.seconds(round(1 * 960)) == pytest.approx(60 / 90)
    assert conversion.report.exact == conversion.report.total == 16

    # Saving it again gives the same file, with the default status written out.
    saved = song_json(conversion, song["title"], song["artist"], song["source"])
    for event in saved["events"]:
        for note in event["notes"]:
            assert note.pop("status") == "exact"
    assert saved == song
