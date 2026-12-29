import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { indexUrl, songsIndex } from "../tools/sync-songs.js";

test("the list of published songs is up to date (npm run songs)", () => {
  const { index, problems } = songsIndex();
  assert.deepEqual(problems, []);
  assert.equal(readFileSync(indexUrl, "utf8").replace(/\r\n/g, "\n"), index);
});
