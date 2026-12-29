import { localized } from "../core/catalog.js";
import { endBeat } from "../core/song.js";
import { settings } from "../data/settings.js";
import { openDialog } from "./dialogs.js";
import { h, iconButton, svg } from "./dom.js";
import { AddIcon, CloseIcon, ConverterIcon, DeleteIcon, SearchIcon, SettingsIcon, SortIcon, StarIcon, StarOutlineIcon } from "./icons.js";
import { currentLang, t } from "./i18n.js";

/**
 * The song list (port of LibraryScreen.kt): search by title or artist, sort, favorites, delete.
 * [state] keeps the search and the favorites filter while a song is open: { query, favoritesOnly }.
 * Returns { element, refresh }: refresh reads the library again.
 */
export function libraryScreen({ app, state, onOpen, onImport, onSettings }) {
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

  const favoritesButton = iconButton(state.favoritesOnly ? StarIcon : StarOutlineIcon, t("favorites_only"), () => {
    state.favoritesOnly = !state.favoritesOnly;
    favoritesButton.replaceChildren(svg(state.favoritesOnly ? StarIcon : StarOutlineIcon));
    favoritesButton.classList.toggle("checked", state.favoritesOnly);
    renderList();
  });
  favoritesButton.classList.toggle("checked", state.favoritesOnly);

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
      favoritesButton,
      iconButton(ConverterIcon, t("converter"), () => (location.href = "converter/")),
      iconButton(AddIcon, t("import_song"), onImport, { filled: true }),
      iconButton(SettingsIcon, t("settings"), onSettings),
    ),
    list,
  );

  function renderList() {
    if (!entries) return;
    const words = state.query.split(/\s+/).filter(Boolean);
    const sort = settings.get("songSort");
    const shown = entries.filter((e) => matches(e, words) && (!state.favoritesOnly || e.favorite)).sort(comparator(sort));
    if (shown.length === 0) {
      const message = entries.length === 0 ? "library_empty" : state.favoritesOnly && !entries.some((e) => e.favorite) ? "favorites_empty" : "search_nothing";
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

  refresh();
  return { element, refresh };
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
