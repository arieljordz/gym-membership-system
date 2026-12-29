// Production safety guards. These spawn separate Node processes and never
// connect to a database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";
import path from "path";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const goodProdEnv = {
  NODE_ENV: "production",
  // Unreachable on purpose: if a guard ever failed, nothing could be touched.
  MONGODB_URI: "mongodb://127.0.0.1:1/never_used",
  CLIENT_URL: "https://example.test",
  JWT_ACCESS_SECRET: "a".repeat(40),
  JWT_REFRESH_SECRET: "b".repeat(40),
  QR_SECRET: "c".repeat(40),
};

const run = (args, env) =>
  spawnSync(process.execPath, args, {
    cwd: serverDir,
    // Every variable under test is set explicitly (even to ""), so dotenv
    // won't fill it in from a developer's local .env.
    env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, APP_TIMEZONE: "", ...env },
    encoding: "utf8",
    timeout: 20000,
  });
const loadEnv = (env) => run(["--input-type=module", "-e", 'await import("./src/config/env.js")'], env);

test("production refuses to start without secrets", () => {
  const r = loadEnv({ NODE_ENV: "production", MONGODB_URI: "", JWT_ACCESS_SECRET: "", JWT_REFRESH_SECRET: "", QR_SECRET: "", CLIENT_URL: "" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Refusing to start/);
});

test("production refuses default, short or identical secrets", () => {
  let r = loadEnv({ ...goodProdEnv, QR_SECRET: "dev_qr_secret_change_me" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /QR_SECRET/);

  r = loadEnv({ ...goodProdEnv, JWT_ACCESS_SECRET: "short" });
  assert.match(r.stderr, /min 32/);

  r = loadEnv({ ...goodProdEnv, JWT_REFRESH_SECRET: goodProdEnv.JWT_ACCESS_SECRET });
  assert.match(r.stderr, /must differ/);
});

test("production starts with good secrets", () => {
  const r = loadEnv(goodProdEnv);
  assert.equal(r.status, 0, r.stderr);
});

test("invalid APP_TIMEZONE is rejected", () => {
  const r = loadEnv({ APP_TIMEZONE: "Mars/Olympus" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Invalid APP_TIMEZONE/);
});

test("invalid TRUST_PROXY is rejected", () => {
  for (const TRUST_PROXY of ["true", "-1", "1.5"]) {
    const r = loadEnv({ TRUST_PROXY });
    assert.notEqual(r.status, 0, TRUST_PROXY);
    assert.match(r.stderr, /Invalid TRUST_PROXY/);
  }
});

test("seed script refuses to run in production", () => {
  const r = run(["src/seed/seed.js"], goodProdEnv);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /Refusing to seed/);
});
