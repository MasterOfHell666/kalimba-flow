import { h, iconButton } from "./dom.js";
import { BackIcon } from "./icons.js";
import { t } from "./i18n.js";

/** The song screen: tab, Hero and playback come with the next step. */
export function songScreen({ app, id, onBack }) {
  const title = h("h1", { class: "song-screen-title" });
  app.songs.load(id).then((loaded) => {
    title.textContent = loaded ? loaded.song.title : t("song_missing");
  });
  return { element: h("div", { class: "screen" }, h("header", {}, iconButton(BackIcon, t("back"), onBack), title)) };
}
