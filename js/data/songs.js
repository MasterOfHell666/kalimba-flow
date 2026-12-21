import { parseSong, songToJson, SongFormatError } from "../core/song.js";

// Songs imported into the app: one validated .kalimba.json text each, kept in the browser's
// IndexedDB with what the library knows of it besides: { id, text, added, favorite }. A port of
// the Android app's data/SongRepository.kt, whose files and preferences become one record.

export const EXTENSION = ".kalimba.json";
export const MAX_MB = 5;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const DB_NAME = "kalimba-flow";
const STORE = "songs";
const EXAMPLES_KEY = "kalimba-flow.examplesInstalled";

export class FileTooLargeError extends Error {}

/** IndexedDB's callbacks as a promise. */
function done(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export class SongRepository {
  constructor(catalog) {
    this.catalog = catalog;
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "id" });
    this.db = done(open);
  }

  async store(mode) {
    return (await this.db).transaction(STORE, mode).objectStore(STORE);
  }

  /**
   * Every song: { id, song, error, added, favorite }. [song] is a LoadedSong, or null when the
   * stored text no longer parses (e.g. after a catalog change); [error] says why. [added] is when
   * the song was first imported, in epoch milliseconds: an updated song keeps its date.
   */
  async list() {
    const records = await done((await this.store("readonly")).getAll());
    return records.map((record) => {
      const entry = { id: record.id, song: null, error: null, added: record.added, favorite: record.favorite };
      try {
        entry.song = parseSong(record.text, this.catalog);
      } catch (e) {
        if (!(e instanceof SongFormatError)) throw e;
        entry.error = e.message;
      }
      return entry;
    });
  }

  /** The song, or null when the library has no such song. */
  async load(id) {
    const record = await done((await this.store("readonly")).get(id));
    return record ? parseSong(record.text, this.catalog) : null;
  }

  /** A file chosen by the user: validated and stored, as [importText]. */
  async importFile(file) {
    if (file.size > MAX_BYTES) throw new FileTooLargeError();
    return this.importText(await file.text());
  }

  /**
   * Validates and stores a song: { id, title, replaced }. A song with the same title replaces the
   * stored one: a corrected tab sent again updates the song instead of adding a copy.
   */
  async importText(text) {
    const song = parseSong(text, this.catalog).song;
    const id = fileName(song.title);
    const store = await this.store("readwrite");
    const old = await done(store.get(id));
    await done(store.put({ id, text, added: old?.added ?? Date.now(), favorite: old?.favorite ?? false }));
    return { id, title: song.title, replaced: Boolean(old) };
  }

  /** Stores a song edited in the app over its text. */
  async save(id, song) {
    const store = await this.store("readwrite");
    const old = await done(store.get(id));
    await done(store.put({ ...old, text: songToJson(song) }));
  }

  async delete(id) {
    await done((await this.store("readwrite")).delete(id));
  }

  async setFavorite(id, on) {
    const store = await this.store("readwrite");
    const old = await done(store.get(id));
    await done(store.put({ ...old, favorite: on }));
  }

  /** The examples from shared/examples, once, so a fresh start has something to open. */
  async installExamplesOnce() {
    if (localStorage.getItem(EXAMPLES_KEY)) return;
    const names = await (await fetch("shared/examples/index.json")).json();
    for (const name of names) await this.importText(await (await fetch(`shared/examples/${name}`)).text());
    localStorage.setItem(EXAMPLES_KEY, "1");
  }
}

function fileName(title) {
  const safe = title.replace(/[\\/:*?"<>|\p{Cc}]/gu, "_").trim().slice(0, 80) || "song";
  return safe + EXTENSION;
}
