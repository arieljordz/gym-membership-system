// TRUST_PROXY=cf-connecting-ip: visitors are told apart by the address Cloudflare
// reports, whatever proxies the request passed through. Needs no database.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

let server;

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.TRUST_PROXY = "cf-connecting-ip";
  const { default: app } = await import("../src/app.js");
  await new Promise((resolve) => (server = app.listen(0, resolve)));
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const left = async (headers) => {
  const r = await fetch(`http://127.0.0.1:${server.address().port}/api/health`, { headers });
  return Number(r.headers.get("ratelimit-remaining"));
};

test("one visitor shares one count across proxies and faked X-Forwarded-For headers", async () => {
  const first = await left({ "CF-Connecting-IP": "198.51.100.1", "X-Forwarded-For": "198.51.100.1, 10.0.0.1" });
  assert.equal(await left({ "CF-Connecting-IP": "198.51.100.1", "X-Forwarded-For": "198.51.100.1, 10.0.0.2" }), first - 1);
  assert.equal(await left({ "CF-Connecting-IP": "198.51.100.1", "X-Forwarded-For": "203.0.113.9" }), first - 2);
  assert.equal(await left({ "CF-Connecting-IP": "198.51.100.2", "X-Forwarded-For": "198.51.100.2, 10.0.0.1" }), first);
});

test("a missing or invalid header falls back to the proxy address", async () => {
  const first = await left({ "X-Forwarded-For": "10.0.0.7" });
  assert.equal(await left({ "CF-Connecting-IP": "not-an-address", "X-Forwarded-For": "10.0.0.7" }), first - 1);
});
