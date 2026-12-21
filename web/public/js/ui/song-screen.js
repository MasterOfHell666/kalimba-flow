import { getEngine } from "../audio/engine.js";
import { clickGrid } from "../core/click-grid.js";
import { PauseCut, songWithPausesCut, tabWithPausesCut } from "../core/pauses.js";
import { Performance } from "../core/performance.js";
import { LoadedSong, SongFormatError, withNoteAdded, withNoteChanged } from "../core/song.js";
import { buildTab, isNote, tineLabel } from "../core/tab.js";
import { settings } from "../data/settings.js";
import { openDialog, showSnackbar, slider, switchRow } from "./dialogs.js";
import { h, iconButton, svg } from "./dom.js";
import { heroView } from "./hero-view.js";
import { BackIcon, EditIcon, LoopIcon, MetronomeIcon, PauseIcon, PlayIcon, SaveIcon, SettingsIcon, ToStartIcon, UndoIcon, CloseIcon } from "./icons.js";
import { currentLang, t } from "./i18n.js";
import { openNoteEditDialog } from "./note-edit-dialog.js";
import { openSettings } from "./settings-dialog.js";
import { tabView } from "./tab-view.js";

const MIN_TEMPO = 25;
const MAX_TEMPO = 150;
const TEMPO_STEP = 5;
const MIN_BPM = 30;
const MAX_BPM = 240;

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
  const edited = () => loaded !== saved;

  const title = h("h1", { class: "song-screen-title" });
  const undo = iconButton(UndoIcon, t("edits_discard"), () => {
    loaded = saved;
    showEdits();
    player.setOriginal(loaded);
  });
  const save = iconButton(SaveIcon, t("edits_save"), () => store());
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

  app.songs.load(id).then(
    (song) => {
      if (disposed) return;
      if (!song) {
        body.replaceChildren(h("p", { class: "song-error", text: t("song_missing") }));
        return;
      }
      loaded = saved = song;
      const artist = song.song.artist?.trim();
      title.textContent = artist ? `${song.song.title} — ${artist}` : song.song.title;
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
    },
    (e) => {
      if (!(e instanceof SongFormatError)) throw e;
      body.replaceChildren(h("p", { class: "song-error", text: t("song_broken", e.message) }));
    },
  );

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
      player?.dispose();
      engine.stop();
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
  };

  // An edit drops a loop chosen in another song: discarding the edits brings back another song.
  const loopRange = () => (state.loop && state.loop.song === state.original.song ? state.loop.range : null);
  const loopOn = () => state.loopSwitch && loopRange() !== null;
  const hero = () => settings.get("heroMode");
  const events = () => state.loaded.song.events;
  const tempoFactor = () => state.tempoPercent / 100;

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
    state.performance = new Performance(state.loaded, settings.get("micLatencyMs") / 1000);
    buildMeasures();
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
  function applyEffects() {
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
        performance: null,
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
        performance: null,
        autoScroll: state.pick === Pick.NONE,
      });
    }
  }

  function showPlaying() {
    playButton.replaceChildren(svg(state.playing ? PauseIcon : PlayIcon, 32));
    playButton.setAttribute("aria-label", t(state.playing ? "pause" : "play"));
    playButton.title = t(state.playing ? "pause" : "play");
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
      state.performance = new Performance(state.loaded, settings.get("micLatencyMs") / 1000);
    }
    update();
  });

  // --- The clock: the engine's position, read once per screen frame ---

  let raf = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const position = engine.position();
    // Another place (a loop's repeat, a jump): its notes are to be played again, those jumped over are not missed.
    const seeks = engine.seekCount();
    if (seeks !== state.seeks) {
      state.performance.jumpTo(position);
      state.seeks = seeks;
    }
    const playing = engine.isPlaying();
    if (playing !== state.playing) {
      state.playing = playing;
      showPlaying();
    }
    if (hero()) heroField.frame(position, now);
    else tab.frame(position, now);
  }
  raf = requestAnimationFrame(frame);

  // The music stops when the app goes to the background.
  const onVisibility = () => {
    if (document.hidden) engine.pause();
  };
  document.addEventListener("visibilitychange", onVisibility);

  update();

  return {
    element,
    setOriginal,
    showSettings,
    dispose() {
      cancelAnimationFrame(raf);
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
