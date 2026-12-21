export const LETTERS = "CDEFGAB";
const LETTER_PITCH_CLASS = [0, 2, 4, 5, 7, 9, 11];

/** A tine of a concrete kalimba in a concrete tuning. Letter and octave are engraved: they stay after retuning. */
export class Tine {
  constructor(index, letter, octave, pitch) {
    this.index = index;
    this.letter = letter;
    this.octave = octave;
    this.pitch = pitch;
  }

  /** Engraved digit 1-7 (C = 1). */
  get degree() {
    return LETTERS.indexOf(this.letter) + 1;
  }
}

export class Instrument {
  constructor(id, tuningId, tines) {
    this.id = id;
    this.tuningId = tuningId;
    this.tines = tines;
  }
}

/** A name of instruments.json, { ru, en }, in [lang]. */
export function localized(name, lang) {
  return lang === "ru" ? name.ru : name.en;
}

/** Kalimba profiles and tunings from the shared instruments.json. */
export class Catalog {
  constructor(data) {
    this.version = data.version;
    this.defaultInstrument = data.defaultInstrument;
    this.defaultTuning = data.defaultTuning;
    this.labelMiddleOctave = data.labelMiddleOctave;
    this.instruments = data.instruments;
    this.tunings = data.tunings;
  }

  static parse(text) {
    return new Catalog(JSON.parse(text));
  }

  instrumentDef(id) {
    return this.instruments.find((it) => it.id === id) ?? null;
  }

  tuningDef(id) {
    return this.tunings.find((it) => it.id === id) ?? null;
  }

  /** The instrument in the tuning, or null when the catalog has no such instrument or tuning. */
  build(instrumentId, tuningId) {
    const profile = this.instrumentDef(instrumentId);
    const tuning = this.tuningDef(tuningId);
    if (!profile || !tuning) return null;
    const tines = profile.tines.map((name, index) => {
      const letter = name[0];
      const octave = Number(name.substring(1));
      const shift = tuning.shifts?.[letter] ?? 0;
      return new Tine(index, letter, octave, midiPitch(letter, octave) + shift);
    });
    return new Instrument(instrumentId, tuningId, tines);
  }
}

/** MIDI pitch of a natural note: ('C', 4) -> 60. */
export function midiPitch(letter, octave) {
  return (octave + 1) * 12 + LETTER_PITCH_CLASS[LETTERS.indexOf(letter)];
}
