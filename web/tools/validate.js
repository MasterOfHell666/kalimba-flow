// Checks song files against shared/SONG_FORMAT.md: node tools/validate.js song.kalimba.json [...]

import { readFileSync } from "node:fs";
import { Catalog } from "../public/js/core/catalog.js";
import { parseSong } from "../public/js/core/song.js";

const catalog = Catalog.parse(readFileSync(new URL("../../shared/instruments.json", import.meta.url), "utf8"));

for (const name of process.argv.slice(2)) {
  try {
    parseSong(readFileSync(name, "utf8"), catalog);
    console.log(`${name}: OK`);
  } catch (e) {
    console.log(`${name}: ${e.message}`);
    process.exitCode = 1;
  }
}
