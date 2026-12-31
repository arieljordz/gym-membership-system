// The client's watcher for a sleeping server (client/src/api/serverWatch.js),
// with fake timers and a fake axios adapter.
import { test, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { createServerWatch, MAX_RETRIES, SLOW_MS } from "../../client/src/api/serverWatch.js";

const JSON_TYPE = { "content-type": "application/json; charset=utf-8" };
const HTML_TYPE = { "content-type": "text/html" };
const OK = { status: 200, headers: JSON_TYPE, data: "{}" };
const HOST_DOWN = { status: 503, headers: HTML_TYPE };
const NETWORK_DOWN = { code: "ERR_NETWORK" };

let online;
beforeEach(() => {
  online = true;
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
});

const settle = () => new Promise((resolve) => setImmediate(resolve));
const pass = async (ms) => {
  mock.timers.tick(ms);
  await settle();
};

// `answer(result)` settles the oldest open request, like axios would.
const setup = () => {
  const watch = createServerWatch({ isOnline: () => online });
  const open = [];
  const shown = []; // every message that appeared
  watch.subscribe(() => shown.push(watch.getNotice()));
  let sent = 0;
  const adapter = watch.wrap((config) => {
    sent += 1;
    return new Promise((resolve, reject) => {
      open.push((result) => {
        if (result.code) reject(Object.assign(new Error(result.code), result));
        else if (result.status >= 400) reject(Object.assign(new Error(), { response: result, config }));
        else resolve(result);
      });
    });
  });
  return {
    watch,
    shown,
    sent: () => sent,
    answer: async (result) => {
      open.shift()(result);
      await settle();
    },
    request: (config = {}) => {
      const state = { done: false };
      adapter({ method: "get", ...config }).then(
        (response) => Object.assign(state, { done: true, response }),
        (error) => Object.assign(state, { done: true, error })
      );
      return state;
    },
  };
};

test("a fast answer never shows a message", async () => {
  const t = setup();
  const r = t.request();
  await pass(SLOW_MS - 1);
  await t.answer(OK);
  await pass(60_000);
  assert.equal(r.response, OK);
  assert.deepEqual(t.shown, []);
});

test("a slow answer shows the waking message until it arrives", async () => {
  const t = setup();
  const r = t.request();
  await pass(SLOW_MS);
  assert.equal(t.watch.getNotice(), "waking");
  await pass(50_000);
  assert.equal(t.sent(), 1, "a waiting request is not cut off or sent twice");
  await t.answer(OK);
  assert.equal(r.response, OK);
  assert.deepEqual(t.shown, ["waking", null]);
});

test("network errors, host errors and pages instead of data are retried", async () => {
  for (const failure of [NETWORK_DOWN, HOST_DOWN, { status: 502, headers: JSON_TYPE }, { status: 504 }, { status: 200, headers: HTML_TYPE }]) {
    const t = setup();
    const r = t.request();
    await t.answer(failure);
    assert.equal(t.watch.getNotice(), "retrying");
    await pass(999);
    assert.equal(t.sent(), 1);
    await pass(1);
    assert.equal(t.sent(), 2);
    await t.answer(OK);
    assert.equal(r.response, OK);
    assert.equal(t.watch.getNotice(), null);
  }
});

test("retries wait 1, 2, 4, then 8 seconds, stop after 12, and can be started again", async () => {
  const t = setup();
  const r = t.request();
  await t.answer(NETWORK_DOWN);
  for (let i = 0; i < MAX_RETRIES; i += 1) {
    const delay = [1000, 2000, 4000][i] || 8000;
    await pass(delay - 1);
    assert.equal(t.sent(), i + 1);
    await pass(1);
    assert.equal(t.sent(), i + 2);
    assert.equal(t.watch.getNotice(), "retrying");
    await t.answer(NETWORK_DOWN);
  }
  assert.equal(t.watch.getNotice(), "stopped");
  await pass(600_000);
  assert.equal(t.sent(), MAX_RETRIES + 1);

  // A new request doesn't start another round by itself.
  t.request();
  await t.answer(NETWORK_DOWN);
  assert.equal(t.watch.getNotice(), "stopped");

  t.watch.retryNow();
  await settle();
  assert.equal(t.watch.getNotice(), "retrying");
  await t.answer(OK);
  await t.answer(OK);
  assert.equal(r.response, OK);
  assert.equal(t.watch.getNotice(), null);
});

test("normal API errors mean the server is awake", async () => {
  for (const status of [400, 401, 403, 404, 429, 500]) {
    const t = setup();
    const r = t.request();
    await t.answer({ status, headers: status === 429 ? HTML_TYPE : JSON_TYPE });
    await pass(60_000);
    assert.equal(r.error.response.status, status);
    assert.equal(t.sent(), 1);
    assert.deepEqual(t.shown, []);
  }
});

test("requests that change data are never sent again", async () => {
  for (const method of ["post", "put", "patch", "delete"]) {
    const t = setup();
    const r = t.request({ method });
    await t.answer(HOST_DOWN);
    await pass(60_000);
    assert.equal(r.error.response.status, 503);
    assert.equal(t.sent(), 1, method);
    assert.deepEqual(t.shown, []);
  }
});

test("the message stays while any request is still waiting", async () => {
  const t = setup();
  t.request();
  t.request();
  await pass(SLOW_MS);
  await t.answer(OK);
  assert.equal(t.watch.getNotice(), "waking");
  await t.answer(OK);
  assert.deepEqual(t.shown, ["waking", null]);
});

test("offline takes priority, and the request goes out again once connected", async () => {
  const t = setup();
  const r = t.request();
  await pass(SLOW_MS);
  online = false;
  t.watch.connectionChanged();
  assert.equal(t.watch.getNotice(), "offline");
  await t.answer(NETWORK_DOWN);
  await pass(600_000);
  assert.equal(t.sent(), 1);
  assert.equal(t.watch.getNotice(), "offline");
  online = true;
  t.watch.connectionChanged();
  await settle();
  assert.equal(t.sent(), 2);
  await t.answer(OK);
  assert.equal(r.response, OK);
  assert.equal(t.watch.getNotice(), null);
});

test("requests cancelled by the app are dropped, also between two tries", async () => {
  const t = setup();
  const r = t.request();
  await t.answer({ code: "ERR_CANCELED" });
  assert.equal(r.error.code, "ERR_CANCELED");
  assert.deepEqual(t.shown, []);

  const controller = new AbortController();
  const later = t.request({ signal: controller.signal });
  await t.answer(NETWORK_DOWN);
  assert.equal(t.watch.getNotice(), "retrying");
  controller.abort();
  await settle();
  await t.answer({ code: "ERR_CANCELED" }); // axios refuses an aborted signal
  assert.equal(later.error.code, "ERR_CANCELED");
  assert.equal(t.watch.getNotice(), null);
});

test("a saved copy is used, but doesn't count as an answer from the server", async () => {
  const t = setup();
  let back = 0;
  t.watch.onServerBack(() => (back += 1));
  const saved = { ...OK, headers: { ...JSON_TYPE, "x-saved-copy": "1" } };
  const first = t.request();
  await t.answer(saved);
  assert.equal(first.response, saved);
  const optional = t.request({ wakeRetry: false });
  await t.answer(HOST_DOWN);
  assert.equal(optional.error.response.status, 503);
  assert.equal(t.watch.missedAnswers(), 2);
  assert.equal(back, 0);
  t.request();
  await t.answer(OK);
  assert.equal(back, 1);
});

test("after the first answer requests are left alone", async () => {
  const t = setup();
  t.request();
  await t.answer(OK);
  const r = t.request();
  await pass(60_000);
  await t.answer(HOST_DOWN);
  assert.equal(r.error.response.status, 503);
  assert.equal(t.sent(), 2);
  assert.deepEqual(t.shown, []);
});
