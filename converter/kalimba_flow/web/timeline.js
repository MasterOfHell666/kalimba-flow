// Song time: beats to seconds through the song's tempo changes (shared/SONG_FORMAT.md, section 3).
// The Android app needs the same conversion; tests/test_timeline.py checks it against the Python core.

export function beatClock(tempo) {
  // Seconds elapsed at the start of each tempo segment.
  const segments = [];
  let seconds = 0;
  tempo.forEach((t, i) => {
    if (i > 0) seconds += ((t.beat - tempo[i - 1].beat) * 60) / tempo[i - 1].bpm;
    segments.push({ beat: t.beat, bpm: t.bpm, seconds });
  });
  return (beat) => {
    let i = segments.length - 1;
    while (i > 0 && segments[i].beat > beat) i--;
    const s = segments[i];
    return s.seconds + ((beat - s.beat) * 60) / s.bpm;
  };
}

// The song's events with times in seconds, for playback and highlighting.
export function timedEvents(song) {
  const seconds = beatClock(song.tempo);
  return song.events.map((e) => {
    const time = seconds(e.beat);
    return {
      time,
      duration: seconds(e.beat + e.duration) - time,
      notes: e.notes.map((n) => ({ ...n, status: n.status ?? "exact" })), // status is optional in the file
    };
  });
}
