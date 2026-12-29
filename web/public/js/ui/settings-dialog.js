import { localized } from "../core/catalog.js";
import { LabelMode } from "../core/tab.js";
import { settings } from "../data/settings.js";
import { chips, openDialog, slider, switchRow } from "./dialogs.js";
import { h, setChildren, svg } from "./dom.js";
import { CalibrationIcon } from "./icons.js";
import { currentLang, t } from "./i18n.js";

export const MIN_LATENCY = -200;
export const MAX_LATENCY = 400;
const LATENCY_STEP = 10;
const MIN_PAUSE = 1;
const MAX_PAUSE = 64;

/**
 * Settings as a dialog, so they can be changed over a playing song without leaving it.
 * [onCalibrate] fits the Hero lanes to the open song's kalimba; without a song there is none.
 * [instruments] are the kalimbas to choose from; none over an open song, which is already laid out
 * on one of them.
 */
export function openSettings({ instruments = null, onCalibrate = null, onClose = () => {} } = {}) {
  const body = h("div", { class: "settings" });
  const render = () => setChildren(body, content(instruments, onCalibrate, close));
  // A new language: the dialog is written again in it.
  const unsubscribe = settings.subscribe((key) => {
    if (key === "language") {
      render();
      dialog.element.querySelector(".dialog-title").textContent = t("settings");
    }
  });
  const close = () => {
    unsubscribe();
    dialog.close();
    onClose();
  };
  const dialog = openDialog({ title: t("settings"), body: [body], wide: true, onDismiss: close });
  render();
  return close;
}

function content(instruments, onCalibrate, close) {
  const heading = (text) => h("h3", { class: "settings-heading", text });
  const value = (text) => h("span", { class: "settings-value", text });

  // The octave marks tightened as in the tab.
  const tabSample = h("span", { class: "settings-tab-sample tab-text" }, "1 2", h("span", { class: "mark", text: "’" }), " 6", h("span", { class: "mark", text: "," }));
  tabSample.style.fontSize = `${settings.get("tabFontSize")}px`;
  const heroSize = value(`${settings.get("heroFontSize")} px`);
  const fallTitle = heading(t("fall_time", settings.get("fallSeconds").toFixed(1)));
  const sensitivity = value(String(Math.round(settings.get("micSensitivity") * 10)));
  const latencyTitle = heading(t("mic_latency", settings.get("micLatencyMs")));

  return [
    instruments ? heading(t("my_kalimba")) : null,
    instruments
      ? chips(
          instruments.map((it) => [it.id, localized(it.name, currentLang())]),
          settings.get("instrument"),
          (id) => settings.set("instrument", id),
        )
      : null,

    heading(t("note_labels")),
    chips(
      [
        [LabelMode.DIGITS, t("labels_digits")],
        [LabelMode.LETTERS, t("labels_letters")],
        [LabelMode.SOLFEGE, t("labels_solfege")],
        [LabelMode.NONE, t("labels_none")],
      ],
      settings.get("labelMode"),
      (mode) => settings.set("labelMode", mode),
    ),
    switchRow(t("octave_colors"), settings.get("octaveColors"), (on) => settings.set("octaveColors", on)),

    heading(t("tab_font_size")),
    h(
      "div",
      { class: "slider-row" },
      slider(settings.get("tabFontSize"), 18, 56, 1, (size) => {
        settings.set("tabFontSize", size);
        tabSample.style.fontSize = `${size}px`;
      }),
      tabSample,
    ),

    heading(t("hero_font_size")),
    h(
      "div",
      { class: "slider-row" },
      slider(settings.get("heroFontSize"), 8, 32, 1, (size) => {
        settings.set("heroFontSize", size);
        heroSize.textContent = `${size} px`;
      }),
      heroSize,
    ),

    fallTitle,
    slider(settings.get("fallSeconds"), 1, 6, 0.5, (seconds) => {
      settings.set("fallSeconds", seconds);
      fallTitle.textContent = t("fall_time", seconds.toFixed(1));
    }),

    switchRow(t("approach_glow"), settings.get("approachGlow"), (on) => settings.set("approachGlow", on)),

    onCalibrate
      ? h(
          "div",
          { class: "switch-row" },
          h("span", { class: "row-label", text: t("calibration_lanes") }),
          h(
            "button",
            {
              class: "outlined-button",
              onclick: () => {
                close();
                onCalibrate();
              },
            },
            svg(CalibrationIcon, 18),
            h("span", { text: t("calibration") }),
          ),
        )
      : null,

    switchRow(t("skip_leading_pause"), settings.get("skipLeadingPause"), (on) => settings.set("skipLeadingPause", on)),
    maxPauseField(),

    h("h2", { class: "settings-section", text: t("microphone") }),
    switchRow(t("mic_song_sound"), settings.get("micSongSound"), (on) => settings.set("micSongSound", on)),
    switchRow(t("mode_waiting"), settings.get("practiceWaiting"), (on) => settings.set("practiceWaiting", on), t("mode_waiting_hint")),
    heading(t("mic_sensitivity")),
    h(
      "div",
      { class: "slider-row" },
      slider(settings.get("micSensitivity"), 0, 1, 0.1, (s) => {
        const rounded = Math.round(s * 10) / 10;
        settings.set("micSensitivity", rounded);
        sensitivity.textContent = String(Math.round(rounded * 10));
      }),
      sensitivity,
    ),
    latencyTitle,
    h("p", { class: "row-hint", text: t("mic_latency_hint") }),
    slider(settings.get("micLatencyMs"), MIN_LATENCY, MAX_LATENCY, LATENCY_STEP, (ms) => {
      settings.set("micLatencyMs", ms);
      latencyTitle.textContent = t("mic_latency", ms);
    }),

    heading(t("language")),
    chips(
      [
        ["", t("language_system")],
        ["ru", "Русский"],
        ["en", "English"],
      ],
      settings.get("language"),
      (lang) => settings.set("language", lang),
    ),

    h("div", { class: "dialog-buttons" }, h("button", { class: "text-button", text: t("ok"), onclick: close })),
  ];
}

/** The longest pause in dashes, typed as a number; a value that is not a whole number in range is not saved. */
function maxPauseField() {
  const parse = (text) => {
    const n = Number(text.trim());
    return Number.isInteger(n) && text.trim() !== "" && n >= MIN_PAUSE && n <= MAX_PAUSE ? n : null;
  };
  const input = h("input", {
    class: "number-field",
    type: "text",
    inputmode: "numeric",
    value: String(settings.get("maxPauseDashes")),
    oninput: () => {
      const n = parse(input.value);
      input.classList.toggle("error", n === null);
      if (n !== null) settings.set("maxPauseDashes", n);
    },
  });
  return h(
    "label",
    { class: "switch-row" },
    h("span", { class: "row-text" }, h("span", { class: "row-label", text: t("max_pause") }), h("span", { class: "row-hint", text: t("max_pause_hint") })),
    input,
  );
}
