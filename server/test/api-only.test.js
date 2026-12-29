// Without a client build, and outside production, the server is API-only.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let withBuild, withoutBuild;

before(() => {
  withBuild = fs.mkdtempSync(path.join(os.tmpdir(), "gym-client-"));
  withoutBuild = fs.mkdtempSync(path.join(os.tmpdir(), "gym-client-"));
  fs.writeFileSync(path.join(withBuild, "index.html"), '<div id="root"></div>');
});
after(() => {
  for (const d of [withBuild, withoutBuild]) fs.rmSync(d, { recursive: true, force: true });
});

// Starts the app in its own process (the mode is fixed when it loads).
const script = `
  const { default: app } = await import("./src/app.js");
  const server = app.listen(0, async () => {
    const out = {};
    for (const p of ["/", "/login", "/api/health", "/.env", "/%E0%A4%A"]) {
      const r = await fetch("http://127.0.0.1:" + server.address().port + p);
      out[p] = [r.status, r.headers.get("content-type").split(";")[0]];
    }
    console.log("RESULT" + JSON.stringify(out));
    process.exit(0);
  });
`;
const statuses = (NODE_ENV, CLIENT_DIST) => {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: serverDir,
    env: {
      PATH: process.env.PATH,
      SYSTEMROOT: process.env.SYSTEMROOT,
      NODE_ENV,
      CLIENT_DIST,
      // Unreachable on purpose, and set so dotenv can't fill it in from a .env.
      MONGODB_URI: "mongodb://127.0.0.1:1/never_used",
      CLIENT_URL: "https://example.test",
      JWT_ACCESS_SECRET: "a".repeat(40),
      JWT_REFRESH_SECRET: "b".repeat(40),
      QR_SECRET: "c".repeat(40),
      APP_TIMEZONE: "",
    },
    encoding: "utf8",
    timeout: 20000,
  });
  const line = r.stdout.split("\n").find((l) => l.startsWith("RESULT"));
  assert.ok(line, r.stderr);
  return JSON.parse(line.slice("RESULT".length));
};

const json = "application/json";
const apiOnly = {
  "/": [200, json],
  "/login": [404, json],
  "/api/health": [200, json],
  "/.env": [404, json],
  "/%E0%A4%A": [404, json],
};

test("production without a build is API-only", () => {
  assert.deepEqual(statuses("production", withoutBuild), apiOnly);
});

test("development is API-only even when a build exists", () => {
  assert.deepEqual(statuses("development", withBuild), apiOnly);
});

test("production with a build serves the app", () => {
  assert.deepEqual(statuses("production", withBuild), { ...apiOnly, "/": [200, "text/html"], "/login": [200, "text/html"] });
});
