import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSong } from "../public/js/core/song.js";
import { songFromAnswer, songSearchUrl } from "../public/js/core/song-search.js";
import { catalog } from "./helpers.js";

test("the request holds the name, an example song and the kalimba's notes", () => {
  const name = `Tom & Jerry "100%" #1`;
  for (const { id } of catalog.instruments) {
    for (const lang of ["ru", "en"]) {
      const instrument = catalog.build(id, "c-major");
      const url = new URL(songSearchUrl(name, instrument, lang));
      assert.equal(url.searchParams.get("udm"), "50");
      const [request, format, rules] = url.searchParams.get("q").split("\n");
      assert.ok(request.includes(name));
      const example = parseSong(songFromAnswer(format), catalog);
      assert.ok(!/\[\d/.test(format));
      assert.deepEqual(example.song.timeSignature, [4, 4]);
      assert.equal(example.song.instrument, id);
      assert.ok(example.song.title.startsWith(`${name} (`));
      assert.equal(rules.match(/[A-G]\d=\d+\/\d+/g).length, instrument.tines.length);
    }
  }
});
