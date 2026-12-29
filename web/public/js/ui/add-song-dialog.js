import { songSearchUrl } from "../core/song-search.js";
import { settings } from "../data/settings.js";
import { openDialog } from "./dialogs.js";
import { h, svg } from "./dom.js";
import { ConverterIcon, FileIcon, SearchIcon } from "./icons.js";
import { currentLang, t } from "./i18n.js";

/**
 * Where a new song comes from: [onFile] opens the file picker, [onPaste] takes a song copied from
 * the internet, [onConvert] opens the MIDI converter.
 */
export function openAddSongDialog({ catalog, onFile, onPaste, onConvert }) {
  const option = (icon, label, onClick) =>
    h(
      "button",
      {
        class: "option-row",
        onclick: () => {
          d.close();
          onClick();
        },
      },
      svg(icon),
      h("span", { text: label }),
    );
  const d = openDialog({
    title: t("add_song"),
    body: [
      option(FileIcon, t("add_from_file"), onFile),
      option(SearchIcon, t("add_from_internet"), () => openSearchDialog(catalog, onPaste)),
      option(ConverterIcon, t("add_from_midi"), onConvert),
    ],
    buttons: [{ label: t("cancel"), onClick: () => d.close() }],
    onDismiss: () => d.close(),
  });
}

/**
 * Asks for a song's name and opens Google's AI with the request for its tab. The site can't read the
 * answer there, so the dialog stays open for the user to come back with it copied.
 */
function openSearchDialog(catalog, onPaste) {
  const input = h("input", { class: "text-field", type: "text", "aria-label": t("search_song_title"), placeholder: t("search_song_hint"), enterkeyhint: "search" });
  const form = h(
    "form",
    {
      class: "text-field-form",
      onsubmit: (e) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) {
          input.focus();
          return;
        }
        const instrument = catalog.build(settings.get("instrument"), catalog.defaultTuning);
        window.open(songSearchUrl(name, instrument, currentLang()), "_blank", "noopener");
      },
    },
    input,
  );
  const d = openDialog({
    title: t("search_song_title"),
    body: [form, h("p", { class: "dialog-text", text: t("search_song_steps") })],
    buttons: [
      { label: t("cancel"), onClick: () => d.close() },
      {
        label: t("paste"),
        onClick: async () => {
          if (await onPaste()) d.close();
        },
      },
      { label: t("search_song"), onClick: () => form.requestSubmit() },
    ],
    onDismiss: () => d.close(),
  });
  input.focus();
}
