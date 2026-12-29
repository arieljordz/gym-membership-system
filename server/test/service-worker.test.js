// The client's service worker (client/public/sw.js) run against a fake browser:
// the installed app must open from its saved copy when the server is down.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import vm from "vm";

const source = fs.readFileSync(new URL("../../client/public/sw.js", import.meta.url), "utf8");
const APP = '<div id="root"></div>';
const SITE = "https://gym.example.test";

const startWorker = () => {
  const listeners = {};
  const stores = new Map();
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
  const caches = {
    open,
    match: async (r) => {
      for (const name of stores.keys()) {
        const hit = await (await open(name)).match(r);
        if (hit) return hit;
      }
    },
  };
  vm.runInNewContext(source, {
    self: { addEventListener: (type, fn) => (listeners[type] = fn), location: { origin: SITE } },
    caches,
    fetch: async () => {
      if (!reply) throw new TypeError("offline");
      return reply;
    },
    Response,
    URL,
  });

  // Resolves to null when the worker leaves the request to the browser.
  return async (urlPath, mode, response) => {
    reply = response;
    let answer = null;
    listeners.fetch({ request: { method: "GET", mode, url: SITE + urlPath }, respondWith: (p) => (answer = p) });
    const res = await answer;
    if (!res) return null;
    const text = await res.text();
    await new Promise((resolve) => setImmediate(resolve)); // let cache writes finish
    return { status: res.status, text };
  };
};

test("pages open from the saved app when offline or when the server is down", async () => {
  const load = startWorker();
  await load("/login", "navigate", new Response(APP));
  assert.equal((await load("/membership", "navigate", null)).text, APP);
  for (const status of [502, 503, 520]) {
    assert.equal((await load("/membership", "navigate", new Response("down", { status }))).text, APP, String(status));
  }
  assert.equal((await load("/x.png", "navigate", new Response("no", { status: 404 }))).status, 404);
});

test("only the app itself replaces the saved app", async () => {
  const load = startWorker();
  await load("/", "navigate", new Response(APP));
  await load("/", "navigate", new Response("Service waking up"));
  assert.equal(await load("/api/health", "navigate", new Response("{}")), null);
  assert.equal((await load("/", "navigate", null)).text, APP);
});

test("the saved membership is used while the server is down, but not when access is refused", async () => {
  const load = startWorker();
  const url = "/api/subscriptions/membership";
  await load(url, "cors", new Response('{"data":{"serverTime":1,"id":7}}'));
  const down = await load(url, "cors", new Response("down", { status: 503 }));
  assert.deepEqual(JSON.parse(down.text), { data: { id: 7, offline: true } });
  assert.equal((await load(url, "cors", new Response("{}", { status: 401 }))).status, 401);
});
