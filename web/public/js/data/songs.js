import { parseSong, songToJson, SongFormatError } from "../core/song.js";

// Songs imported into the app: one validated .kalimba.json text each, kept in the browser's
// IndexedDB with what the library knows of it besides: { id, text, added, favorite, published }.
// [published] is the hash of the site's own song (public/songs) while the user hasn't changed it.
// A port of the Android app's data/SongRepository.kt, whose files and preferences become one record.

export const EXTENSION = ".kalimba.json";
export const MAX_MB = 5;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const DB_NAME = "kalimba-flow";
const STORE = "songs";
/** Ids of the published songs this library has had: one the user deleted doesn't come back. */
const PUBLISHED_KEY = "kalimba-flow.publishedSongs";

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
   * Every song: { id, song, error, added, favorite, own }. [song] is a LoadedSong, or null when the
   * stored text no longer parses (e.g. after a catalog change); [error] says why. [added] is when
   * the song was first imported, in epoch milliseconds: an updated song keeps its date. [own] is
   * false for the site's songs the user hasn't changed.
   */
  async list() {
    const records = await done((await this.store("readonly")).getAll());
    return records.map((record) => {
      const entry = { id: record.id, song: null, error: null, added: record.added, favorite: record.favorite, own: !record.published };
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
    const id = songId(song.title);
    const store = await this.store("readwrite");
    const old = await done(store.get(id));
    await done(store.put({ id, text, added: old?.added ?? Date.now(), favorite: old?.favorite ?? false }));
    return { id, title: song.title, replaced: Boolean(old) };
  }

  /** Stores a song edited in the app over its text; from now on it is the user's, not the published one. */
  async save(id, song) {
    const store = await this.store("readwrite");
    const { published, ...old } = await done(store.get(id));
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

  /**
   * Brings the songs published with the site (public/songs) into the library: the new ones, and new
   * versions of those the user hasn't changed. The user's own song with the same title stays.
   * [onProgress] gets { done, total } while songs are downloaded: before the first and after each one.
   * The very first time also before the list of songs is there, with [total] null.
   */
  async installPublished(onProgress) {
    const had = new Set(JSON.parse(localStorage.getItem(PUBLISHED_KEY) ?? "[]"));
    if (had.size === 0) onProgress({ done: 0, total: null });
    const songs = JSON.parse(await fetchText("songs/index.json"));
    const find = async (id) => done((await this.store("readonly")).get(id));
    const isWanted = (old, { id, hash }) => (old ? old.published && old.published !== hash : !had.has(id));
    let total = 0;
    for (const song of songs) if (isWanted(await find(song.id), song)) total++;
    let stored = 0;
    if (total > 0) onProgress({ done: stored, total });
    for (const song of songs) {
      const { file, id, hash } = song;
      // Checked again: the user may have added a song with this title while the others were downloaded.
      const old = await find(id);
      if (isWanted(old, song)) {
        // The hash in the address: GitHub Pages lets a browser keep a file for 10 minutes, and an old copy
        // would be stored as the new version.
        const text = await fetchText(`songs/${encodeURIComponent(file)}?v=${hash}`);
        const record = { id, text, added: old?.added ?? Date.now(), favorite: old?.favorite ?? false, published: hash };
        await done((await this.store("readwrite")).put(record));
        onProgress({ done: ++stored, total });
      }
      had.add(id);
      localStorage.setItem(PUBLISHED_KEY, JSON.stringify([...had]));
    }
  }
}

async function fetchText(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.text();
}

/** The library's key for a song: songs with the same title are one song. */
export function songId(title) {
  const safe = title.replace(/[\\/:*?"<>|\p{Cc}]/gu, "_").trim().slice(0, 80) || "song";
  return safe + EXTENSION;
}
