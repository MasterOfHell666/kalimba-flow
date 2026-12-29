import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { copy, original } from "../tools/sync-shared.js";

// Git may check the files out with CRLF line ends (core.autocrlf): compare the text, not the ends.
const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

test("the site's copy of the shared instruments.json is up to date (npm run sync)", () => {
  assert.equal(read(copy), read(original));
});
