// Copies the files shared with the converter and the Android app (Kalimba/src/shared) into the
// site: public/ is uploaded as it is, so it can't reach outside itself. A site can't list a
// folder, so examples/index.json names the examples, which the app installs on its first start.
// Run after changing shared/instruments.json or shared/examples; tests/shared.test.js fails while
// the copies differ.

import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const shared = join(web, "..", "shared");
const target = join(web, "public", "shared");

export function examples() {
  return readdirSync(join(shared, "examples")).filter((name) => name.endsWith(".kalimba.json"));
}

/** The shared files the site needs, relative to shared/. */
export function sharedFiles() {
  return ["instruments.json", ...examples().map((name) => `examples/${name}`)];
}

/** The text of examples/index.json. */
export function examplesIndex() {
  return JSON.stringify(examples(), null, 2) + "\n";
}

export const paths = { shared, target };

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const file of sharedFiles()) {
    mkdirSync(dirname(join(target, file)), { recursive: true });
    copyFileSync(join(shared, file), join(target, file));
    console.log(`copied ${file}`);
  }
  writeFileSync(join(target, "examples", "index.json"), examplesIndex());
  console.log("wrote examples/index.json");
}
