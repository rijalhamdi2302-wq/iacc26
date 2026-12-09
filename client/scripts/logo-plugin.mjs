import { createReadStream, existsSync } from "node:fs";
import { findLogo } from "./find-logo.mjs";

/**
 * Serves the logo at /lpi.jpg straight from wherever it is found, re-checked on every request. So the logo
 * appears the moment the file is dropped in, with no restart (dev and `vite preview`).
 */
/** @returns {import("vite").Plugin} */
export function logoPlugin() {
  const handler = (req, res, next) => {
    if (!req.url || !/^\/lpi\.jpg(\?|$)/.test(req.url)) return next();
    const file = findLogo();
    if (!file || !existsSync(file)) {
      console.log("[logo] /lpi.jpg requested but no lpi.jpg was found next to client/ and server/");
      res.statusCode = 404;
      res.end("logo not found");
      return;
    }
    const ext = file.toLowerCase().split(".").pop();
    const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : "image/jpeg";
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", "no-cache");
    createReadStream(file).pipe(res);
  };
  return {
    name: "serve-logo",
    configureServer: (s) => void s.middlewares.use(handler),
    configurePreviewServer: (s) => void s.middlewares.use(handler),
  };
}
