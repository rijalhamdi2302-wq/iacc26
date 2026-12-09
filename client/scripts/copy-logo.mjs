// Copies the logo (normally ../lpi.jpg, next to the client/ and server/ folders) to public/lpi.jpg so it ships
// with the build. Runs before `npm run dev` and `npm run build`. Missing logo never breaks anything.
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { findLogo, publicTarget, searchedDirs } from "./find-logo.mjs";

const src = findLogo();
if (src) {
  if (resolve(src) !== resolve(publicTarget)) {
    mkdirSync(dirname(publicTarget), { recursive: true });
    copyFileSync(src, publicTarget);
  }
  const kb = Math.round(statSync(publicTarget).size / 1024);
  console.log(`[logo] OK: found ${src} (${kb} KB) -> client/public/lpi.jpg`);
  if (kb > 600) console.log("[logo] tip: the file is large; under 300 KB loads faster on mobile data.");
} else if (existsSync(publicTarget)) {
  console.log("[logo] OK: using existing client/public/lpi.jpg");
} else {
  console.log("[logo] NOT FOUND. Looked for lpi.jpg (also .jpeg/.png, any case, even lpi.jpg.jpg) in:");
  for (const d of searchedDirs()) console.log("        - " + d);
  console.log("[logo] Put the file in the folder that contains client and server, then restart.");
}
