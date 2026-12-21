// Copies the files shared with the converter and the Android app (Kalimba/src/shared) into the
// site: public/ is uploaded as it is, so it can't reach outside itself. Run after changing
// shared/instruments.json or shared/examples; tests/shared.test.js fails while the copies differ.

import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const shared = join(web, "..", "shared");
const target = join(web, "public", "shared");

/** The shared files the site needs, relative to shared/. */
export function sharedFiles() {
  const examples = readdirSync(join(shared, "examples")).filter((name) => name.endsWith(".kalimba.json"));
  return ["instruments.json", ...examples.map((name) => `examples/${name}`)];
}

export const paths = { shared, target };

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const file of sharedFiles()) {
    mkdirSync(dirname(join(target, file)), { recursive: true });
    copyFileSync(join(shared, file), join(target, file));
    console.log(`copied ${file}`);
  }
}
