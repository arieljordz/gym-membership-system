import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setupTestApp } from "./helpers.js";

let t, A, M, O, member, plan;

before(async () => {
  t = await setupTestApp();
  await t.makeUser("admin", "admin@t.test");
  member = await t.makeUser("member", "member@t.test");
  await t.makeUser("member", "other@t.test");
  plan = await t.makePlan({ price: 1000, durationDays: 30 });
  A = (await t.login("admin@t.test")).accessToken;
  M = (await t.login("member@t.test")).accessToken;
  O = (await t.login("other@t.test")).accessToken;
});
after(() => t.close());

let sub1, pay1, s1End;

test("payment amount comes from the subscription, not the client", async () => {
  sub1 = (await t.call("POST", "/subscriptions", M, { planId: plan._id })).body.data;
  const r = await t.call("POST", "/payments", M, t.proofForm(sub1._id, { amount: "1" }));
  assert.equal(r.status, 201);
  assert.equal(r.body.data.amount, 1000);
  pay1 = r.body.data._id;
});

test("only one pending payment per subscription", async () => {
  const r = await t.call("POST", "/payments", M, t.proofForm(sub1._id));
  assert.equal(r.status, 409);
});

test("concurrent approvals: exactly one succeeds", async () => {
  const results = await Promise.all([
    t.call("PATCH", `/payments/${pay1}/approve`, A),
    t.call("PATCH", `/payments/${pay1}/approve`, A),
  ]);
  const codes = results.map((r) => r.status).sort();
  assert.equal(codes[0], 200);
  assert.ok(codes[1] >= 400);
  const s = await t.models.Subscription.findById(sub1._id);
  assert.equal(s.status, "active");
  s1End = s.endDate.getTime();
});

test("reviewed payments can't be approved or rejected again", async () => {
  assert.equal((await t.call("PATCH", `/payments/${pay1}/approve`, A)).status, 400);
  assert.equal((await t.call("PATCH", `/payments/${pay1}/reject`, A, { reason: "x" })).status, 400);
  assert.equal((await t.models.Subscription.findById(sub1._id)).endDate.getTime(), s1End);
});

test("a stray payment can't re-activate an active subscription", async () => {
  const stray = await t.models.Payment.create({
    subscription: sub1._id,
    member: member._id,
    amount: 1000,
    status: "pending",
  });
  assert.equal((await t.call("PATCH", `/payments/${stray._id}/approve`, A)).status, 400);
  assert.equal((await t.models.Payment.findById(stray._id)).status, "pending");
  assert.equal((await t.call("PATCH", `/payments/${stray._id}/reject`, A, { reason: "dup" })).status, 200);
});

test("early renewal starts when the current membership ends", async () => {
  const { sub } = await t.activeMembership(M, A, plan);
  assert.equal(new Date(sub.startDate).getTime(), s1End);
  assert.equal(new Date(sub.endDate).getTime(), s1End + 30 * 24 * 60 * 60 * 1000);
});

test("payment proofs are private to the owner and admins", async () => {
  const sub = (await t.call("POST", "/subscriptions", O, { planId: plan._id })).body.data;
  const pay = (await t.call("POST", "/payments", O, t.proofForm(sub._id))).body.data;

  const pub = await fetch(t.root + pay.proofImage);
  assert.equal(pub.status, 404, "not served statically");
  assert.equal((await t.call("GET", `/payments/${pay._id}/proof`)).status, 401);
  assert.equal((await t.call("GET", `/payments/${pay._id}/proof`, M)).status, 403);

  for (const token of [O, A]) {
    const r = await t.call("GET", `/payments/${pay._id}/proof`, token);
    assert.equal(r.status, 200);
    assert.match(r.ct, /^image\/png/);
  }
});
