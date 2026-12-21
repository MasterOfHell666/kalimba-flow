import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { examplesIndex, paths, sharedFiles } from "../tools/sync-shared.js";

test("the site's copies of the shared files are up to date (npm run sync)", () => {
  for (const file of sharedFiles()) {
    const original = readFileSync(join(paths.shared, file), "utf8");
    let copy;
    try {
      copy = readFileSync(join(paths.target, file), "utf8");
    } catch {
      assert.fail(`public/shared/${file} is missing`);
    }
    assert.equal(copy, original, `public/shared/${file} differs from shared/${file}`);
  }
  assert.equal(readFileSync(join(paths.target, "examples", "index.json"), "utf8"), examplesIndex());
});
