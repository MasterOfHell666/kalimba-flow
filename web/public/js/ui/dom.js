// A few helpers for building the screens out of plain DOM.

/**
 * An element: [props] sets classes (class), text, event handlers (onclick...), attributes (any
 * other key; false or null leaves it out); [children] are nodes, strings, arrays or null.
 */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === "class") element.className = value;
    else if (key === "text") element.textContent = value;
    else if (key === "style") Object.assign(element.style, value);
    else if (key.startsWith("on")) element.addEventListener(key.slice(2), value);
    else if (key in element && typeof value !== "string") element[key] = value;
    else element.setAttribute(key, value === true ? "" : value);
  }
  append(element, children);
  return element;
}

function append(element, children) {
  for (const child of children) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) append(element, child);
    else element.append(child instanceof Node ? child : String(child));
  }
}

/** Replaces the children of [element]. */
export function setChildren(element, ...children) {
  element.replaceChildren();
  append(element, children);
}

/** An icon of icons.js as an inline SVG. */
export function svg(icon, size = 24) {
  const ns = "http://www.w3.org/2000/svg";
  const root = document.createElementNS(ns, "svg");
  root.setAttribute("viewBox", "0 0 24 24");
  root.setAttribute("width", size);
  root.setAttribute("height", size);
  root.setAttribute("aria-hidden", "true");
  root.classList.add("icon");
  for (const part of icon) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", part.d);
    if (part.stroke) {
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", part.stroke);
      path.setAttribute("stroke-linejoin", "round");
    } else {
      path.setAttribute("fill", "currentColor");
      if (part.evenOdd) path.setAttribute("fill-rule", "evenodd");
    }
    root.append(path);
  }
  return root;
}

/** A round button with an icon; [label] is read out and shown as a tooltip. */
export function iconButton(icon, label, onclick, { filled = false, class: extra = "" } = {}) {
  return h("button", { class: `icon-button ${filled ? "filled" : ""} ${extra}`, "aria-label": label, title: label, onclick }, svg(icon));
}
