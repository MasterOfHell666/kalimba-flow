import { localized } from "../core/catalog.js";
import { endBeat } from "../core/song.js";
import { settings } from "../data/settings.js";
import { openDialog } from "./dialogs.js";
import { h, iconButton, svg } from "./dom.js";
import { AddIcon, CloseIcon, DeleteIcon, PersonIcon, PersonOutlineIcon, SearchIcon, SettingsIcon, SortIcon, StarIcon, StarOutlineIcon } from "./icons.js";
import { currentLang, t } from "./i18n.js";

/**
 * The song list (port of LibraryScreen.kt): search by title or artist, sort, favorites, the user's
 * own songs without the site's, delete.
 * [state] keeps the search and the filters while a song is open: { query, favoritesOnly, ownOnly }.
 * Returns { element, refresh, showDownload }: refresh reads the library again, showDownload shows
 * how far the download of the site's songs (app.download) is.
 */
export function libraryScreen({ app, state, onOpen, onAdd, onSettings }) {
  const lang = currentLang();
  let entries = null;

  const search = h("input", {
    class: "search-field",
    type: "search",
    placeholder: t("search_hint"),
    value: state.query,
    enterkeyhint: "search",
    oninput: () => {
      state.query = search.value;
      clear.hidden = !state.query;
      renderList();
    },
  });
  const clear = iconButton(CloseIcon, t("search_clear"), () => {
    search.value = state.query = "";
    clear.hidden = true;
    renderList();
  });
  clear.hidden = !state.query;
  const searchBox = h("div", { class: "search" }, svg(SearchIcon), search, clear);

  /** A button that switches the filter [key] of [state]. */
  function filterButton(key, iconOn, iconOff, label) {
    const button = iconButton(state[key] ? iconOn : iconOff, label, () => {
      state[key] = !state[key];
      button.replaceChildren(svg(state[key] ? iconOn : iconOff));
      button.classList.toggle("checked", state[key]);
      renderList();
    });
    button.classList.toggle("checked", state[key]);
    return button;
  }

  const downloadText = h("div");
  const downloadBar = h("progress", { "aria-label": t("downloading") });
  const downloadBox = h("div", { class: "download" }, downloadText, downloadBar);
  const list = h("div", { class: "song-list" });
  // On a narrow screen (a phone in portrait) the search gets a row of its own: see app.css.
  const element = h(
    "div",
    { class: "screen library" },
    h(
      "header",
      { class: "library-header" },
      h("h1", { class: "library-title", text: t("songs") }),
      searchBox,
      iconButton(SortIcon, t("sort"), chooseSort),
      filterButton("favoritesOnly", StarIcon, StarOutlineIcon, t("favorites_only")),
      filterButton("ownOnly", PersonIcon, PersonOutlineIcon, t("own_only")),
      iconButton(AddIcon, t("add_song"), onAdd, { filled: true }),
      iconButton(SettingsIcon, t("settings"), onSettings),
    ),
    downloadBox,
    list,
  );

  function renderList() {
    if (!entries) return;
    const words = state.query.split(/\s+/).filter(Boolean);
    const sort = settings.get("songSort");
    const shown = entries
      .filter((e) => matches(e, words) && (!state.favoritesOnly || e.favorite) && (!state.ownOnly || e.own))
      .sort(comparator(sort));
    if (entries.length === 0 && app.download) {
      list.replaceChildren(); // not "no songs yet": they are on the way
      return;
    }
    if (shown.length === 0) {
      let message = "search_nothing";
      if (entries.length === 0) message = "library_empty";
      else if (state.favoritesOnly && !entries.some((e) => e.favorite)) message = "favorites_empty";
      else if (state.ownOnly && !entries.some((e) => e.own)) message = "own_empty";
      list.replaceChildren(h("p", { class: "empty", text: t(message) }));
      return;
    }
    list.replaceChildren(...shown.map((entry) => songRow(entry)));
  }

  function songRow(entry) {
    const loaded = entry.song;
    const date = new Date(entry.added).toLocaleDateString(lang, { day: "2-digit", month: "2-digit", year: "2-digit" });
    const star = iconButton(entry.favorite ? StarIcon : StarOutlineIcon, t(entry.favorite ? "favorite_remove" : "favorite_add"), async (e) => {
      e.stopPropagation();
      await app.songs.setFavorite(entry.id, !entry.favorite);
      entry.favorite = !entry.favorite;
      renderList();
    });
    const remove = iconButton(DeleteIcon, t("delete"), (e) => {
      e.stopPropagation();
      confirmDelete(entry);
    });
    const artist = loaded?.song.artist?.trim();
    return h(
      "div",
      {
        class: `song-row ${loaded ? "" : "broken"}`,
        role: "button",
        tabindex: loaded ? "0" : null,
        onclick: () => loaded && onOpen(entry.id),
      },
      h(
        "div",
        { class: "song-row-text" },
        artist ? h("div", { class: "song-artist", text: artist }) : null,
        h("div", { class: "song-title", text: loaded?.song.title ?? entry.id }),
        h("div", { class: "song-info", text: loaded ? `${songInfo(app.catalog, loaded, lang)} · ${date}` : t("song_broken", entry.error ?? "") }),
      ),
      star,
      remove,
    );
  }

  function chooseSort() {
    const current = settings.get("songSort");
    const options = [
      ["title", t("sort_title")],
      ["added", t("sort_added")],
      ["duration", t("sort_duration")],
      ["artist", t("sort_artist")],
    ];
    const d = openDialog({
      title: t("sort"),
      body: options.map(([value, label]) =>
        h(
          "label",
          { class: "radio-row" },
          h("input", {
            type: "radio",
            name: "sort",
            checked: value === current,
            onchange: () => {
              settings.set("songSort", value);
              d.close();
              renderList();
            },
          }),
          h("span", { text: label }),
        ),
      ),
      buttons: [{ label: t("cancel"), onClick: () => d.close() }],
      onDismiss: () => d.close(),
    });
  }

  function confirmDelete(entry) {
    const title = entry.song?.song.title ?? entry.id;
    const d = openDialog({
      title: t("delete_title"),
      body: [h("p", { class: "dialog-text", text: t("delete_message", title) })],
      buttons: [
        { label: t("cancel"), onClick: () => d.close() },
        {
          label: t("delete"),
          onClick: async () => {
            d.close();
            await app.songs.delete(entry.id);
            refresh();
          },
        },
      ],
      onDismiss: () => d.close(),
    });
  }

  async function refresh() {
    entries = await app.songs.list();
    renderList();
  }

  function showDownload() {
    const download = app.download;
    downloadBox.hidden = !download;
    if (download?.total) {
      downloadText.textContent = t("downloading_progress", download.done, download.total);
      downloadBar.max = download.total;
      downloadBar.value = download.done;
    } else {
      downloadText.textContent = t("downloading");
      downloadBar.removeAttribute("value"); // the bar runs without a measure
    }
    if (entries?.length === 0) renderList();
  }

  showDownload();
  refresh();
  return { element, refresh, showDownload };
}

/** Broken files, which have no title or length, go last in any order. */
function comparator(sort) {
  const title = (e) => e.song?.song.title.toLowerCase() ?? e.id;
  const byTitle = (a, b) => title(a).localeCompare(title(b));
  // Songs without an artist after those with one.
  const artist = (e) => e.song?.song.artist?.trim().toLowerCase() || "\uffff";
  const order = {
    title: byTitle,
    added: (a, b) => b.added - a.added || byTitle(a, b),
    duration: (a, b) => seconds(a.song) - seconds(b.song) || byTitle(a, b),
    artist: (a, b) => (artist(a) < artist(b) ? -1 : artist(a) > artist(b) ? 1 : byTitle(a, b)),
  }[sort];
  return (a, b) => (a.song === null) - (b.song === null) || order(a, b);
}

function seconds(loaded) {
  return loaded ? Math.floor(loaded.tempoMap.secondsAt(endBeat(loaded.song))) : 0;
}

/** Every word of the query is found in the title or the artist, ignoring case; a broken file is matched by its name. */
function matches(entry, words) {
  if (words.length === 0) return true;
  const song = entry.song?.song;
  const text = (song ? `${song.title} ${song.artist ?? ""}` : entry.id).toLowerCase();
  return words.every((w) => text.includes(w.toLowerCase()));
}

/** "Kalimba, 21 keys · C major · 2:15" */
function songInfo(catalog, loaded, lang) {
  const song = loaded.song;
  const instrument = catalog.instrumentDef(song.instrument);
  const tuning = catalog.tuningDef(song.tuning);
  const s = seconds(loaded);
  return `${instrument ? localized(instrument.name, lang) : song.instrument} · ${tuning ? localized(tuning.name, lang) : song.tuning} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
