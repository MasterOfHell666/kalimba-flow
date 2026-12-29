import { AudioEngine, Player } from "./audio.js";
import { applyI18n, getLang, gmFamily, noteName, setLang, t } from "./i18n.js";
import { OriginalPlayer } from "./soundfont.js";
import { deleteRange, insertEvent, removeEvents, setNotes } from "./edit.js";
import { Catalog } from "../js/core/catalog.js";
import { convert, songReport } from "../js/core/convert.js";
import { readMidi } from "../js/core/midi-reader.js";
import { eventEnd, parseSong, songToJson } from "../js/core/song.js";
import { buildTab, isNote, tabText, tineLabel } from "../js/core/tab.js";
import { TempoMap } from "../js/core/tempo-map.js";
import { settings } from "../js/data/settings.js";
import { SongRepository } from "../js/data/songs.js";

const MAX_MB = 2;
// The page shares its address, and so the storage, with the app.
const OPTIONS_KEY = "kalimba-flow.converter.options";
const SOUNDFONT_KEY = "kalimba-flow.converter.soundfont";

const $ = (id) => document.getElementById(id);
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const pitchName = (p) => NOTE_NAMES[p % 12] + (Math.floor(p / 12) - 1);
const formatTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// The Android app shows this page in a window of its own and gives it this object: its language, its
// kalimba, and its library to put songs into. Links that leave the page are followed by the app too.
const androidApp = window.KalimbaApp ?? null;
if (androidApp) {
  settings.set("language", androidApp.language());
  settings.set("instrument", androidApp.instrument());
}

const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) || "{}");
const state = {
  catalog: null,
  songs: null, // the app's library
  file: null,
  midi: null, // what the MIDI file holds
  result: null, // the tab shown: { song, instrument, report, tab, text }
  selectedParts: new Set(), // go into the tab and sound when the original plays
  kind: null, // "midi" or "song" (a ready .kalimba.json tab)
  song: null, // the opened song file
  editedSong: null, // the tab after manual edits; null = as converted or as in the file
  droppedByConversion: 0, // a song file does not keep dropped notes, so the report takes them from here
  source: "tab",
  soundfont: localStorage.getItem(SOUNDFONT_KEY) === "1", // play the original through the SoundFont
  options: {
    instrument: settings.get("instrument"), // the app's setting; another one chosen here is for this visit only
    tuning: saved.tuning,
    chords: saved.chords ?? false,
    maxChord: saved.maxChord ?? 3,
    transpose: null,
    outOfScale: saved.outOfScale ?? "nearest",
    quantize: saved.quantize ?? "1/16",
    labels: saved.labels ?? "digits",
  },
};

const engine = new AudioEngine();
const tabPlayer = new Player(engine); // the tab, with the kalimba sound
const synthPlayer = new Player(engine); // the original, with the built-in synth
const soundfontPlayer = new OriginalPlayer(engine); // the original, with the SoundFont (optional)
let player = tabPlayer; // the one the transport controls
let events = []; // song events with times in seconds, same order as result.song.events
let tabItems = []; // every note and dash of the tab in time order: { time, beat, event, el }
let playingIndex = -1; // into tabItems
// Songs before (undo) and after (redo) the current one; null stands for the tab without edits.
const history = { undo: [], redo: [] };

function setStatus(text) {
  $("status").textContent = text;
}

function showError(message, title = t("error")) {
  $("error-title").textContent = title;
  $("error-message").textContent = message;
  const dialog = $("error-dialog");
  if (!dialog.open) dialog.showModal();
}

// --- file ----------------------------------------------------------------------

async function openFile(file) {
  if (!file) return;
  try {
    if (file.size > MAX_MB * 1024 * 1024) throw new Error(t("fileTooLarge", { mb: MAX_MB }));
    if (/\.json$/i.test(file.name)) await openSong(file);
    else await openMidi(file);
    setStatus("");
  } catch (e) {
    showError(e.message, t("openError", { name: file.name }));
  }
}

async function openMidi(file) {
  const midi = readMidi(new Uint8Array(await file.arrayBuffer())); // an invalid file leaves the current one open
  player.stop();
  state.kind = "midi";
  state.song = null;
  forgetEdits();
  state.file = file;
  state.midi = midi;
  state.selectedParts = new Set(midi.parts.filter((p) => !p.isDrum).map((p) => p.id));
  state.options.transpose = null;
  $("opt-transpose-auto").checked = true;
  $("file-name").textContent = file.name;
  $("song-title").value = file.name.replace(/\.midi?$/i, "");
  renderMode();
  renderFacts(midi.tempo[0].bpm, midi.timeSignature, midi.seconds(midi.endTick));
  renderParts();
  runConvert();
}

async function openSong(file) {
  const { song } = parseSong(await file.text(), state.catalog); // an invalid file leaves the current one open
  player.stop();
  state.kind = "song";
  state.song = song;
  forgetEdits();
  state.file = file;
  state.midi = null;
  $("file-name").textContent = file.name;
  $("song-title").value = song.title;
  renderMode();
  runConvert();
  const last = events.at(-1);
  renderFacts(song.tempo[0].bpm, song.timeSignature, last ? last.time + last.duration : 0);
}

function renderFacts(bpm, timeSignature, duration) {
  $("file-section").hidden = false;
  $("fact-bpm").textContent = Math.round(bpm);
  $("fact-timesig").textContent = timeSignature.join("/");
  $("fact-duration").textContent = formatTime(duration);
}

// A ready tab keeps its instrument and tuning and has no original or conversion settings.
function renderMode() {
  const song = state.kind === "song";
  $("parts-block").hidden = song;
  $("song-note").hidden = !song;
  $("src-original").disabled = song;
  if (song) setSource("tab");
  $("conversion-section").hidden = song;
  $("opt-instrument").disabled = song;
  $("opt-tuning").disabled = song;
  renderProfiles();
}

function renderParts() {
  const list = $("parts");
  list.replaceChildren();
  for (const part of state.midi.parts) {
    const li = document.createElement("li");
    li.classList.toggle("drum", part.isDrum);

    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = state.selectedParts.has(part.id);
    box.addEventListener("change", () => {
      if (box.checked) state.selectedParts.add(part.id);
      else state.selectedParts.delete(part.id);
      conversionChanged();
    });

    const info = document.createElement("div");
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = part.name || t("noName");
    const meta = document.createElement("div");
    meta.className = "meta";
    const kind = part.isDrum ? t("drums") : gmFamily(part.program);
    meta.textContent = `${kind} · ${part.noteCount} ${t("notes")} · ${pitchName(part.minPitch)}–${pitchName(part.maxPitch)}`;
    info.append(name, meta);

    li.append(box, info);
    list.append(li);
  }
}

// --- conversion ----------------------------------------------------------------

function runConvert() {
  if (!state.file) return;
  // An opened song file is kept parsed, so it is shown the same way as an edited tab.
  const ready = state.editedSong ?? (state.kind === "song" ? state.song : null);
  const { instrument: instrumentId, tuning } = ready ?? state.options;
  const instrument = state.catalog.build(instrumentId, tuning);
  const { song, report } = ready
    ? { song: ready, report: songReport(ready) }
    : convert(state.midi, instrument, { ...state.options, parts: [...state.selectedParts] }, { file: state.file.name });
  const tab = buildTab(song, instrument, label);
  applyResult({ song, instrument, report, tab, text: tabText(tab) });
}

function label(tine) {
  return tineLabel(tine, state.options.labels, getLang(), state.catalog.labelMiddleOctave);
}

// The song's events with times in seconds, for playback and highlighting.
function timedEvents(song) {
  const tempoMap = new TempoMap(song.tempo);
  return song.events.map((e) => {
    const time = tempoMap.secondsAt(e.beat);
    return { time, duration: tempoMap.secondsAt(eventEnd(e)) - time, notes: e.notes };
  });
}

function applyResult(result) {
  const wasPlaying = player.playing;
  const position = player.position;
  if (state.kind === "midi" && !state.editedSong) state.droppedByConversion = result.report.dropped;
  else if (state.kind === "midi") result.report.dropped = state.droppedByConversion;
  state.result = result;
  events = timedEvents(result.song);
  renderTab();
  renderReport();
  renderEditState();
  if (popup?.kind === "note") renderPopup(); // a chord being edited stays open
  else closePopup();
  loadPlayback();
  if (wasPlaying) player.play(position);
  else player.seek(Math.min(position, player.duration));
}

function renderReport() {
  const r = state.result.report;
  $("report-section").hidden = false;
  $("library-note").hidden = true; // it was about the tab before this change
  $("export-section").hidden = false;
  const rows = [
    [t("rExact"), r.exact],
    [t("rOctave"), r.octave],
    [t("rReplaced"), r.replaced],
    [t("rDropped"), r.dropped],
    [t("rTranspose"), `${r.transpose > 0 ? "+" : ""}${r.transpose} ${r.autoTranspose ? t("rAuto") : ""}`],
  ];
  $("report").replaceChildren(
    ...rows.flatMap(([k, v]) => {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      return [dt, dd];
    }),
  );
  if (r.autoTranspose) $("opt-transpose").value = r.transpose;
}

function renderTab() {
  const tab = $("tab");
  tab.replaceChildren();
  tabItems = [];
  playingIndex = -1;
  const tempoMap = new TempoMap(state.result.song.tempo);
  const measures = state.result.tab;
  $("tab-empty").hidden = measures.length > 0;
  $("tab-empty").textContent = state.file ? t("noNotes") : t("dropHint");

  measures.forEach((measure, m) => {
    const el = document.createElement("span");
    el.className = "measure";
    measure.forEach((item, i) => {
      const span = document.createElement("span");
      span.textContent = item.text;
      if (isNote(item)) {
        const statuses = events[item.event].notes.map((n) => n.status);
        span.className = "note";
        if (statuses.includes("replaced")) span.classList.add("replaced");
        else if (statuses.includes("octave")) span.classList.add("octave");
      } else {
        span.className = "dash";
      }
      span.dataset.item = tabItems.length;
      tabItems.push({ time: tempoMap.secondsAt(item.beat), beat: item.beat, event: item.event, el: span });
      el.append(span);
      if (!item.joinNext && i < measure.length - 1) el.append(" ");
    });
    // The barline belongs to its measure, so a wrapped line never starts with one.
    if (m < measures.length - 1) {
      const bar = document.createElement("span");
      bar.className = "bar";
      bar.textContent = "|";
      el.append(bar);
    }
    tab.append(el);
  });
}

// --- playback ------------------------------------------------------------------

function loadPlayback() {
  if (!state.result) return;
  const next = state.source === "tab" ? tabPlayer : state.soundfont ? soundfontPlayer : synthPlayer;
  if (next !== player) player.stop();
  player = next;
  player.setRate($("tempo").value / 100);
  let hasNotes;
  if (state.source === "tab") {
    const items = events.map((e) => ({
      time: e.time,
      play: (at) => e.notes.forEach((n) => engine.kalimba(at, n.pitch)),
    }));
    const last = events.at(-1);
    tabPlayer.load(items, last ? last.time + last.duration + 1 : 0);
    hasNotes = items.length > 0;
  } else if (next === soundfontPlayer) {
    // Only the selected parts sound; the SoundFont synth mutes whole MIDI channels.
    const parts = state.midi.parts.filter((p) => state.selectedParts.has(p.id));
    soundfontPlayer.setAudibleChannels(new Set(parts.map((p) => p.channel)));
    if (soundfontPlayer.file !== state.file) soundfontPlayer.load(state.file, state.midi.seconds(state.midi.endTick));
    hasNotes = state.midi.notes.length > 0;
  } else {
    const { midi } = state;
    const items = midi.notes
      .filter((n) => state.selectedParts.has(n.part))
      .map((n) => {
        const { program, isDrum } = midi.parts[n.part];
        const time = midi.seconds(n.start);
        const duration = midi.seconds(n.end) - time;
        return { time, play: (at, rate) => engine.gm(at, duration / rate, n.pitch, n.velocity, program, isDrum) };
      });
    synthPlayer.load(items, midi.seconds(midi.endTick));
    hasNotes = midi.notes.length > 0;
  }
  $("play").disabled = !hasNotes;
  $("stop").disabled = !hasNotes;
  $("seek").disabled = !hasNotes;
}

function highlight(time) {
  // The last note or dash that has started: during a rest its dash is highlighted.
  let lo = 0;
  let hi = tabItems.length - 1;
  let index = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (tabItems[mid].time <= time + 1e-3) {
      index = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (!player.playing && time === 0) index = -1;
  if (index === playingIndex) return;
  tabItems[playingIndex]?.el.classList.remove("playing");
  playingIndex = index;
  const el = tabItems[index]?.el;
  if (el) {
    el.classList.add("playing");
    if (player.playing) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}

for (const p of [tabPlayer, synthPlayer, soundfontPlayer]) {
  p.onPosition = (time) => {
    if (p !== player) return;
    $("position").textContent = `${formatTime(time)} / ${formatTime(player.duration)}`;
    if (player.duration > 0) $("seek").value = Math.round((time / player.duration) * 1000);
    highlight(time);
  };
  p.onStateChange = (playing) => {
    if (p !== player) return;
    $("play").textContent = playing ? "❚❚" : "▶";
    $("play").title = playing ? t("pause") : t("play");
  };
}
soundfontPlayer.onLoading = (loading) => setStatus(loading ? t("loadingSoundfont") : "");
soundfontPlayer.onError = (e) => {
  setSoundfont(false);
  showError(e.message, t("soundfontError"));
};

// Switches the original between the built-in synth and the SoundFont, keeping the position.
async function setSoundfont(on) {
  state.soundfont = on;
  $("opt-soundfont").checked = on;
  localStorage.setItem(SOUNDFONT_KEY, on ? "1" : "0");
  if (on) {
    try {
      await soundfontPlayer.preload();
    } catch (e) {
      soundfontPlayer.onError(e);
      return;
    }
  }
  if (state.source === "original" && state.result) reloadPlayback();
}

function setSource(source) {
  if (state.source === source) return;
  state.source = source;
  $("src-tab").classList.toggle("active", source === "tab");
  $("src-original").classList.toggle("active", source === "original");
  $("soundfont-field").hidden = source !== "original";
  reloadPlayback();
}

// Reloads what plays after a change of source or sound, continuing from the same position.
function reloadPlayback() {
  const position = player.position;
  const wasPlaying = player.playing;
  loadPlayback();
  if (wasPlaying) player.play(position);
  else player.seek(position);
}

// --- options -------------------------------------------------------------------

function saveOptions() {
  const { transpose, instrument, ...rest } = state.options;
  localStorage.setItem(OPTIONS_KEY, JSON.stringify(rest));
}

function fillSelect(select, items, value) {
  select.replaceChildren(
    ...items.map((item) => {
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent = item.name[getLang()];
      return option;
    }),
  );
  select.value = value;
}

function renderProfiles() {
  const c = state.catalog;
  const profile = state.kind === "song" ? state.song : state.options;
  fillSelect($("opt-instrument"), c.instruments, profile.instrument);
  fillSelect($("opt-tuning"), c.tunings, profile.tuning);
  const tuning = c.tunings.find((x) => x.id === profile.tuning);
  const shifts = Object.entries(tuning.shifts);
  $("retune").textContent = shifts.length
    ? t("retune", {
        list: shifts
          .map(([letter, s]) => `${noteName(letter)} → ${noteName(letter)}${s > 0 ? "♯" : "♭"}`)
          .join(", "),
      })
    : t("retuneNone");
}

function bindOptions() {
  const bind = (id, key, parse = (v) => v, prop = "value") => {
    const el = $(id);
    el[prop] = state.options[key];
    el.addEventListener("change", () => {
      state.options[key] = parse(el[prop]);
      saveOptions();
      if (key === "tuning" || key === "instrument") renderProfiles();
      $("max-chord-field").hidden = !state.options.chords;
      if (key === "labels") runConvert(); // keeps the edits
      else conversionChanged();
    });
  };
  bind("opt-instrument", "instrument");
  bind("opt-tuning", "tuning");
  bind("opt-chords", "chords", Boolean, "checked");
  bind("opt-max-chord", "maxChord", Number);
  bind("opt-out-of-scale", "outOfScale");
  bind("opt-quantize", "quantize");
  bind("opt-labels", "labels");
  $("max-chord-field").hidden = !state.options.chords;

  const auto = $("opt-transpose-auto");
  const value = $("opt-transpose");
  value.disabled = auto.checked;
  auto.addEventListener("change", () => {
    value.disabled = auto.checked;
    state.options.transpose = auto.checked ? null : Number(value.value) || 0;
    conversionChanged();
  });
  value.addEventListener("change", () => {
    state.options.transpose = Math.max(-24, Math.min(24, Math.round(Number(value.value) || 0)));
    value.value = state.options.transpose;
    conversionChanged();
  });
}

// --- manual editing (CONVERTER.md, section 6.1) --------------------------------

// What the popup edits: { kind: "note", event, slot, chord, x, y } or { kind: "range", from, to, x, y }.
// A note popup opened on a dash has no event yet, only the slot ({ beat, duration }) a new note goes into.
let popup = null;
let drag = null; // a selection being dragged over the tab: { start, end, moved } (indexes into tabItems)
let suppressClick = false; // the click that ends a drag must not start playback

function itemIndex(el) {
  const index = el?.dataset?.item;
  return index === undefined ? null : Number(index);
}

// The item under the pointer while selecting; in the space between two items, the nearer one.
function itemAt(e) {
  const index = itemIndex(e.target);
  if (index !== null) return index;
  const measure = e.target.closest?.(".measure");
  if (!measure) return null;
  let best = null;
  let bestDistance = Infinity;
  for (const el of measure.querySelectorAll("[data-item]")) {
    const r = el.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom) continue;
    const distance = Math.max(r.left - e.clientX, e.clientX - r.right, 0);
    if (distance < bestDistance) [best, bestDistance] = [itemIndex(el), distance];
  }
  return best;
}

function edit(song) {
  history.undo.push(state.editedSong);
  history.redo = [];
  state.editedSong = song;
  runConvert();
}

function stepHistory(from, to) {
  if (!from.length) return;
  to.push(state.editedSong);
  state.editedSong = from.pop();
  closePopup();
  runConvert();
}

// Back to the tab as converted (or as in the file); undo brings the edits back.
function resetEdits() {
  closePopup();
  edit(null);
}

function forgetEdits() {
  state.editedSong = null;
  history.undo = [];
  history.redo = [];
  closePopup();
}

// New conversion settings: the edits were made on the old tab, so undo can no longer bring them back.
function conversionChanged() {
  forgetEdits();
  renderEditState();
  runConvert();
}

// While the tab has edits, conversion settings are locked: converting again would wipe the edits.
function renderEditState() {
  const edited = state.editedSong !== null;
  $("undo").disabled = !history.undo.length;
  $("redo").disabled = !history.redo.length;
  $("reset-edits").hidden = !edited;
  $("edited-note").hidden = !edited;
  for (const id of ["parts-block", "profile-fields", "conversion-fields"]) $(id).disabled = edited;
}

function showSelection(from, to) {
  tabItems.forEach((item, i) => item.el.classList.toggle("selected", i >= from && i <= to));
}

function closePopup() {
  popup = null;
  $("popup").hidden = true;
  showSelection(0, -1);
}

function openNotePicker(index, x, y) {
  showSelection(0, -1);
  const { event, beat } = tabItems[index];
  if (isNote(tabItems[index])) {
    popup = { kind: "note", event, slot: null, chord: state.result.song.events[event].notes.length > 1, x, y };
  } else {
    // A dash stands for an empty slot up to the next note or dash.
    const duration = (tabItems[index + 1]?.beat ?? beat + 0.5) - beat;
    popup = { kind: "note", event: null, slot: { beat, duration }, chord: false, x, y };
  }
  renderPopup();
}

function openRangeMenu(from, to, x, y) {
  popup = { kind: "range", from, to, x, y };
  showSelection(from, to);
  renderPopup();
}

function button(text, onClick, className = "button") {
  const b = document.createElement("button");
  b.className = className;
  b.textContent = text;
  b.addEventListener("click", onClick);
  return b;
}

function renderPopup() {
  const el = $("popup");
  const song = state.result.song;
  if (popup.kind === "note") {
    const event = popup.event === null ? { notes: [] } : song.events[popup.event];
    if (!event) return closePopup();
    el.replaceChildren(notePicker(song, event));
  } else {
    el.replaceChildren(rangeMenu(song));
  }
  // Next to the pointer, kept inside the window.
  el.hidden = false;
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(8, Math.min(popup.x, innerWidth - r.width - 8))}px`;
  el.style.top = `${popup.y + 12 + r.height > innerHeight ? Math.max(8, popup.y - r.height - 12) : popup.y + 12}px`;
}

// The kalimba's tines as they lie on the instrument: longer bars sound lower.
function notePicker(song, event) {
  const box = document.createElement("div");
  const title = document.createElement("div");
  title.className = "popup-title";
  title.textContent = popup.chord ? t("pickChord") : t("pickNote");

  const tines = state.result.instrument.tines;
  const low = Math.min(...tines.map((x) => x.pitch));
  const high = Math.max(...tines.map((x) => x.pitch));
  const current = new Set(event.notes.map((n) => n.tine));
  const row = document.createElement("div");
  row.className = "tines";
  tines.forEach((tine, i) => {
    const b = button(label(tine), () => pickTine(i), "tine");
    b.style.height = `${44 + ((high - tine.pitch) / Math.max(1, high - low)) * 56}px`;
    b.classList.toggle("current", current.has(i));
    row.append(b);
  });

  const actions = document.createElement("div");
  actions.className = "popup-actions";
  const chord = document.createElement("label");
  chord.className = "check";
  const box2 = document.createElement("input");
  box2.type = "checkbox";
  box2.checked = popup.chord;
  box2.addEventListener("change", () => {
    popup.chord = box2.checked;
    renderPopup();
  });
  const chordText = document.createElement("span");
  chordText.textContent = t("chordMode");
  chord.append(box2, chordText);
  const index = popup.event;
  actions.append(chord);
  if (index !== null) {
    actions.append(
      button(t("restNote"), () => {
        closePopup();
        edit(removeEvents(song, [index]));
      }),
    );
  }
  box.append(title, row, actions);
  return box;
}

function pickTine(i) {
  const song = state.result.song;
  const tine = state.result.instrument.tines[i];
  const note = { tine: i, pitch: tine.pitch };
  engine.ensure();
  if (popup.event === null) {
    // A new note in an empty slot; in chord mode the popup goes on with the new event.
    const { beat, duration } = popup.slot;
    engine.kalimba(engine.now, tine.pitch);
    if (popup.chord) Object.assign(popup, { event: song.events.filter((e) => e.beat < beat).length, slot: null });
    else closePopup();
    edit(insertEvent(song, beat, duration, [note]));
    return;
  }
  const index = popup.event;
  const event = song.events[index];
  const has = event.notes.some((n) => n.tine === i);
  let notes;
  if (popup.chord) notes = has ? event.notes.filter((n) => n.tine !== i) : [...event.notes, note];
  else notes = has && event.notes.length === 1 ? null : [note];
  if (!has || !popup.chord) engine.kalimba(engine.now, tine.pitch);
  if (!popup.chord) closePopup(); // a single note is replaced at once; a chord stays open for more
  if (notes) edit(setNotes(song, index, notes));
}

function rangeMenu(song) {
  const items = tabItems.slice(popup.from, popup.to + 1);
  const indexes = items.filter(isNote).map((item) => item.event);
  // The passage runs up to the next note or dash; at the end of the tab, there is nothing to move.
  const from = items[0].beat;
  const to = tabItems[popup.to + 1]?.beat ?? Infinity;

  const box = document.createElement("div");
  box.className = "popup-actions";
  const clear = button(t("clearRange"), () => {
    closePopup();
    edit(removeEvents(song, indexes));
  });
  clear.disabled = indexes.length === 0;
  const remove = button(t("deleteRange"), () => {
    closePopup();
    edit(deleteRange(song, from, to));
  });
  box.append(clear, remove);
  return box;
}

function bindEditing() {
  const tab = $("tab");
  tab.addEventListener("mousedown", (e) => {
    const index = itemAt(e);
    if (e.button !== 0 || index === null) return;
    e.preventDefault(); // no text selection while dragging
    closePopup();
    drag = { start: index, end: index, moved: false };
  });
  document.addEventListener("mousemove", (e) => {
    if (!drag) return;
    const index = itemAt(e);
    if (index === null || index === drag.end) return;
    drag.end = index;
    drag.moved = true;
    showSelection(Math.min(drag.start, drag.end), Math.max(drag.start, drag.end));
  });
  document.addEventListener("mouseup", (e) => {
    if (!drag) return;
    const { start, end, moved } = drag;
    drag = null;
    if (!moved) return;
    suppressClick = true;
    setTimeout(() => (suppressClick = false));
    openRangeMenu(Math.min(start, end), Math.max(start, end), e.clientX, e.clientY);
  });
  tab.addEventListener("contextmenu", (e) => {
    const index = itemIndex(e.target);
    if (index === null) return;
    e.preventDefault();
    if (popup?.kind === "range" && index >= popup.from && index <= popup.to) return; // the selection's menu is open
    openNotePicker(index, e.clientX, e.clientY);
  });
  document.addEventListener("mousedown", (e) => {
    if (popup && !$("popup").contains(e.target) && !tab.contains(e.target)) closePopup();
  });
  $("undo").addEventListener("click", () => stepHistory(history.undo, history.redo));
  $("redo").addEventListener("click", () => stepHistory(history.redo, history.undo));
  $("reset-edits").addEventListener("click", resetEdits);
  $("edited-reset").addEventListener("click", resetEdits);
}

// --- export --------------------------------------------------------------------

function saveFile(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function baseName() {
  return ($("song-title").value.trim() || "song").replace(/[\\/:*?"<>|]/g, "_");
}

// The song as it is saved: the tab shown, under the title typed in.
function namedSong() {
  return { ...state.result.song, title: $("song-title").value.trim() };
}

async function importSong(text) {
  if (!androidApp) return state.songs.importText(text);
  // Only plain values pass between the page and the Android app.
  const { error, ...added } = JSON.parse(androidApp.addSong(text));
  if (error) throw new Error(error);
  return added;
}

// Puts the song into the app's library; one with the same title is replaced, as when importing a file.
async function addToLibrary() {
  try {
    const { id, title, replaced } = await importSong(songToJson(namedSong()));
    const link = document.createElement("a");
    link.href = `../#/song/${encodeURIComponent(id)}`;
    link.textContent = t("openInApp");
    $("library-note").replaceChildren(t(replaced ? "songUpdated" : "songAdded", { title }), " ", link);
    $("library-note").hidden = false;
  } catch (e) {
    showError(e.message, t("libraryError"));
  }
}

// --- wiring --------------------------------------------------------------------

function bindUi() {
  $("file-input").addEventListener("change", (e) => openFile(e.target.files[0]));

  const zone = $("drop-zone");
  zone.addEventListener("dragover", (e) => {
    e.preventDefault();
    zone.classList.add("dragover");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("dragover"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("dragover");
    openFile(e.dataTransfer.files[0]);
  });

  $("tab").addEventListener("click", (e) => {
    const index = itemIndex(e.target);
    if (index === null || suppressClick) return;
    setSource("tab");
    player.play(tabItems[index].time);
  });
  bindEditing();

  $("play").addEventListener("click", () => (player.playing ? player.pause() : player.play()));
  $("stop").addEventListener("click", () => player.stop());
  $("seek").addEventListener("input", (e) => player.seek((e.target.value / 1000) * player.duration));
  $("tempo").addEventListener("input", (e) => {
    $("tempo-value").textContent = `${e.target.value}%`;
    player.setRate(e.target.value / 100);
  });
  $("src-tab").addEventListener("click", () => setSource("tab"));
  $("src-original").addEventListener("click", () => setSource("original"));
  $("opt-soundfont").checked = state.soundfont;
  $("opt-soundfont").addEventListener("change", (e) => setSoundfont(e.target.checked));

  $("add-to-library").addEventListener("click", addToLibrary);
  // The Android app's window has no downloads.
  $("save-song").hidden = $("save-tab").hidden = Boolean(androidApp);
  // The app's music stops when it goes to the background; the page's own would play on.
  if (androidApp) {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && player.playing) player.pause();
    });
  }
  $("save-song").addEventListener("click", () => saveFile(`${baseName()}.kalimba.json`, songToJson(namedSong())));
  $("save-tab").addEventListener("click", () => saveFile(`${baseName()}.txt`, state.result.text));

  document.addEventListener("keydown", (e) => {
    if (e.code === "Escape") closePopup();
    if (e.code === "Space" && !["INPUT", "SELECT"].includes(e.target.tagName) && !$("play").disabled) {
      e.preventDefault();
      player.playing ? player.pause() : player.play();
    }
  });

  for (const b of document.querySelectorAll("[data-lang]")) {
    b.addEventListener("click", () => {
      setLang(b.dataset.lang);
      refreshLanguage();
      runConvert(); // solfège labels depend on the language
    });
  }
}

function refreshLanguage() {
  applyI18n();
  for (const b of document.querySelectorAll("[data-lang]")) b.classList.toggle("active", b.dataset.lang === getLang());
  renderProfiles();
  if (state.midi) renderParts();
  if (state.result) renderReport();
  player.onStateChange(player.playing);
}

async function init() {
  state.catalog = Catalog.parse(await (await fetch("../shared/instruments.json")).text());
  state.songs = new SongRepository(state.catalog);
  const ids = (list) => list.map((x) => x.id);
  if (!ids(state.catalog.tunings).includes(state.options.tuning)) state.options.tuning = state.catalog.defaultTuning;
  document.documentElement.lang = getLang();
  refreshLanguage();
  bindOptions();
  bindUi();
}

init().catch((e) => showError(e.message));
