import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Catalog } from "../public/js/core/catalog.js";

// Tests read the shared files from Kalimba/src/shared, as the Android tests do.
export const SHARED = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "shared");

export const catalog = Catalog.parse(readFileSync(join(SHARED, "instruments.json"), "utf8"));

export const example = () => readFileSync(join(SHARED, "examples", "format-example.kalimba.json"), "utf8");

export function assertClose(actual, expected, tolerance, message) {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`${message ? message + ": " : ""}expected ${expected} ± ${tolerance}, got ${actual}`);
  }
}
