// Copies the file shared with the Android app (Kalimba/src/shared) into the site: public/ is
// uploaded as it is, so it can't reach outside itself.
// Run after changing shared/instruments.json; tests/shared.test.js fails while the copy differs.

import { copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");

export const original = join(web, "..", "shared", "instruments.json");
export const copy = join(web, "public", "shared", "instruments.json");

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  copyFileSync(original, copy);
  console.log("copied instruments.json");
}
