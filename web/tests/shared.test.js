import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { examplesIndex, paths, sharedFiles } from "../tools/sync-shared.js";

// Git may check the files out with CRLF line ends (core.autocrlf): compare the text, not the ends.
const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

test("the site's copies of the shared files are up to date (npm run sync)", () => {
  for (const file of sharedFiles()) {
    const original = read(join(paths.shared, file));
    let copy;
    try {
      copy = read(join(paths.target, file));
    } catch {
      assert.fail(`public/shared/${file} is missing`);
    }
    assert.equal(copy, original, `public/shared/${file} differs from shared/${file}`);
  }
  assert.equal(read(join(paths.target, "examples", "index.json")), examplesIndex());
});
