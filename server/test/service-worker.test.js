// The client's service worker (client/public/sw.js) run against a fake browser:
// the installed app must open from its saved copy when the server is down.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import vm from "vm";

const PLACEHOLDER = 'const BUILD = { version: "dev", files: [] };';
const BUILD = { version: "b2", files: ["/assets/index-1.js", "/icons/icon-192.png"] };
const source = fs
  .readFileSync(new URL("../../client/public/sw.js", import.meta.url), "utf8")
  .replace(PLACEHOLDER, `const BUILD = ${JSON.stringify(BUILD)};`);

const SITE = "https://gym.example.test";
const html = (body, init) => new Response(body, { ...init, headers: { "Content-Type": "text/html" } });
const APP = '<div id="root"></div><script src="/assets/index-1.js"></script>';
const siteFiles = () => ({ "/": html(APP), "/assets/index-1.js": new Response("js"), "/icons/icon-192.png": new Response("png") });

const startWorker = () => {
  const listeners = {};
  const stores = new Map();
  const state = { skippedWaiting: false, fetched: 0, stores };
  let reply;
  const keyOf = (r) => (typeof r === "string" ? r : new URL(r.url).pathname);
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      match: async (r) => store.get(keyOf(r))?.clone(),
      put: async (r, res) => void store.set(keyOf(r), res),
    };
  };
  vm.runInNewContext(source, {
    self: {
      addEventListener: (type, fn) => (listeners[type] = fn),
      location: { origin: SITE },
      skipWaiting: () => (state.skippedWaiting = true),
      clients: { claim: async () => {} },
    },
    caches: { open, keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name) },
    // `reply` is one response for everything, or a site: { path: response }.
    fetch: async (r) => {
      state.fetched += 1;
      const response = reply instanceof Response ? reply : reply?.[keyOf(r)];
      if (!response) throw new TypeError("offline");
      return response;
    },
    Response,
    URL,
  });

  const runEvent = async (type) => {
    let work;
    listeners[type]({ waitUntil: (p) => (work = p) });
    await work;
  };
  // Resolves to null when the worker leaves the request to the browser.
  const load = async (urlPath, mode, response, { method = "GET", origin = SITE } = {}) => {
    reply = response;
    let answer = null;
    listeners.fetch({ request: { method, mode, url: origin + urlPath }, respondWith: (p) => (answer = p) });
    const res = await answer;
    if (!res) return null;
    const text = await res.text();
    await new Promise((resolve) => setImmediate(resolve)); // let cache writes finish
    return { status: res.status, text, headers: res.headers };
  };
  return {
    state,
    load,
    install: (site) => {
      reply = site;
      return runEvent("install");
    },
    activate: () => runEvent("activate"),
    message: (data) => listeners.message({ data }),
  };
};

test("the build fills in the service worker's file list", () => {
  assert.ok(source.includes('"b2"'), "client/public/sw.js must contain the line that vite.config.js replaces");
});

test("after installing, pages and their files open without asking the server", async () => {
  const sw = startWorker();
  await sw.install(siteFiles());
  const before = sw.state.fetched;
  for (const page of ["/", "/login", "/membership"]) assert.equal((await sw.load(page, "navigate", null)).text, APP);
  assert.equal((await sw.load("/assets/index-1.js", "no-cors", null)).text, "js");
  assert.equal(sw.state.fetched, before);
});

test("without a saved app, pages come from the server", async () => {
  const sw = startWorker();
  assert.equal((await sw.load("/login", "navigate", html("from server"))).text, "from server");
});

test("installing fails when the hosting or another build answers", async () => {
  const bad = {
    "waking page": { ...siteFiles(), "/": html("Service waking up") },
    "error page": { ...siteFiles(), "/": html(APP, { status: 503 }) },
    "other build": { ...siteFiles(), "/": html(APP.replace("index-1", "index-2")) },
    "page instead of a file": { ...siteFiles(), "/assets/index-1.js": html("Service waking up") },
    "missing file": { ...siteFiles(), "/icons/icon-192.png": new Response("no", { status: 404 }) },
  };
  for (const [name, site] of Object.entries(bad)) {
    const sw = startWorker();
    await assert.rejects(sw.install(site), name);
    assert.equal((await sw.load("/", "navigate", html("server"))).text, "server", name);
  }
});

test("a new version waits for the visitor, then removes only this app's old caches", async () => {
  const sw = startWorker();
  for (const name of ["fitzone-shell-b1", "fitzone-api", "another-app"]) sw.state.stores.set(name, new Map());
  await sw.install(siteFiles());
  assert.equal(sw.state.skippedWaiting, false);
  assert.ok(sw.state.stores.has("fitzone-shell-b1"));
  sw.message("activate");
  assert.equal(sw.state.skippedWaiting, true);
  await sw.activate();
  assert.deepEqual([...sw.state.stores.keys()].sort(), ["another-app", "fitzone-api", "fitzone-shell-b2"]);
});

test("API requests, other sites, files in a tab and changes are left to the browser", async () => {
  const sw = startWorker();
  await sw.install(siteFiles());
  const answer = () => new Response("{}");
  assert.equal(await sw.load("/api/health", "navigate", answer()), null);
  assert.equal(await sw.load("/api", "navigate", answer()), null);
  assert.equal(await sw.load("/x.png", "navigate", answer()), null);
  assert.equal(await sw.load("/api/plans", "cors", answer()), null);
  assert.equal(await sw.load("/assets/a.js", "cors", answer(), { origin: "https://other.example" }), null);
  assert.equal(await sw.load("/api/users/me", "cors", answer(), { method: "PUT" }), null);
});

test("the saved membership is used while the server is down, but not when access is refused", async () => {
  const { load } = startWorker();
  const url = "/api/subscriptions/membership";
  await load(url, "cors", new Response('{"data":{"serverTime":1,"id":7}}'));
  for (const down of [new Response("down", { status: 503 }), html("Service waking up"), null]) {
    const saved = await load(url, "cors", down);
    assert.deepEqual(JSON.parse(saved.text), { data: { id: 7, offline: true } });
    assert.equal(saved.headers.get("X-Saved-Copy"), "1");
  }
  assert.equal((await load(url, "cors", new Response("{}", { status: 401 }))).status, 401);
});
