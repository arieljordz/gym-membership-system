import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "crypto";
import fs from "fs";
import { join, resolve } from "path";

// Tells the service worker which files this build has, so it can cache them,
// and gives it a version that changes when any of them changes.
const serviceWorkerBuild = () => ({
  name: "service-worker-build",
  apply: "build",
  writeBundle({ dir }) {
    const placeholder = 'const BUILD = { version: "dev", files: [] };';
    const swFile = join(dir, "sw.js");
    const source = fs.readFileSync(swFile, "utf8");
    if (!source.includes(placeholder)) this.error("sw.js has no BUILD line to fill in");

    const names = fs
      .readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(resolve(dir).length).replaceAll("\\", "/"))
      .sort();
    const hash = createHash("sha256");
    for (const name of names) hash.update(name).update(fs.readFileSync(join(dir, name)));

    const build = {
      version: hash.digest("hex").slice(0, 12),
      // .woff fonts are only for browsers too old to run the app.
      files: names.filter((name) => !["/index.html", "/sw.js"].includes(name) && !name.endsWith(".woff")),
    };
    fs.writeFileSync(swFile, source.replace(placeholder, () => `const BUILD = ${JSON.stringify(build)};`));
  },
});

// Dev server proxies the API to the Express backend on :5000.
export default defineConfig({
  plugins: [react(), serviceWorkerBuild()],
  publicDir: "public",
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://localhost:5000", changeOrigin: true },
    },
  },
});
