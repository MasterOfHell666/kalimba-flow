import { getEngine } from "../audio/engine.js";
import { clickGrid } from "../core/click-grid.js";
import { PauseCut, songWithPausesCut, tabWithPausesCut } from "../core/pauses.js";
import { GRADES, Performance, pluck } from "../core/performance.js";
import { LoadedSong, SongFormatError, songOnInstrument, withNoteAdded, withNoteChanged } from "../core/song.js";
import { buildTab, isNote, tineLabel } from "../core/tab.js";
import { settings } from "../data/settings.js";
import { openDialog, showSnackbar, slider, switchRow } from "./dialogs.js";
import { h, iconButton, svg } from "./dom.js";
import { heroView } from "./hero-view.js";
import { BackIcon, CloseIcon, EditIcon, FullscreenExitIcon, FullscreenIcon, LoopIcon, MetronomeIcon, MicIcon, PauseIcon, PlayIcon, SaveIcon, SettingsIcon, ToStartIcon, UndoIcon } from "./icons.js";
import { currentLang, t } from "./i18n.js";
import { keepScreenOn } from "./keep-awake.js";
import { openNoteEditDialog } from "./note-edit-dialog.js";
import { MAX_LATENCY, MIN_LATENCY, openSettings } from "./settings-dialog.js";
import { tabView } from "./tab-view.js";

const MIN_TEMPO = 25;
const MAX_TEMPO = 150;
const TEMPO_STEP = 5;
const MIN_BPM = 30;
const MAX_BPM = 240;
/** Notes played before how early or late they were on average is worth taking off. */
const MIN_FOR_OFFSET = 8;
const MIN_OFFSET_MS = 15;

/** The loop is being chosen on the tab: its first note, then its last. */
const Pick = Object.freeze({ NONE: 0, FIRST: 1, LAST: 2 });

/**
 * The song screen (port of SongScreen.kt): its title, the edits' undo and save, the settings, and
 * the player. Returns { element, dispose, hasEdits, confirmLeave } for the app's frame.
 */
export function songScreen({ app, id, onBack }) {
  const engine = getEngine();
  /** The song as edited; differs from [saved], the song as stored, while there are unsaved edits. */
  let loaded = null;
  let saved = null;
  let player = null;
  let mismatch = null;
  const edited = () => loaded !== saved;

  const title = h("h1", { class: "song-screen-title" });
  const undo = iconButton(UndoIcon, t("edits_discard"), () => {
    loaded = saved;
    showEdits();
    player.setOriginal(loaded);
  });
  const save = iconButton(SaveIcon, t("edits_save"), () => store());
  // The whole page, not this screen alone: the dialogs and the snackbar are outside it.
  const fullscreen = iconButton(FullscreenIcon, t("fullscreen"), () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  });
  // Safari on iPhone has no full screen for pages: only the Home Screen app is without the browser's bars.
  fullscreen.hidden = !document.fullscreenEnabled;
  const body = h("div", { class: "song-body" });
  const element = h(
    "div",
    { class: "screen song-screen" },
    h(
      "header",
      { class: "song-header" },
      iconButton(BackIcon, t("back"), () => leave()),
      title,
      undo,
      save,
      fullscreen,
      iconButton(SettingsIcon, t("settings"), () => {
        // With the song loaded, its player shows the settings: they can calibrate its lanes.
        if (player) player.showSettings();
        else openSettings();
      }),
    ),
    body,
  );

  function showEdits() {
    undo.disabled = save.disabled = !edited();
  }
  showEdits();

  /** Full screen is also left without the button: with Escape or a gesture. */
  function showFullscreen() {
    const on = Boolean(document.fullscreenElement);
    const label = t(on ? "fullscreen_exit" : "fullscreen");
    fullscreen.replaceChildren(svg(on ? FullscreenExitIcon : FullscreenIcon));
    fullscreen.setAttribute("aria-label", label);
    fullscreen.title = label;
  }
  document.addEventListener("fullscreenchange", showFullscreen);
  showFullscreen();

  // The screen stays on while a song is open: the phone stands over the kalimba, untouched.
  const letScreenSleep = keepScreenOn();

  app.songs.load(id).then(
    (song) => {
      if (disposed) return;
      if (!song) {
        body.replaceChildren(h("p", { class: "song-error", text: t("song_missing") }));
        return;
      }
      const artist = song.song.artist?.trim();
      title.textContent = artist ? `${song.song.title} — ${artist}` : song.song.title;
      const fitted = songOnInstrument(song, settings.get("instrument"), app.catalog);
      if (fitted.missing) warnMismatch(song, fitted.missing);
      else open(fitted.loaded);
    },
    (e) => {
      if (!(e instanceof SongFormatError)) throw e;
      body.replaceChildren(h("p", { class: "song-error", text: t("song_broken", e.message) }));
    },
  );

  function open(song) {
    loaded = saved = song;
    player = songPlayer({
      app,
      engine,
      original: song,
      onEdit: (edit) => {
        loaded = new LoadedSong(edit, loaded.instrument);
        showEdits();
        return loaded;
      },
    });
    body.replaceChildren(player.element);
  }

  /** The song has notes the user's kalimba doesn't: it opens on its own kalimba, if at all. */
  function warnMismatch(song, missing) {
    const tines = app.catalog.instrumentDef(settings.get("instrument")).tines.length;
    const total = song.song.events.reduce((n, e) => n + e.notes.length, 0);
    const back = () => {
      mismatch.close();
      onBack();
    };
    mismatch = openDialog({
      title: t("kalimba_mismatch_title"),
      body: [
        h("p", {
          class: "dialog-text",
          text: t("kalimba_mismatch_message", tines, song.instrument.tines.length, missing, total),
        }),
      ],
      buttons: [
        { label: t("cancel"), onClick: back },
        {
          label: t("open_anyway"),
          onClick: () => {
            mismatch.close();
            open(song);
          },
        },
      ],
      onDismiss: back,
    });
  }

  /** Writes the edits to the song's record; returns whether they were written. */
  async function store() {
    try {
      await app.songs.save(id, loaded.song);
      saved = loaded;
      showEdits();
      return true;
    } catch (e) {
      showSnackbar(t("note_save_failed", e.message ?? ""));
      return false;
    }
  }

  function leave() {
    if (edited()) confirmLeave(onBack);
    else onBack();
  }

  function confirmLeave(onLeave) {
    const d = openDialog({
      title: t("edits_unsaved_title"),
      body: [h("p", { class: "dialog-text", text: t("edits_unsaved_message") })],
      buttons: [
        { label: t("cancel"), onClick: () => d.close() },
        {
          label: t("edits_dont_save"),
          onClick: () => {
            d.close();
            onLeave();
          },
        },
        {
          label: t("edits_save"),
          onClick: async () => {
            d.close();
            if (await store()) onLeave();
          },
        },
      ],
      onDismiss: () => d.close(),
    });
  }

  let disposed = false;
  return {
    element,
    hasEdits: edited,
    confirmLeave,
    dispose() {
      disposed = true;
      document.removeEventListener("fullscreenchange", showFullscreen);
      mismatch?.close();
      player?.dispose();
      engine.stop();
      letScreenSleep();
    },
  };
}

/**
 * The player of a song (port of SongPlayer in SongScreen.kt): the toolbar, the tab or Hero, the
 * loop, the note edits. [onEdit] takes an edited song and returns it loaded.
 */
function songPlayer({ app, engine, original, onEdit }) {
  const lang = currentLang();
  const middleOctave = app.catalog.labelMiddleOctave;
  const instrument = original.instrument;

  // The player's state, as the Compose screen's remembered values.
  const state = {
    original,
    pauseCut: null,
    loaded: null,
    /** The original song's tab, so the bar lines stay between the notes they were between. */
    measures: null,
    tempoPercent: 100,
    metronomeOn: false,
    metronomeBpm: clamp(Math.round(original.song.tempo[0].bpm), MIN_BPM, MAX_BPM),
    calibrating: false,
    calibration: settings.calibration(instrument.id),
    /** The loop's notes are indices into the song they were chosen in: { song, range: [first, last] }. */
    loop: null,
    loopSwitch: false,
    /** A loop just switched on starts from its beginning. */
    loopSeekPending: false,
    pick: Pick.NONE,
    pickedFirst: -1,
    appliedStart: 0,
    playing: false,
    seeks: engine.seekCount(),
    /** The microphone (REQUIREMENTS.md, section 12): plucked tines are matched to the song's notes. */
    micOn: false,
    micStarting: false,
    shownRevision: -1,
  };

  // An edit drops a loop chosen in another song: discarding the edits brings back another song.
  const loopRange = () => (state.loop && state.loop.song === state.original.song ? state.loop.range : null);
  const loopOn = () => state.loopSwitch && loopRange() !== null;
  const hero = () => settings.get("heroMode");
  const events = () => state.loaded.song.events;
  const tempoFactor = () => state.tempoPercent / 100;
  const waitMode = () => state.micOn && settings.get("practiceWaiting");

  // Hero starts this many beats before the song, and pauses as long before each loop repeat, so
  // the first notes have time to fall into view.
  function timing() {
    const evs = events();
    const songStart = settings.get("skipLeadingPause") ? (evs[0]?.beat ?? 0) : 0;
    const leadBeats = (settings.get("fallSeconds") * state.loaded.tempoMap.bpmAt(songStart) * tempoFactor()) / 60;
    return { startBeat: hero() ? songStart - leadBeats : songStart, loopGap: hero() ? leadBeats : 0 };
  }

  /** The song (or its edit) with the pauses cut, given to the engine at the place it was at. */
  function loadSong() {
    state.pauseCut = PauseCut.of(state.original.song, settings.get("maxPauseDashes"));
    state.loaded = songWithPausesCut(state.original, state.pauseCut);
    const at = state.measures ? engine.position() : 0;
    engine.load(state.loaded);
    engine.seek(at);
    engine.setClickGrid(clickGrid(state.original.song, state.pauseCut));
    newPerformance();
    buildMeasures();
  }

  /** A new run: for a new song, the microphone switched on or off, a new latency. */
  function newPerformance() {
    state.performance = new Performance(state.loaded, settings.get("micLatencyMs") / 1000);
  }

  function buildMeasures() {
    const mode = settings.get("labelMode");
    state.measures = tabWithPausesCut(
      buildTab(state.original.song, instrument, (tine) => tineLabel(tine, mode, lang, middleOctave)),
      state.pauseCut,
    );
  }

  // The engine serves every song: this one starts from a clean slate.
  engine.setTempoFactor(1);
  engine.setMetronome(false, state.metronomeBpm, settings.get("metronomeSync"));
  engine.setSongMuted(false);
  engine.setWaiting(false);
  loadSong();

  // --- What the engine is told when the state changes (the Compose screen's LaunchedEffects) ---

  let loopKey = null;
  let startKey = null;
  let micKey = null;
  function applyEffects() {
    const newMicKey = [state.micOn, settings.get("micSongSound"), waitMode()];
    if (!sameKey(newMicKey, micKey)) {
      micKey = newMicKey;
      engine.setSongMuted(state.micOn && !settings.get("micSongSound"));
      engine.setWaiting(waitMode());
    }
    const { startBeat, loopGap } = timing();
    const range = loopOn() ? loopRange() : null;
    const newLoopKey = [state.loaded, range?.join(), loopGap];
    if (!sameKey(newLoopKey, loopKey)) {
      loopKey = newLoopKey;
      if (range) {
        engine.setLoop(range[0], range[1], loopGap);
        if (state.loopSeekPending) engine.seek(events()[range[0]].beat - loopGap);
      } else {
        engine.clearLoop();
      }
      state.loopSeekPending = false;
    }
    const newStartKey = [state.loaded, startBeat];
    if (!sameKey(newStartKey, startKey)) {
      startKey = newStartKey;
      engine.setStartBeat(startBeat);
      // Still at the start (a mode switch, a new tempo, a song just loaded at beat 0): move to the new starting point.
      const at = engine.position();
      if (!engine.isPlaying() && !loopOn() && (Math.abs(at - state.appliedStart) < 1e-6 || Math.abs(at) < 1e-6)) engine.seek(startBeat);
      state.appliedStart = startBeat;
    }
  }

  // --- The toolbar ---

  const playButton = h("button", { class: "icon-button filled play-button", onclick: () => (engine.isPlaying() ? engine.pause() : engine.play()) });
  const tempoButton = h("button", { class: "toggle-button", onclick: editTempo });
  const metronomeButton = h("button", { class: "toggle-button", "aria-label": t("metronome"), title: t("metronome"), onclick: editMetronome }, svg(MetronomeIcon));
  const micButton = h("button", { class: "toggle-button", "aria-label": t("microphone"), title: t("microphone"), onclick: toggleMic }, svg(MicIcon));
  const scoreButton = h("button", { class: "text-button score-button", onclick: showScore });
  const loopChip = h(
    "button",
    {
      class: "toggle-button loop-chip",
      onclick: () => {
        if (loopRange() === null) {
          chooseLoop();
        } else {
          state.loopSwitch = !loopOn();
          state.loopSeekPending = state.loopSwitch;
          update();
        }
      },
    },
    svg(LoopIcon, 18),
    h("span", { text: t("loop") }),
  );
  const loopEdit = iconButton(EditIcon, t("loop_choose"), () => chooseLoop());
  const modeSwitch = h(
    "div",
    { class: "mode-switch", role: "radiogroup" },
    [
      [false, t("mode_tab")],
      [true, t("mode_hero")],
    ].map(([value, label]) => h("button", { role: "radio", text: label, onclick: () => switchMode(value) })),
  );
  // Wraps onto a second line on a narrow screen (a phone in portrait).
  const toolbar = h(
    "div",
    { class: "song-toolbar" },
    iconButton(ToStartIcon, t("to_start"), () => {
      const range = loopOn() ? loopRange() : null;
      engine.seek(range ? events()[range[0]].beat - timing().loopGap : timing().startBeat);
      state.performance.resetScore();
    }),
    playButton,
    tempoButton,
    metronomeButton,
    micButton,
    scoreButton,
    loopChip,
    loopEdit,
    modeSwitch,
  );

  const pickText = h("span", { class: "pick-text" });
  const pickBanner = h(
    "div",
    { class: "pick-banner" },
    pickText,
    iconButton(CloseIcon, t("cancel"), () => {
      state.pick = Pick.NONE;
      state.pickedFirst = -1;
      update();
    }),
  );

  const tab = tabView({
    onNoteTap(event) {
      if (state.pick === Pick.FIRST) {
        state.pickedFirst = event;
        state.pick = Pick.LAST;
      } else if (state.pick === Pick.LAST) {
        state.loop = { song: state.original.song, range: [Math.min(state.pickedFirst, event), Math.max(state.pickedFirst, event)] };
        state.loopSwitch = true;
        state.loopSeekPending = true;
        state.pick = Pick.NONE;
        state.pickedFirst = -1;
      } else {
        engine.seek(events()[event].beat);
        return;
      }
      update();
    },
    onLongPress(item) {
      if (state.pick !== Pick.NONE) return;
      if (isNote(item)) editNote(item.event);
      else addNote(item.originalBeat);
    },
  });

  const heroField = heroView({
    onCalibrationChange(calibration) {
      state.calibration = calibration;
      update();
    },
    onCalibrationDone() {
      settings.setCalibration(instrument.id, state.calibration);
      state.calibrating = false;
      update();
    },
  });

  const view = h("div", { class: "song-view" });
  const element = h("div", { class: "song-player" }, toolbar, pickBanner, view);

  /** Shows the state: the toolbar, the banner, the tab or Hero. */
  function update() {
    applyEffects();
    tempoButton.textContent = String(state.tempoPercent);
    tempoButton.classList.toggle("checked", state.tempoPercent !== 100);
    tempoButton.setAttribute("aria-label", t("tempo", state.tempoPercent));
    metronomeButton.classList.toggle("checked", state.metronomeOn);
    micButton.classList.toggle("checked", state.micOn);
    scoreButton.hidden = !state.micOn;
    showScoreButton();
    loopChip.classList.toggle("checked", loopOn());
    loopEdit.hidden = loopRange() === null;
    modeSwitch.querySelectorAll("button").forEach((b, i) => {
      const selected = (i === 1) === hero();
      b.classList.toggle("selected", selected);
      b.setAttribute("aria-checked", String(selected));
    });
    pickBanner.hidden = state.pick === Pick.NONE;
    pickText.textContent = t(state.pick === Pick.FIRST ? "loop_pick_first" : "loop_pick_last");
    showPlaying();

    const range = loopRange();
    if (hero()) {
      if (view.firstChild !== heroField.element) view.replaceChildren(heroField.element);
      heroField.render({
        loaded: state.loaded,
        tempoFactor: tempoFactor(),
        fallSeconds: settings.get("fallSeconds"),
        calibration: state.calibration,
        loopRange: loopOn() ? range : null,
        loopFrom: range ? events()[range[0]].beat - timing().loopGap : 0,
        labelMode: settings.get("labelMode"),
        fontSize: settings.get("heroFontSize"),
        lang,
        middleOctave,
        octaveColors: settings.get("octaveColors"),
        approachGlow: settings.get("approachGlow"),
        performance: state.micOn ? state.performance : null,
        calibrating: state.calibrating,
      });
    } else {
      if (view.firstChild !== tab.element) view.replaceChildren(tab.element);
      tab.render({
        measures: state.measures,
        loaded: state.loaded,
        loopRange: range,
        loopOn: loopOn(),
        pickedFirst: state.pickedFirst,
        labelMode: settings.get("labelMode"),
        lang,
        middleOctave,
        octaveColors: settings.get("octaveColors"),
        fontSize: settings.get("tabFontSize"),
        performance: state.micOn ? state.performance : null,
        autoScroll: state.pick === Pick.NONE,
      });
    }
  }

  function showPlaying() {
    playButton.replaceChildren(svg(state.playing ? PauseIcon : PlayIcon, 32));
    playButton.setAttribute("aria-label", t(state.playing ? "pause" : "play"));
    playButton.title = t(state.playing ? "pause" : "play");
  }

  /** The notes played out of those judged so far. */
  function showScoreButton() {
    const score = state.performance.score;
    state.shownRevision = state.performance.revision;
    scoreButton.textContent = waitMode() ? t("score_short_waiting", score.awaitedPlayed, score.wrongNotes) : t("score_short", score.played, score.judged);
  }

  function toggleMic() {
    if (state.micStarting) return;
    if (state.micOn) {
      setMic(false);
      return;
    }
    state.micStarting = true;
    engine.startListening(instrument, settings.get("micSensitivity")).then(
      () => {
        state.micStarting = false;
        if (!disposed) setMic(true);
      },
      (e) => {
        state.micStarting = false;
        showSnackbar(t(e?.name === "NotAllowedError" ? "mic_denied" : "mic_failed"));
      },
    );
  }

  function setMic(on) {
    if (!on) engine.stopListening();
    state.micOn = on;
    newPerformance();
    update();
  }

  function switchMode(toHero) {
    settings.set("heroMode", toHero);
    if (toHero) {
      state.pick = Pick.NONE;
      state.pickedFirst = -1;
    } else {
      state.calibrating = false;
    }
    update();
  }

  /** Fragments are chosen on the tab (REQUIREMENTS.md, section 9). */
  function chooseLoop() {
    switchMode(false);
    state.pick = Pick.FIRST;
    update();
  }

  function setOriginal(song) {
    state.original = song;
    loadSong();
    update();
  }

  // --- Edits ---

  function editNote(event) {
    const change = (note, tine) => {
      const range = loopRange();
      const edited = withNoteChanged(state.original.song, instrument, event, note, tine);
      if (range) {
        if (edited.events.length < state.original.song.events.length) {
          // The event is gone: the loop's notes after it move up by one.
          const first = event < range[0] ? range[0] - 1 : range[0];
          const last = event <= range[1] ? range[1] - 1 : range[1];
          state.loop = last >= first ? { song: edited, range: [first, last] } : null;
        } else {
          state.loop = { song: edited, range };
        }
      }
      setOriginal(onEdit(edited));
    };
    openNoteEditDialog({
      loaded: state.original,
      notes: state.original.song.events[event].notes,
      labelMode: settings.get("labelMode"),
      lang,
      middleOctave,
      onPick: change,
      onRemove: (note) => change(note, null),
    });
  }

  function addNote(beat) {
    openNoteEditDialog({
      loaded: state.original,
      notes: [],
      labelMode: settings.get("labelMode"),
      lang,
      middleOctave,
      onPick: (_, tine) => {
        const range = loopRange();
        const edited = withNoteAdded(state.original.song, instrument, beat, tine);
        // The loop's notes after the new one move on by one; a note put among them joins the loop.
        const at = state.original.song.events.filter((e) => e.beat < beat).length;
        if (range) {
          state.loop = { song: edited, range: [at <= range[0] ? range[0] + 1 : range[0], at <= range[1] ? range[1] + 1 : range[1]] };
        }
        setOriginal(onEdit(edited));
      },
    });
  }

  // --- Dialogs of the toolbar ---

  function editTempo() {
    valueDialog({
      title: t("tempo_title"),
      value: state.tempoPercent,
      format: (v) => `${v}%`,
      min: MIN_TEMPO,
      max: MAX_TEMPO,
      step: TEMPO_STEP,
      onChange: (v) => {
        state.tempoPercent = v;
        engine.setTempoFactor(tempoFactor());
        update();
      },
    });
  }

  function editMetronome() {
    const hint = h("p", { class: "row-hint metronome-hint" });
    const showHint = () => {
      hint.hidden = !settings.get("metronomeSync");
      const bpm = Math.round((state.loaded.tempoMap.bpmAt(engine.position()) * state.tempoPercent) / 100);
      hint.textContent = t("metronome_sync_hint", bpm);
    };
    const apply = () => engine.setMetronome(state.metronomeOn, state.metronomeBpm, settings.get("metronomeSync"));
    const dialog = valueDialog({
      title: t("metronome"),
      value: state.metronomeBpm,
      format: (v) => t("bpm", v),
      min: MIN_BPM,
      max: MAX_BPM,
      step: 1,
      onChange: (v) => {
        state.metronomeBpm = v;
        apply();
      },
      header: [
        switchRow(t("metronome_on"), state.metronomeOn, (on) => {
          state.metronomeOn = on;
          apply();
          update();
        }),
        switchRow(t("metronome_sync"), settings.get("metronomeSync"), (on) => {
          settings.set("metronomeSync", on);
          apply();
          // In the song's tempo there is no tempo of its own to set.
          dialog.showValue(!on);
          showHint();
        }),
        hint,
      ],
    });
    dialog.showValue(!settings.get("metronomeSync"));
    showHint();
  }

  /**
   * The score of a run (REQUIREMENTS.md, section 14). How early or late the notes were on average
   * can be taken off later plucks: the microphone's and the player's latency.
   */
  function showScore() {
    const score = state.performance.score;
    const waiting = waitMode();
    const offsetMs = Math.round(score.meanOffset * 1000);
    const showOffset = !waiting && score.played >= MIN_FOR_OFFSET && Math.abs(offsetMs) >= MIN_OFFSET_MS;
    // Waiting mode grades nothing: what was played, and the wrong notes.
    const rows = waiting ? [["score_played", score.awaitedPlayed]] : GRADES.map((g) => [`grade_${g}`, score.get(g)]);
    rows.push(["score_wrong", score.wrongNotes]);
    const d = openDialog({
      title: t("score_title"),
      body: [
        score.judged > 0 && !waiting ? h("p", { class: "score-accuracy", text: t("score_accuracy", Math.floor((score.played * 100) / score.judged)) }) : null,
        ...rows.map(([label, n]) => h("div", { class: "score-row" }, h("span", { text: t(label) }), h("span", { class: "score-count", text: String(n) }))),
        showOffset ? h("p", { class: "dialog-text score-offset", text: t(offsetMs > 0 ? "score_offset_late" : "score_offset_early", Math.abs(offsetMs)) }) : null,
        showOffset
          ? h("button", {
              class: "outlined-button",
              text: t("score_apply_offset"),
              onclick: () => {
                settings.set("micLatencyMs", clamp(settings.get("micLatencyMs") + offsetMs, MIN_LATENCY, MAX_LATENCY));
                d.close();
              },
            })
          : null,
      ],
      buttons: [
        {
          label: t("score_reset"),
          onClick: () => {
            state.performance.resetScore();
            d.close();
          },
        },
        { label: t("ok"), onClick: () => d.close() },
      ],
      onDismiss: () => d.close(),
    });
  }

  function showSettings() {
    openSettings({
      onCalibrate: () => {
        switchMode(true);
        state.calibrating = true;
        update();
      },
    });
  }

  // Settings changed over the song: the song or its view follow.
  const unsubscribe = settings.subscribe((key) => {
    if (key === "maxPauseDashes") {
      loadSong();
    } else if (key === "labelMode") {
      buildMeasures();
    } else if (key === "micLatencyMs") {
      newPerformance();
    } else if (key === "micSensitivity") {
      engine.setSensitivity(settings.get("micSensitivity"));
    }
    update();
  });

  // --- The clock: the engine's position, read once per screen frame ---

  let raf = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const position = engine.position();
    const performance = state.performance;
    // Another place (a loop's repeat, a jump): its notes are to be played again, those jumped over are not missed.
    const seeks = engine.seekCount();
    if (seeks !== state.seeks) {
      performance.jumpTo(position);
      state.seeks = seeks;
    }
    const wasPlaying = state.playing;
    const playing = engine.isPlaying();
    if (playing !== wasPlaying) {
      state.playing = playing;
      showPlaying();
    }
    const waiting = waitMode();
    engine.poll((heard) => {
      if (!playing) return;
      const p = pluck(heard.tine, heard.beat, heard.sure, heard.time);
      if (waiting) {
        const awaited = engine.awaitedEvent();
        if (performance.hearAwaited(p, awaited, tempoFactor())) engine.release(awaited);
      } else {
        performance.hear(p, tempoFactor());
      }
    });
    if (playing && !waiting) performance.advance(position, tempoFactor(), now);
    // Played to the end: the notes left are missed, and the score comes up.
    if (wasPlaying && !playing && state.micOn && engine.isAtEnd()) {
      performance.advance(Infinity, tempoFactor(), now);
      if (performance.score.judged > 0) showScore();
    }
    if (state.micOn && performance.revision !== state.shownRevision) showScoreButton();
    if (hero()) heroField.frame(position, now);
    else tab.frame(position, now);
  }
  raf = requestAnimationFrame(frame);

  // The music stops when the app goes to the background; no listening there either.
  const onVisibility = () => {
    if (!document.hidden) return;
    engine.pause();
    if (state.micOn) setMic(false);
  };
  document.addEventListener("visibilitychange", onVisibility);

  let disposed = false;
  update();

  return {
    element,
    setOriginal,
    showSettings,
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      engine.stopListening();
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
      heroField.dispose();
    },
  };
}

/**
 * A number set with − / + buttons and a slider, e.g. the playback tempo or the metronome's.
 * [header] goes above it. Returns { showValue(shown) }.
 */
function valueDialog({ title, value, format, min, max, step, onChange, header = [] }) {
  const text = h("span", { class: "value-text", text: format(value) });
  const range = slider(value, min, max, step, (v) => set(v));
  const set = (v) => {
    value = clamp(v, min, max);
    text.textContent = format(value);
    range.value = String(value);
    onChange(value);
  };
  const valueBlock = h(
    "div",
    { class: "value-block" },
    h(
      "div",
      { class: "value-row" },
      h("button", { class: "text-button value-step", text: "−", onclick: () => set(value - step) }),
      text,
      h("button", { class: "text-button value-step", text: "+", onclick: () => set(value + step) }),
    ),
    range,
  );
  const d = openDialog({
    title,
    body: [...header, valueBlock],
    buttons: [{ label: t("ok"), onClick: () => d.close() }],
    onDismiss: () => d.close(),
  });
  return { showValue: (shown) => (valueBlock.hidden = !shown) };
}

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

function sameKey(a, b) {
  return b !== null && a.length === b.length && a.every((x, i) => x === b[i]);
}
