import { TempoMap } from "./tempo-map.js";

// The kalimba-flow-song format, version 1: shared/SONG_FORMAT.md.
// A song is the plain object of its file, with only the fields the format knows, in its order.

export const SONG_FORMAT = "kalimba-flow-song";
export const SONG_VERSION = 1;

/** Measure length in beats (quarter notes): 4/4 -> 4, 3/4 -> 3, 6/8 -> 3. */
export function measureBeats(song) {
  return (song.timeSignature[0] * 4) / song.timeSignature[1];
}

export function eventEnd(event) {
  return event.beat + event.duration;
}

export function endBeat(song) {
  return song.events.reduce((end, e) => Math.max(end, eventEnd(e)), 0);
}

export class LoadedSong {
  constructor(song, instrument) {
    this.song = song;
    this.instrument = instrument;
    this.tempoMap = new TempoMap(song.tempo);
  }
}

export class SongFormatError extends Error {
  constructor(message) {
    super(message);
    this.name = "SongFormatError";
  }
}

const NOTE_STATUSES = new Set(["exact", "octave", "replaced"]);
const SOURCE_TYPES = new Set(["midi", "manual"]);
const DENOMINATORS = new Set([1, 2, 4, 8, 16, 32]);

const fail = (message) => {
  throw new SongFormatError(message);
};

/** Parses a song file and checks the rules of SONG_FORMAT.md. */
export function parseSong(text, catalog) {
  let root;
  try {
    root = JSON.parse(text);
  } catch {
    fail("not a JSON file");
  }
  if (!isObject(root)) fail("not a JSON object");

  // Format and version first: a newer file must be refused with a clear reason, not a field error.
  if (root.format !== SONG_FORMAT) fail(`not a Kalimba Flow song: "format" is not "${SONG_FORMAT}"`);
  if (root.version !== SONG_VERSION) {
    fail(`format version ${root.version} is not supported, this app reads version ${SONG_VERSION}`);
  }

  // Unknown fields are refused, as the schema does.
  const song = readSong(root);
  const instrument = catalog.build(song.instrument, song.tuning);
  if (!instrument) fail(`unknown instrument or tuning: ${song.instrument}, ${song.tuning}`);
  validate(song, instrument);
  return new LoadedSong(song, instrument);
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The fields of [object] at [path], refusing unknown ones and missing required ones. */
function fields(object, path, required, optional = []) {
  if (!isObject(object)) fail(`${path || "song"}: an object is expected`);
  const known = new Set([...required, ...optional]);
  for (const key of Object.keys(object)) {
    if (!known.has(key)) fail(`${path ? path + "/" : ""}${key}: unknown field`);
  }
  for (const key of required) {
    if (object[key] === undefined || object[key] === null) fail(`${path ? path + "/" : ""}${key}: the field is required`);
  }
  return object;
}

function string(value, path) {
  if (typeof value !== "string") fail(`${path}: a string is expected`);
  return value;
}

function number(value, path) {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`${path}: a number is expected`);
  return value;
}

function integer(value, path) {
  if (!Number.isInteger(value)) fail(`${path}: a whole number is expected`);
  return value;
}

function array(value, path) {
  if (!Array.isArray(value)) fail(`${path}: a list is expected`);
  return value;
}

/** The song with the format's fields only, in the format's order; null optional fields are left out. */
function readSong(root) {
  fields(
    root,
    "",
    ["format", "version", "title", "instrument", "tuning", "timeSignature", "tempo", "events"],
    ["artist", "source"],
  );
  const song = {
    format: root.format,
    version: root.version,
    title: string(root.title, "title"),
  };
  if (root.artist != null) song.artist = string(root.artist, "artist");
  song.instrument = string(root.instrument, "instrument");
  song.tuning = string(root.tuning, "tuning");
  song.timeSignature = array(root.timeSignature, "timeSignature").map((n, i) => integer(n, `timeSignature/${i}`));
  song.tempo = array(root.tempo, "tempo").map((t, i) => {
    fields(t, `tempo/${i}`, ["beat", "bpm"]);
    return { beat: number(t.beat, `tempo/${i}/beat`), bpm: number(t.bpm, `tempo/${i}/bpm`) };
  });
  song.events = array(root.events, "events").map((e, i) => {
    const path = `events/${i}`;
    fields(e, path, ["beat", "duration", "notes"]);
    return {
      beat: number(e.beat, `${path}/beat`),
      duration: number(e.duration, `${path}/duration`),
      notes: array(e.notes, `${path}/notes`).map((n, j) => {
        fields(n, `${path}/notes/${j}`, ["tine", "pitch"], ["status"]);
        const note = { tine: integer(n.tine, `${path}/notes/${j}/tine`), pitch: integer(n.pitch, `${path}/notes/${j}/pitch`) };
        if (n.status != null) note.status = string(n.status, `${path}/notes/${j}/status`);
        return note;
      }),
    };
  });
  if (root.source != null) {
    fields(root.source, "source", [], ["type", "file", "transpose", "url", "notes"]);
    const s = root.source;
    const source = {};
    if (s.type != null) source.type = string(s.type, "source/type");
    if (s.file != null) source.file = string(s.file, "source/file");
    if (s.transpose != null) source.transpose = integer(s.transpose, "source/transpose");
    if (s.url != null) source.url = string(s.url, "source/url");
    if (s.notes != null) source.notes = string(s.notes, "source/notes");
    song.source = source;
  }
  return song;
}

function validate(song, instrument) {
  const ts = song.timeSignature;
  if (ts.length !== 2 || ts[0] < 1 || !DENOMINATORS.has(ts[1])) fail(`timeSignature: [${ts}] is not a valid time signature`);
  const type = song.source?.type;
  if (type != null && !SOURCE_TYPES.has(type)) fail(`source/type: unknown type "${type}"`);

  if (song.tempo.length === 0) fail("tempo: at least one tempo is required");
  if (song.tempo[0].beat !== 0) fail("tempo/0: the first tempo must be at beat 0");
  song.tempo.forEach((t, i) => {
    if (t.bpm <= 0) fail(`tempo/${i}: bpm must be positive`);
    if (i > 0 && t.beat <= song.tempo[i - 1].beat) fail("tempo: beats must be strictly increasing");
  });

  song.events.forEach((event, i) => {
    if (event.beat < 0) fail(`events/${i}: beat must not be negative`);
    if (event.duration <= 0) fail(`events/${i}: duration must be positive`);
    if (event.notes.length === 0) fail(`events/${i}: an event needs at least one note`);
    if (i > 0 && event.beat <= song.events[i - 1].beat) {
      fail(`events/${i}: beat ${event.beat} must be greater than the previous event's`);
    }
    if (new Set(event.notes.map((n) => n.tine)).size !== event.notes.length) fail(`events/${i}: a tine appears twice`);
    if (event.notes.some((n, j) => j > 0 && n.pitch < event.notes[j - 1].pitch)) {
      fail(`events/${i}: notes must be sorted by pitch, low to high`);
    }
    event.notes.forEach((note, j) => {
      const tine = instrument.tines[note.tine];
      if (!tine) fail(`events/${i}/notes/${j}: ${instrument.id} has no tine ${note.tine}`);
      if (tine.pitch !== note.pitch) {
        fail(`events/${i}/notes/${j}: tine ${note.tine} sounds ${tine.pitch} in ${instrument.tuningId}, not ${note.pitch}`);
      }
      if (note.status != null && !NOTE_STATUSES.has(note.status)) fail(`events/${i}/notes/${j}: unknown status "${note.status}"`);
    });
  });
}

/**
 * The song on another kalimba, in the same tuning: { loaded, missing }, [missing] being how many of
 * its notes that kalimba has no tine for. With any missing the song stays on its own kalimba, whole.
 */
export function songOnInstrument(loaded, instrumentId, catalog) {
  const { song } = loaded;
  if (song.instrument === instrumentId) return { loaded, missing: 0 };
  const instrument = catalog.build(instrumentId, song.tuning);
  const tineByPitch = new Map(instrument.tines.map((tine) => [tine.pitch, tine.index]));
  const missing = song.events.flatMap((e) => e.notes).filter((n) => !tineByPitch.has(n.pitch)).length;
  if (missing) return { loaded, missing };
  const events = song.events.map((e) => ({ ...e, notes: e.notes.map((n) => ({ ...n, tine: tineByPitch.get(n.pitch) })) }));
  return { loaded: new LoadedSong({ ...song, instrument: instrumentId, events }, instrument), missing: 0 };
}

/**
 * The song with note [note] of event [event] moved to [tine], or taken out when [tine] is null;
 * an event left without notes is taken out too, its time becomes a pause. A moved note loses its
 * converter status: it is written by hand now.
 */
export function withNoteChanged(song, instrument, event, note, tine) {
  const old = song.events[event];
  const notes = [...old.notes];
  if (tine == null) {
    notes.splice(note, 1);
  } else {
    if (notes.some((n, j) => j !== note && n.tine === tine)) throw new Error(`tine ${tine} is in the chord already`);
    notes[note] = { tine, pitch: instrument.tines[tine].pitch };
  }
  const events = [...song.events];
  if (notes.length === 0) events.splice(event, 1);
  else events[event] = { ...old, notes: notes.sort((a, b) => a.pitch - b.pitch) };
  return { ...song, events };
}

/**
 * The song with a note of [tine] added at [beat], where the tab has a pause. It lasts until the
 * next note; after the last one, until the end of the song, at least an eighth.
 */
export function withNoteAdded(song, instrument, beat, tine) {
  const at = song.events.filter((e) => e.beat < beat).length;
  const end = song.events[at]?.beat ?? Math.max(endBeat(song), beat + 0.5);
  const events = [...song.events];
  events.splice(at, 0, { beat, duration: end - beat, notes: [{ tine, pitch: instrument.tines[tine].pitch }] });
  return { ...song, events };
}

/** The song as a file of SONG_FORMAT.md; fields left out of the song are not written. */
export function songToJson(song) {
  return JSON.stringify(song, null, 2);
}
