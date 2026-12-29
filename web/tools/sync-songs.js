// Lists the songs of public/songs in public/songs/index.json: a site can't list a folder, so the
// app learns from it which songs are published. Run after adding, changing or removing a song
// there; tests/published-songs.test.js fails while the list is out of date.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Catalog } from "../public/js/core/catalog.js";
import { parseSong } from "../public/js/core/song.js";
import { songId } from "../public/js/data/songs.js";

const folder = new URL("../public/songs/", import.meta.url);
const INDEX = "index.json";
export const indexUrl = new URL(INDEX, folder);

/**
 * { index, problems }: the text of index.json, and why some files are left out of it. For each song
 * the index has its file, its id in the library, and a hash telling the app that the file changed.
 */
export function songsIndex() {
  const catalog = Catalog.parse(readFileSync(new URL("../../shared/instruments.json", import.meta.url), "utf8"));
  const songs = new Map(); // by id
  const problems = [];
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".json") && name !== INDEX)) {
    // Git may check the files out with CRLF line ends: the hash must not depend on them.
    const text = readFileSync(new URL(encodeURIComponent(file), folder), "utf8").replace(/\r\n/g, "\n");
    try {
      const id = songId(parseSong(text, catalog).song.title);
      if (songs.has(id)) throw new Error(`has the same title as ${songs.get(id).file}`);
      songs.set(id, { file, id, hash: createHash("sha256").update(text).digest("hex").slice(0, 12) });
    } catch (e) {
      problems.push(`${file}: ${e.message}`);
    }
  }
  return { index: JSON.stringify([...songs.values()], null, 2) + "\n", problems };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { index, problems } = songsIndex();
  writeFileSync(indexUrl, index);
  console.log(`songs published: ${JSON.parse(index).length}`);
  for (const problem of problems) console.error(`left out: ${problem}`);
  if (problems.length) process.exitCode = 1;
}
