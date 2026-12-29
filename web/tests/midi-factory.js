// Builds small MIDI files in memory for tests.

export const TPB = 480;

function variable(value) {
  const bytes = [value & 0x7f];
  while ((value >>= 7)) bytes.unshift((value & 0x7f) | 0x80);
  return bytes;
}

function chunk(type, data) {
  const size = data.length;
  return [...Buffer.from(type), size >>> 24, (size >> 16) & 255, (size >> 8) & 255, size & 255, ...data];
}

const tempoEvent = (bpm) => {
  const tempo = Math.round(60e6 / bpm);
  return [0xff, 0x51, 3, tempo >> 16, (tempo >> 8) & 255, tempo & 255];
};

/** [events]: [tick, bytes], in any order; at one tick they keep the order given. */
export function trackChunk(events) {
  let now = 0;
  const data = [];
  for (const [tick, bytes] of [...events].sort(([a], [b]) => a - b)) {
    data.push(...variable(tick - now), ...bytes);
    now = tick;
  }
  return chunk("MTrk", [...data, 0, 0xff, 0x2f, 0]);
}

export function midiFile(trackChunks) {
  const header = chunk("MThd", [0, 1, 0, trackChunks.length, TPB >> 8, TPB & 255]);
  return new Uint8Array([...header, ...trackChunks.flat()]);
}

/** Each track is a list of [startTick, durationTicks, pitch]. */
export function makeMidi(tracks, { channels, programs, names, bpm = 120, tempoChanges = [], extraTracks = [] } = {}) {
  const meta = [[0, tempoEvent(bpm)], [0, [0xff, 0x58, 4, 4, 2, 24, 8]], ...tempoChanges.map(([tick, b]) => [tick, tempoEvent(b)])];
  const chunks = tracks.map((notes, i) => {
    const channel = channels?.[i] ?? i;
    const setup = [];
    if (names) setup.push([0, [0xff, 3, names[i].length, ...Buffer.from(names[i], "latin1")]]);
    if (programs) setup.push([0, [0xc0 | channel, programs[i]]]);
    // Ends before starts at the same tick, so repeated notes do not overlap.
    const ends = notes.map(([start, duration, pitch]) => [start + duration, [0x80 | channel, pitch, 0]]);
    const starts = notes.map(([start, , pitch]) => [start, [0x90 | channel, pitch, 90]]);
    return trackChunk([...setup, ...ends, ...starts]);
  });
  return midiFile([...extraTracks, trackChunk(meta), ...chunks]);
}

/** Consecutive eighth notes. */
export const melody = (...pitches) => pitches.map((pitch, i) => [(i * TPB) / 2, TPB / 2, pitch]);
