import { Catalog } from "./core/catalog.js";
import { SongFormatError } from "./core/song.js";
import { songFromAnswer } from "./core/song-search.js";
import { settings } from "./data/settings.js";
import { FileTooLargeError, MAX_MB, SongRepository } from "./data/songs.js";
import { openAddSongDialog } from "./ui/add-song-dialog.js";
import { alertDialog, showSnackbar } from "./ui/dialogs.js";
import { h } from "./ui/dom.js";
import { currentLang, t } from "./ui/i18n.js";
import { libraryScreen } from "./ui/library.js";
import { openSettings } from "./ui/settings-dialog.js";
import { songScreen } from "./ui/song-screen.js";

// The app's frame (port of AppRoot.kt and MainActivity.kt): the library and the song screens on
// the address's hash (#/ and #/song/<id>), so the browser's back gesture goes back too; importing
// songs from files the user picks.

const LIBRARY = "#/";
const SONG = "#/song/";

async function main() {
  // Offline as the installed Android app; a page that isn't secure (a LAN address) has no service worker.
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
  // The library is the user's: storage granted persistence isn't evicted when the device runs short of space.
  navigator.storage?.persist();
  const catalog = Catalog.parse(await (await fetch("shared/instruments.json")).text());
  // [download]: the site's songs being downloaded, { done, total } of installPublished, or null.
  const app = { catalog, songs: new SongRepository(catalog), download: null };

  const root = document.getElementById("app");
  // Kept here rather than in the library screen, so it survives opening a song and coming back.
  const libraryState = { query: "", favoritesOnly: false, ownOnly: false };
  /** The screen shown: { element, dispose, hasEdits, confirmLeave } (all but element optional). */
  let screen = null;
  let shownHash = null;
  /** Leaving the song screen was confirmed already: the next change of address goes through. */
  let leaving = false;
  /** The song was opened from the library, which is the page before it. */
  let openedFromLibrary = false;

  // Any type: the content is validated anyway, and a filter could grey out a song saved oddly.
  const fileInput = h("input", {
    type: "file",
    multiple: true,
    hidden: true,
    onchange: () => {
      const files = [...fileInput.files];
      fileInput.value = "";
      if (files.length) importFiles(files);
    },
  });
  document.body.append(fileInput);

  function openSong(id) {
    openedFromLibrary = true;
    location.hash = SONG + encodeURIComponent(id);
  }

  function backToLibrary() {
    leaving = true;
    if (openedFromLibrary) history.back();
    else location.hash = LIBRARY;
  }

  function render() {
    screen?.dispose?.();
    shownHash = location.hash;
    document.documentElement.lang = currentLang();
    document.title = t("app_name");
    if (shownHash.startsWith(SONG)) {
      screen = songScreen({ app, id: decodeURIComponent(shownHash.slice(SONG.length)), onBack: backToLibrary });
    } else {
      openedFromLibrary = false;
      screen = libraryScreen({
        app,
        state: libraryState,
        onOpen: openSong,
        onAdd: () =>
          openAddSongDialog({
            catalog,
            onFile: () => fileInput.click(),
            onPaste: pasteSong,
            onConvert: () => (location.href = "converter/"),
          }),
        onSettings: () => openSettings({ instruments: catalog.instruments }),
      });
    }
    root.replaceChildren(screen.element);
  }

  window.addEventListener("hashchange", () => {
    if (location.hash === shownHash) return;
    // Edits are not lost by leaving: the browser's back gesture asks too.
    if (!leaving && screen?.hasEdits?.()) {
      const target = location.hash;
      history.pushState(null, "", shownHash);
      screen.confirmLeave(() => {
        leaving = true;
        location.hash = target;
      });
      return;
    }
    leaving = false;
    render();
  });

  // The whole app speaks the new language at once, as Android recreates its activity.
  settings.subscribe((key) => {
    if (key === "language") render();
  });

  /** Why a file wasn't imported: the message and the detail for it, or null for an unexpected error. */
  function failure(e) {
    if (e instanceof SongFormatError) return ["import_failed_message", e.message];
    if (e instanceof FileTooLargeError) return ["import_read_failed", t("file_too_large", MAX_MB)];
    if (e instanceof DOMException) return ["import_read_failed", e.message];
    return null;
  }

  function openAdded({ id, title, replaced }) {
    openSong(id);
    showSnackbar(t(replaced ? "song_updated" : "song_added", title));
  }

  /** Adds the song copied from the AI's answer and opens it; returns whether there was one. */
  async function pasteSong() {
    try {
      openAdded(await app.songs.importText(songFromAnswer(await navigator.clipboard.readText())));
      return true;
    } catch (e) {
      const message = e instanceof SongFormatError ? "paste_failed_message" : e instanceof DOMException ? "paste_read_failed" : null;
      if (!message) throw e;
      alertDialog(t("paste_failed"), t(message, e.message));
      return false;
    }
  }

  /** One file opens right away; several stay in the library with a summary. */
  async function importFiles(files) {
    let added = 0;
    let updated = 0;
    let last = null;
    const failed = [];
    for (const file of files) {
      try {
        const result = await app.songs.importFile(file);
        if (result.replaced) updated++;
        else added++;
        last = result;
      } catch (e) {
        const reason = failure(e);
        if (!reason) throw e;
        const [message, detail] = reason;
        if (files.length === 1) {
          alertDialog(t("import_failed"), t(message, detail));
          return;
        }
        failed.push(`${file.name}: ${t(message, detail).replaceAll("\n\n", " ")}`);
      }
    }
    if (files.length === 1 && last) {
      openAdded(last);
      return;
    }
    screen?.refresh?.();
    if (failed.length) {
      alertDialog(t("import_some_failed"), t("import_some_failed_message", added, updated, failed.join("\n\n")));
    } else {
      showSnackbar(t("songs_imported", added, updated));
    }
  }

  if (!location.hash.startsWith(SONG)) history.replaceState(null, "", LIBRARY);
  render();

  // After the first screen, which must not wait for the network; offline, the next start tries again.
  function showDownload(download) {
    app.download = download;
    screen.showDownload?.();
  }
  try {
    await app.songs.installPublished(showDownload);
  } catch (e) {
    console.warn("published songs:", e);
  }
  // Also after a failure: the songs downloaded before it are in the library.
  if (app.download?.done) await screen.refresh?.();
  showDownload(null);
}

main();
