// Display and practice preferences (REQUIREMENTS.md, section 7), kept between launches in
// localStorage; listeners hear every change. Port of the Android app's data/Settings.kt.

const KEY = "kalimba-flow.settings";

const DEFAULTS = {
  /** The user's kalimba, an instrument id of instruments.json: songs open on it when it has their notes. */
  instrument: "kalimba-21",
  labelMode: "digits",
  octaveColors: true,
  /** Tab text size in CSS px: the tab is read from a phone standing on the kalimba. */
  tabFontSize: 30,
  /**
   * Text size in CSS px of the lane labels and the falling notes in Hero; the notes grow to fit it.
   * A size too wide for the lanes is drawn as large as they allow.
   */
  heroFontSize: 12,
  /** Seconds a falling note takes to cross the field (REQUIREMENTS.md, section 4); independent of the tempo. */
  fallSeconds: 3,
  /** The song screen opens in the mode used last. */
  heroMode: false,
  /** A pause between notes longer than this many dashes (eighths) of the tab is cut down to it. */
  maxPauseDashes: 3,
  /** Playback starts at the first note rather than at the silence some files open with. */
  skipLeadingPause: true,
  /** In Hero the hit strip lights up under a falling note, brighter as it comes closer. */
  approachGlow: true,
  /** While the microphone listens, the phone plays the song too; off, it would hear itself (REQUIREMENTS.md, section 12). */
  micSongSound: false,
  /** 0..1: the higher, the softer a pluck the microphone hears. */
  micSensitivity: 0.5,
  /**
   * Milliseconds taken off every pluck the microphone hears before it is graded: what the
   * microphone, the screen and the player's habit add to it.
   */
  micLatencyMs: 0,
  /** With the microphone on, the song waits at each note until it is played (REQUIREMENTS.md, section 14). */
  practiceWaiting: false,
  /** The metronome clicks on the song's beats, accenting each measure's first, instead of at a tempo of its own. */
  metronomeSync: true,
  /** The order of the song list: title, added, duration, artist. */
  songSort: "title",
  /** "" for the system's language, or "ru", "en". */
  language: "",
  /** Lane calibrations by instrument id: { widthMm, offsetMm }. */
  calibrations: {},
};

/**
 * The block of lanes, calibrated as a whole: its width and its shift from the screen center,
 * in millimeters, so a calibration fits the physical kalimba rather than a pixel density.
 * A standard 13 cm kalimba has its tines over about 110 mm.
 */
export const DEFAULT_CALIBRATION = Object.freeze({ widthMm: 110, offsetMm: 0 });

class Settings {
  constructor() {
    this.values = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    this.listeners = new Set();
  }

  get(key) {
    return this.values[key];
  }

  set(key, value) {
    if (this.values[key] === value) return;
    this.values[key] = value;
    localStorage.setItem(KEY, JSON.stringify(this.values));
    for (const listener of this.listeners) listener(key, value);
  }

  /** Calls [listener] with (key, value) on every change; returns the function that stops it. */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Where the lanes lie on the screen, fitted to the real tines; kept per instrument profile. */
  calibration(instrumentId) {
    return this.values.calibrations[instrumentId] ?? DEFAULT_CALIBRATION;
  }

  setCalibration(instrumentId, calibration) {
    this.set("calibrations", { ...this.values.calibrations, [instrumentId]: calibration });
  }
}

export const settings = new Settings();
