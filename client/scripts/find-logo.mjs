// Finds the organisation logo. Tolerant on purpose: any case (LPI.JPG), jpg/jpeg/png/webp/jfif, and the
// Windows "hidden extension" mistake (lpi.jpg.jpg). Looks next to client/ and server/ first, then in a few
// other likely places.
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const clientDir = resolve(here, "..");
export const publicTarget = resolve(clientDir, "public/lpi.jpg");
const NAME = /^lpi(\.(jpe?g|png|webp|jfif|gif))+$/i;

function scan(dir) {
  try {
    const hits = readdirSync(dir).filter((n) => NAME.test(n) && statSync(join(dir, n)).isFile());
    // exact "lpi.jpg" wins, then shortest name
    hits.sort((a, b) => (a.toLowerCase() === "lpi.jpg" ? -1 : b.toLowerCase() === "lpi.jpg" ? 1 : a.length - b.length));
    return hits.map((n) => join(dir, n));
  } catch {
    return [];
  }
}

export function searchedDirs() {
  const root = resolve(clientDir, "..");
  return [root, clientDir, resolve(clientDir, "public"), resolve(clientDir, "src"), resolve(clientDir, "src/assets"), resolve(root, "server"), resolve(root, ".."), resolve(root, "assets")];
}

/** Returns the absolute path of the best match, or null. Root folder (next to client/ + server/) is searched first. */
export function findLogo() {
  for (const d of searchedDirs()) {
    const hit = scan(d)[0];
    if (hit && existsSync(hit)) return hit;
  }
  return null;
}
