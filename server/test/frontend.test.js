// Production mode: one server for the API and the built client. Uses a small
// fake build, so no real client build is needed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";
import { setupTestApp, PASSWORD } from "./helpers.js";

const SITE = "https://gym.example.test";
const INDEX = '<!doctype html><div id="root"></div>';
let t, dir;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "gym-client-"));
  const files = {
    "index.html": INDEX,
    "sw.js": "// service worker",
    "manifest.webmanifest": "{}",
    ".env": "SECRET=1",
    "assets/index-AbCd1234.js": "console.log(1)",
    "icons/icon-192.png": "png",
  };
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  t = await setupTestApp({
    NODE_ENV: "production",
    CLIENT_DIST: dir,
    TRUST_PROXY: "2",
    CLIENT_URL: `${SITE}/`, // the trailing slash must not matter
    JWT_ACCESS_SECRET: "a".repeat(40),
    JWT_REFRESH_SECRET: "b".repeat(40),
    QR_SECRET: "c".repeat(40),
  });
  await t.makeUser("member", "member@t.test");
});
after(async () => {
  await t?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

// Plain http instead of fetch, which would tidy up odd addresses before sending.
const request = (method, urlPath, { headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const { port } = new URL(t.root);
    const payload = body && JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path: urlPath,
        headers: {
          ...headers,
          ...(payload && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }),
        },
      },
      (res) => {
        let text = "";
        res.on("data", (d) => (text += d));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text }));
      }
    );
    req.on("error", reject);
    req.end(payload);
  });
const get = (urlPath, headers) => request("GET", urlPath, { headers });

test("page addresses return the app, so opening or refreshing any page works", async () => {
  for (const p of ["/", "/login", "/admin/plans", "/admin/plans/", "/reset-password?token=a.b&email=x%40y.z", "/no-such-page"]) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.text, INDEX, p);
    assert.match(r.headers["content-type"], /text\/html/, p);
    assert.equal(r.headers["cache-control"], "no-cache", p);
  }
  assert.equal((await request("HEAD", "/login")).status, 200);
});

test("unknown API addresses, missing files, dotfiles and malformed addresses are uncached 404s", async () => {
  const missing = [
    "/api",
    "/api/nope",
    "/API/nope",
    "/%61pi/nope",
    "//api/nope",
    "/assets",
    "/assets/",
    "/assets/missing-123.js",
    "/icons/missing",
    "/missing.png",
    "/.env",
    "/%2eenv",
    "/.git/config",
    "/x/..%2f..%2fpackage.json",
    "/..%5c..%5cpackage.json",
    "/%E0%A4%A",
    "/api/%E0%A4%A",
    "/assets/%E0%A4%A",
    "/%00",
  ];
  for (const p of missing) {
    const r = await get(p);
    assert.equal(r.status, 404, p);
    assert.notEqual(r.text, INDEX, p);
    assert.equal(r.headers["cache-control"], "no-store", p);
  }
  assert.equal((await request("POST", "/login")).status, 404);
});

test("hashed assets are cached for a year, everything else is rechecked", async () => {
  const asset = await get("/assets/index-AbCd1234.js");
  assert.equal(asset.status, 200);
  assert.equal(asset.headers["cache-control"], "public, max-age=31536000, immutable");

  for (const p of ["/index.html", "/sw.js", "/manifest.webmanifest", "/icons/icon-192.png"]) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers["cache-control"], "no-cache", p);
    assert.equal((await get(p, { "If-None-Match": r.headers.etag })).status, 304, p);
  }
});

test("pages allow only Cloudinary as an outside source; the API keeps its own headers", async () => {
  const page = await get("/login");
  const csp = page.headers["content-security-policy"];
  assert.deepEqual(csp.match(/https?:[^\s;]*/g), ["https://res.cloudinary.com"]);
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /frame-ancestors 'self'/);
  assert.doesNotMatch(csp, /unsafe-/);

  const api = await get("/api/health");
  assert.equal(api.status, 200);
  assert.doesNotMatch(api.headers["content-security-policy"], /cloudinary/);
  for (const r of [page, api]) {
    assert.equal(r.headers["x-content-type-options"], "nosniff");
    assert.ok(r.headers["strict-transport-security"]);
    assert.equal(r.headers["x-powered-by"], undefined);
  }
});

test("pages and files skip the origin check and the API request limit", async () => {
  const left = async () => Number((await get("/api/health")).headers["ratelimit-remaining"]);
  const start = await left();
  for (const p of ["/login", "/assets/index-AbCd1234.js", "/missing.png"]) {
    const r = await get(p, { Origin: "https://other.example" });
    assert.notEqual(r.status, 403, p);
    assert.equal(r.headers["ratelimit-remaining"], undefined, p);
  }
  assert.equal(await left(), start - 1);
});

test("each visitor has their own request count, and a faked address doesn't start a new one", async () => {
  // With two trusted proxies the visitor is the second address from the right;
  // anything further left was sent by the visitor and can't be trusted.
  const left = async (forwardedFor) =>
    Number((await get("/api/health", { "X-Forwarded-For": forwardedFor })).headers["ratelimit-remaining"]);
  const first = await left("198.51.100.1, 10.0.0.1");
  assert.equal(await left("198.51.100.1, 10.0.0.2"), first - 1, "same visitor, other proxy");
  assert.equal(await left("203.0.113.9, 198.51.100.1, 10.0.0.1"), first - 2, "faked address");
  assert.equal(await left("198.51.100.2, 10.0.0.1"), first, "another visitor");
});

test("sign-in works from the site itself and is refused from other sites", async () => {
  const body = { email: "member@t.test", password: PASSWORD };
  const login = (origin) => request("POST", "/api/auth/login", { headers: origin ? { Origin: origin } : {}, body });

  const ok = await login(SITE);
  assert.equal(ok.status, 200);
  const cookie = ok.headers["set-cookie"].find((c) => c.startsWith("refreshToken="));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);

  for (const origin of ["https://other.example", `${SITE}.other.example`, "http://gym.example.test", "null"]) {
    const r = await login(origin);
    assert.equal(r.status, 403, origin);
    assert.equal(r.headers["set-cookie"], undefined, origin);
  }

  // The cookie alone keeps the session going, but not from another site.
  const refresh = (origin) =>
    request("POST", "/api/auth/refresh", { headers: { Origin: origin, Cookie: cookie.split(";")[0] } });
  assert.equal((await refresh("https://other.example")).status, 403);
  assert.equal((await refresh(SITE)).status, 200);
});
