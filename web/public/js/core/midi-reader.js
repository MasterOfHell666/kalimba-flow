import { TempoMap } from "./tempo-map.js";

// Reads a MIDI file into a flat list of notes grouped by part (track + channel).

const DRUM_CHANNEL = 9;
const DEFAULT_TEMPO = 500_000; // microseconds per beat (120 BPM)

export class MidiReadError extends Error {
  constructor(message) {
    super(`not a valid MIDI file: ${message}`);
    this.name = "MidiReadError";
  }
}

/** A MIDI file's contents; times are in ticks. */
export class MidiData {
  constructor({ ticksPerBeat, tempo, timeSignature, parts, notes, endTick }) {
    this.ticksPerBeat = ticksPerBeat;
    this.tempo = tempo; // [{ beat, bpm }], sorted, the first one at beat 0
    this.timeSignature = timeSignature;
    this.parts = parts; // [{ id, track, channel, name, program, isDrum, noteCount, minPitch, maxPitch }]
    this.notes = notes; // [{ start, end, pitch, velocity, part }], sorted by start, then pitch
    this.endTick = endTick;
    this.tempoMap = new TempoMap(tempo);
  }

  seconds(tick) {
    return this.tempoMap.secondsAt(tick / this.ticksPerBeat);
  }
}

/** The bytes of a file, read in order. */
class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.position = 0;
  }

  take(count) {
    if (this.position + count > this.bytes.length) throw new MidiReadError("the file ends too early");
    return this.bytes.subarray(this.position, (this.position += count));
  }

  /** A big-endian number of [count] bytes. */
  number(count) {
    return this.take(count).reduce((value, byte) => value * 256 + byte, 0);
  }

  /** A MIDI variable-length number: 7 bits a byte, the high bit set on all but the last. */
  variable() {
    let value = 0;
    for (;;) {
      const byte = this.number(1);
      value = value * 128 + (byte & 0x7f);
      if (byte < 0x80) return value;
    }
  }

  /** The contents of the next chunk, which must be of [type]. */
  chunk(type) {
    if (latin1(this.take(4)) !== type) throw new MidiReadError(`no ${type} chunk where one is expected`);
    return new Reader(this.take(this.number(4)));
  }

  get ended() {
    return this.position >= this.bytes.length;
  }
}

function latin1(bytes) {
  return new TextDecoder("latin1").decode(bytes);
}

/** Data bytes after a status byte; SysEx and meta events carry their length instead. */
function dataLength(status) {
  if (status < 0xf0) return status >= 0xc0 && status < 0xe0 ? 1 : 2;
  return { 0xf1: 1, 0xf2: 2, 0xf3: 1 }[status] ?? 0;
}

/** The events of a track that matter here: { tick, type, ... }, and the tick the track ends at. */
function readTrack(data) {
  const events = [];
  let tick = 0;
  let runningStatus = null;
  while (!data.ended) {
    tick += data.variable();
    let status = data.number(1);
    if (status < 0x80) {
      // Running status: the byte is already the event's data.
      if (runningStatus === null) throw new MidiReadError("an event has no status");
      status = runningStatus;
      data.position--;
    } else if (status < 0xf0) {
      runningStatus = status;
    }

    if (status === 0xff) {
      const type = data.number(1);
      const value = data.take(data.variable());
      if (type === 0x51 && value.length === 3) {
        events.push({ tick, type: "tempo", tempo: (value[0] << 16) | (value[1] << 8) | value[2] });
      } else if (type === 0x58 && value.length >= 2) {
        events.push({ tick, type: "timeSignature", timeSignature: [value[0], 2 ** value[1]] });
      } else if (type === 0x03) {
        events.push({ tick, type: "name", name: latin1(value).trim() });
      }
    } else if (status === 0xf0 || status === 0xf7) {
      data.take(data.variable());
    } else {
      // Files from the web often carry data bytes over 127: they are read as 127 instead of
      // rejecting the whole file. Data bytes of a valid file are never over 127.
      const [a, b] = data.take(dataLength(status)).map((byte) => Math.min(byte, 127));
      const channel = status & 0x0f;
      const kind = status & 0xf0;
      if (kind === 0x90 && b > 0) events.push({ tick, type: "on", channel, pitch: a, velocity: b });
      else if (kind === 0x80 || kind === 0x90) events.push({ tick, type: "off", channel, pitch: a });
      else if (kind === 0xc0) events.push({ tick, type: "program", channel, program: a });
    }
  }
  return { events, endTick: tick };
}

/** [bytes]: a Uint8Array with the file. */
export function readMidi(bytes) {
  const file = new Reader(bytes);
  const header = file.chunk("MThd");
  header.number(2); // the format: tracks are read the same way in all of them
  const trackCount = header.number(2);
  const ticksPerBeat = header.number(2);
  if (ticksPerBeat === 0 || ticksPerBeat >= 0x8000) throw new MidiReadError("its time is not counted in beats");

  const tempoAt = new Map([[0, DEFAULT_TEMPO]]); // tick -> microseconds per beat; the last one of a tick wins
  let timeSignature = null;
  const parts = new Map(); // "track:channel" -> part
  const notes = [];
  let endTick = 0;

  for (let track = 0; track < trackCount; track++) {
    const { events, endTick: trackEnd } = readTrack(file.chunk("MTrk"));
    endTick = Math.max(endTick, trackEnd);

    let name = "";
    const programs = new Map(); // channel -> its first program
    // Open notes per channel and pitch; a FIFO pairs overlapping repeats of the same pitch in order.
    const openNotes = new Map();
    const trackNotes = [];
    for (const e of events) {
      if (e.type === "tempo") tempoAt.set(e.tick, e.tempo);
      else if (e.type === "timeSignature") timeSignature ??= e.timeSignature;
      else if (e.type === "name") name ||= e.name;
      else if (e.type === "program") {
        if (!programs.has(e.channel)) programs.set(e.channel, e.program);
      } else {
        const key = e.channel * 128 + e.pitch;
        if (e.type === "on") {
          if (!openNotes.has(key)) openNotes.set(key, []);
          openNotes.get(key).push(e);
        } else {
          const start = openNotes.get(key)?.shift();
          if (start) trackNotes.push({ ...start, end: e.tick });
        }
      }
    }
    // Notes never released end with the track.
    for (const queue of openNotes.values()) {
      for (const start of queue) trackNotes.push({ ...start, end: trackEnd });
    }

    for (const { channel, tick, end, pitch, velocity } of trackNotes) {
      const key = `${track}:${channel}`;
      let part = parts.get(key);
      if (!part) {
        part = {
          id: parts.size,
          track,
          channel,
          name,
          program: programs.get(channel) ?? 0,
          isDrum: channel === DRUM_CHANNEL,
          noteCount: 0,
          minPitch: 127,
          maxPitch: 0,
        };
        parts.set(key, part);
      }
      part.noteCount++;
      part.minPitch = Math.min(part.minPitch, pitch);
      part.maxPitch = Math.max(part.maxPitch, pitch);
      notes.push({ start: tick, end, pitch, velocity, part: part.id });
    }
  }

  notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return new MidiData({
    ticksPerBeat,
    tempo: [...tempoAt]
      .sort(([a], [b]) => a - b)
      .map(([tick, tempo]) => ({ beat: tick / ticksPerBeat, bpm: 60e6 / tempo })),
    timeSignature: timeSignature ?? [4, 4],
    parts: [...parts.values()],
    notes,
    endTick,
  });
}
