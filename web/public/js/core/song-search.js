import { SONG_FORMAT, SONG_VERSION } from "./song.js";

// Looking for a song on the internet: Google's AI Mode is asked for its tab as a song file
// (SONG_FORMAT.md). It answers with a draft: the notes are often right, the rhythm mostly isn't.

const PROMPTS = {
  ru: (name, format, tines) =>
    `Найди табы песни «${name}» для калимбы (мелодия, до мажор) и сконвертируй их в JSON. ` +
    `Ответь одним блоком кода с JSON, без пояснений. Формат:\n${format}\n` +
    "beat — начало ноты в четвертях от начала песни, duration — длительность в четвертях, beat строго возрастает. " +
    `Ноты бери только из списка «нота=tine/pitch»: ${tines}`,
  en: (name, format, tines) =>
    `Find the tabs of the song “${name}” for kalimba (melody, C major) and convert them to JSON. ` +
    `Answer with a single code block of JSON, without explanations. Format:\n${format}\n` +
    "beat is the start of a note in quarter notes from the start of the song, duration is its length in quarter notes, beat strictly increases. " +
    `Use only the notes of this list, “note=tine/pitch”: ${tines}`,
};

/** The address that opens Google's AI Mode with the request for the song [name] on [instrument]. */
export function songSearchUrl(name, instrument, lang) {
  const middleC = instrument.tines.find((tine) => tine.pitch === 60);
  const format = JSON.stringify({
    format: SONG_FORMAT,
    version: SONG_VERSION,
    // Marked, so the draft doesn't replace the user's own song with the same title.
    title: `${name} (${lang === "ru" ? "ИИ" : "AI"})`,
    instrument: instrument.id,
    tuning: instrument.tuningId,
    // Not [4, 4]: Google takes numbers in brackets for links to its sources and cuts them out of the answer.
    timeSignature: "4/4",
    tempo: [{ beat: 0, bpm: 100 }],
    events: [{ beat: 0, duration: 1, notes: [{ tine: middleC.index, pitch: middleC.pitch }] }],
  });
  const tines = instrument.tines.map((tine) => `${tine.letter}${tine.octave}=${tine.index}/${tine.pitch}`).join(" ");
  return `https://www.google.com/search?udm=50&q=${encodeURIComponent(PROMPTS[lang](name, format, tines))}`;
}

/** The AI's answer as the text of a song file: the time signature back from "4/4" to [4, 4]. */
export function songFromAnswer(text) {
  return text.replace(/("timeSignature"\s*:\s*)"(\d+)\/(\d+)"/, "$1[$2, $3]");
}
