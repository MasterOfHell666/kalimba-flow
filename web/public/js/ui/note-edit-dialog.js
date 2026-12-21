import { LabelMode, tineLabel } from "../core/tab.js";
import { openDialog } from "./dialogs.js";
import { h } from "./dom.js";
import { t } from "./i18n.js";

/**
 * Changes a note of the tab: to another tine, or to nothing ([onRemove]). In a chord, the note to
 * change is chosen first; the tines already in the chord can't be chosen. Without [notes], picks
 * the tine of a new note. [onPick] gets (note, tine).
 */
export function openNoteEditDialog({ loaded, notes, labelMode, lang, middleOctave, onPick, onRemove = null }) {
  const adding = notes.length === 0;
  const tines = loaded.instrument.tines;
  // A tab can't do without labels: without them, digits.
  const mode = labelMode === LabelMode.NONE ? LabelMode.DIGITS : labelMode;
  const label = (tine) => tineLabel(tines[tine], mode, lang, middleOctave);
  let note = 0;

  const chordRow = h("div", { class: "chips" });
  const tineRow = h("div", { class: "tine-buttons tab-text" });

  function render() {
    chordRow.replaceChildren(
      ...notes.map((n, j) =>
        h("button", {
          class: `chip ${note === j ? "selected" : ""}`,
          text: label(n.tine),
          onclick: () => {
            note = j;
            render();
          },
        }),
      ),
    );
    // Low to high, as notes are read.
    const sorted = [...tines].sort((a, b) => a.pitch - b.pitch);
    tineRow.replaceChildren(
      ...sorted.map((tine) => {
        const current = tine.index === notes[note]?.tine;
        const inChord = !current && notes.some((n) => n.tine === tine.index);
        return h("button", {
          class: current ? "filled-button tine-button" : "outlined-button tine-button",
          disabled: inChord,
          text: label(tine.index),
          onclick: () => {
            dialog.close();
            if (!current) onPick(note, tine.index);
          },
        });
      }),
    );
  }

  const buttons = [{ label: t("cancel"), onClick: () => dialog.close() }];
  if (onRemove) {
    buttons.push({
      label: t("note_remove"),
      onClick: () => {
        dialog.close();
        onRemove(note);
      },
    });
  }
  const dialog = openDialog({
    title: t(adding ? "note_add_title" : "note_edit_title"),
    body: [
      notes.length > 1 ? h("p", { class: "dialog-text", text: t("note_edit_chord") }) : null,
      notes.length > 1 ? chordRow : null,
      h("p", { class: "dialog-text", text: t(adding ? "note_add_hint" : "note_edit_hint") }),
      tineRow,
    ],
    buttons,
    onDismiss: () => dialog.close(),
  });
  render();
}
