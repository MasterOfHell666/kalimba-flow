// Manual edits of a song file (shared/SONG_FORMAT.md, CONVERTER.md section 6.1).
// Each edit returns a new song and leaves the given one as it was: the old one is kept for undo.
// tests/edit.test.js runs these functions and checks that the results are valid song files.

const EPS = 1e-6;
const round = (beats) => Math.round(beats * 1e4) / 1e4; // as core/convert.js writes beats

// Gives the event new notes ({ tine, pitch }, any order). No notes removes the event and leaves a rest.
export function setNotes(song, index, notes) {
  const events = song.events.slice();
  if (notes.length) events[index] = { ...events[index], notes: [...notes].sort((a, b) => a.pitch - b.pitch) };
  else events.splice(index, 1);
  return { ...song, events };
}

// Removes events by index; the time they took stays as a rest.
export function removeEvents(song, indexes) {
  const remove = new Set(indexes);
  return { ...song, events: song.events.filter((_, i) => !remove.has(i)) };
}

// Puts a new event into an empty slot.
export function insertEvent(song, beat, duration, notes) {
  const event = { beat: round(beat), duration: round(duration), notes: [...notes].sort((a, b) => a.pitch - b.pitch) };
  const index = song.events.filter((e) => e.beat < beat - EPS).length;
  return { ...song, events: song.events.toSpliced(index, 0, event) };
}

// Removes the passage [from, to) in beats and moves everything after it back.
// A tempo change inside the passage moves to its start, so the music after it keeps its tempo.
export function deleteRange(song, from, to) {
  const shift = to - from;

  const events = [];
  for (const e of song.events) {
    if (e.beat < from - EPS) events.push(e);
    else if (e.beat >= to - EPS) events.push({ ...e, beat: round(e.beat - shift) });
  }

  const before = song.tempo.filter((t) => t.beat < from - EPS);
  const inside = song.tempo.filter((t) => t.beat >= from - EPS && t.beat < to - EPS);
  const after = song.tempo.filter((t) => t.beat >= to - EPS).map((t) => ({ ...t, beat: round(t.beat - shift) }));
  // The tempo in force at the end of the passage goes on after it, unless a change starts right there.
  if (inside.length && !(after.length && after[0].beat <= from + EPS)) before.push({ ...inside.at(-1), beat: round(from) });

  return { ...song, events, tempo: [...before, ...after] };
}
