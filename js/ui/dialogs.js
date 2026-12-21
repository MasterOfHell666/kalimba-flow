import { h } from "./dom.js";
import { t } from "./i18n.js";

/**
 * A modal dialog, as Material's AlertDialog: a title, a body, text buttons at the end ([buttons],
 * the main one last). A tap outside it or Escape calls [onDismiss]. Returns { element, close }.
 */
export function openDialog({ title, body = [], buttons = [], onDismiss, wide = false }) {
  const dialog = h(
    "dialog",
    { class: `dialog ${wide ? "wide" : ""}` },
    h(
      "div",
      { class: "dialog-content" },
      title ? h("h2", { class: "dialog-title", text: title }) : null,
      h("div", { class: "dialog-body" }, body),
      buttons.length
        ? h(
            "div",
            { class: "dialog-buttons" },
            buttons.map((b) => h("button", { class: "text-button", text: b.label, onclick: b.onClick })),
          )
        : null,
    ),
  );
  const close = () => {
    if (dialog.open) dialog.close();
    dialog.remove();
  };
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    onDismiss?.();
  });
  // The dialog element itself is hit only outside its content: on the backdrop.
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) onDismiss?.();
  });
  document.body.append(dialog);
  dialog.showModal();
  return { element: dialog, close };
}

/** A message with an OK button; a long one scrolls. */
export function alertDialog(title, text) {
  const d = openDialog({
    title,
    body: [h("p", { class: "dialog-text", text })],
    buttons: [{ label: t("ok"), onClick: () => d.close() }],
    onDismiss: () => d.close(),
  });
  return d;
}

let snackbarTimer = 0;

/** A short message at the bottom of the screen. */
export function showSnackbar(text) {
  let bar = document.getElementById("snackbar");
  if (!bar) {
    bar = h("div", { id: "snackbar", class: "snackbar", role: "status" });
    document.body.append(bar);
  }
  bar.textContent = text;
  bar.classList.add("shown");
  clearTimeout(snackbarTimer);
  snackbarTimer = setTimeout(() => bar.classList.remove("shown"), 4000);
}

/** A row with a label (and a hint under it) and a switch at the end. */
export function switchRow(label, checked, onChange, hint) {
  const input = h("input", { type: "checkbox", class: "switch", checked, onchange: () => onChange(input.checked) });
  return h(
    "label",
    { class: "switch-row" },
    h("span", { class: "row-text" }, h("span", { class: "row-label", text: label }), hint ? h("span", { class: "row-hint", text: hint }) : null),
    input,
  );
}

/** A range slider; [onInput] gets the number on every move. */
export function slider(value, min, max, step, onInput) {
  const input = h("input", { type: "range", class: "slider", min, max, step, value, oninput: () => onInput(Number(input.value)) });
  return input;
}

/** A row of chips of which one is chosen: [options] are [value, label]. */
export function chips(options, selected, onSelect) {
  const row = h("div", { class: "chips", role: "radiogroup" });
  const render = (current) => {
    row.replaceChildren(
      ...options.map(([value, label]) =>
        h("button", {
          class: `chip ${value === current ? "selected" : ""}`,
          role: "radio",
          "aria-checked": String(value === current),
          text: label,
          onclick: () => {
            onSelect(value);
            render(value);
          },
        }),
      ),
    );
  };
  render(selected);
  return row;
}
