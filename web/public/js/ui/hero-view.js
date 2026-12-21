import { h } from "./dom.js";

/** Hero comes with the next step: an empty field for now. */
export function heroView() {
  const element = h("div", { class: "hero" });
  return { element, render() {}, frame() {}, dispose() {} };
}
