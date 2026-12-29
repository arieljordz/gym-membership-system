import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Where `npm run build` puts the built client.
export const defaultClientDir = path.join(__dirname, "../../../client/dist");

export const hasBuild = (dir) => Boolean(dir) && fs.existsSync(path.join(dir, "index.html"));

// The address as the app sees it: decoded, without doubled slashes.
const cleanPath = (req) => decodeURIComponent(req.path).replace(/[\\/]+/g, "/");

export const isApiPath = (req) => /^\/api(\/|$)/i.test(cleanPath(req));

// Addresses that can't be decoded (/%E0%A4%A) or hold control characters
// can't match anything, so they are a plain 404 instead of an error.
export const isMalformed = (req) => {
  try {
    // eslint-disable-next-line no-control-regex
    return /[\u0000-\u001f]/.test(cleanPath(req));
  } catch {
    return true;
  }
};

// Security headers for the pages. The only outside service the browser loads
// from is Cloudinary (payment proofs). blob: is for proof previews, data: for
// Bootstrap's built-in icons.
export const pageHelmetOptions = {
  contentSecurityPolicy: {
    directives: {
      "font-src": ["'self'"],
      "img-src": ["'self'", "data:", "blob:", "https://res.cloudinary.com"],
      "style-src": ["'self'"],
    },
  },
};

// Serves the built client. Whatever isn't a real file or a page address
// (API routes, missing files, dotfiles) is passed on and ends up as a 404.
export const serveFrontend = (dir) => {
  const router = express.Router();
  const indexFile = path.join(dir, "index.html");
  // Folders in the build (assets, icons) only hold files, never pages.
  const fileDirs = new Set(
    fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name.toLowerCase())
  );

  router.use((req, res, next) => (isApiPath(req) ? next("router") : next()));

  router.use(
    express.static(dir, {
      index: false,
      redirect: false,
      dotfiles: "ignore",
      setHeaders: (res, filePath) => {
        // Vite puts a content hash in every file name under assets/, so those
        // never change. Everything else is rechecked on each request.
        const hashed = path.relative(dir, filePath).split(path.sep)[0] === "assets";
        res.set("Cache-Control", hashed ? "public, max-age=31536000, immutable" : "no-cache");
      },
    })
  );

  router.get("*", (req, res, next) => {
    const parts = cleanPath(req).split("/").filter(Boolean);
    const isPage =
      !parts.some((p) => p.startsWith(".")) &&
      !path.extname(parts.at(-1) || "") &&
      !fileDirs.has(parts[0]?.toLowerCase());
    if (!isPage) return next();
    res.set("Cache-Control", "no-cache");
    res.sendFile(indexFile, { cacheControl: false });
  });

  return router;
};

export default serveFrontend;
