import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setupTestApp } from "./helpers.js";

const DAY = 24 * 60 * 60 * 1000;
let t, A, S, M, O, member, other, plan, scheduler;

before(async () => {
  t = await setupTestApp();
  scheduler = await import("../src/services/scheduler.js");
  await t.makeUser("admin", "admin@t.test");
  await t.makeUser("staff", "staff@t.test");
  member = await t.makeUser("member", "member@t.test");
  other = await t.makeUser("member", "other@t.test", { contactNumber: "09171234567" });
  plan = await t.makePlan({ durationDays: 30, price: 1000 });
  A = (await t.login("admin@t.test")).accessToken;
  S = (await t.login("staff@t.test")).accessToken;
  M = (await t.login("member@t.test")).accessToken;
  O = (await t.login("other@t.test")).accessToken;
});
after(() => t.close());

// ---------- renewal + receipts on online approval ----------

let first, renewal;

test("membership endpoint shows current, queued renewal and coverage end", async () => {
  first = await t.activeMembership(M, A, plan);
  renewal = await t.activeMembership(M, A, plan);
  const r = await t.call("GET", "/subscriptions/membership", M);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.subscription._id, first.sub._id);
  assert.equal(r.body.data.qrPass.subscription, first.sub._id);
  assert.equal(r.body.data.upcoming.length, 1);
  assert.equal(r.body.data.upcoming[0]._id, renewal.sub._id);
  assert.equal(new Date(r.body.data.coverageEnd).getTime(), new Date(renewal.sub.endDate).getTime());
});

test("approval assigns sequential receipt numbers and sends renewal wording", async () => {
  const year = new Date().getFullYear();
  assert.equal(first.payment.receiptNumber, `OR-${year}-000001`);
  assert.equal(renewal.payment.receiptNumber, `OR-${year}-000002`);
  const note = await t.models.Notification.findOne({ user: member._id, title: "Renewal Confirmed" });
  assert.ok(note, "renewal notification sent");
});

test("receipt PDF: owner, admin and staff yes; other members no; pending payments no", async () => {
  for (const token of [M, A, S]) {
    const r = await t.call("GET", `/payments/${first.payment._id}/receipt`, token);
    assert.equal(r.status, 200);
    assert.match(r.ct, /application\/pdf/);
  }
  assert.equal((await t.call("GET", `/payments/${first.payment._id}/receipt`, O)).status, 403);

  const sub = (await t.call("POST", "/subscriptions", O, { planId: plan._id })).body.data;
  const pay = (await t.call("POST", "/payments", O, t.proofForm(sub._id))).body.data;
  assert.equal((await t.call("GET", `/payments/${pay._id}/receipt`, O)).status, 400);
  await t.call("PATCH", `/payments/${pay._id}/reject`, A, { reason: "test" });
});

test("older approved payments get a receipt number on first request", async () => {
  await t.models.Payment.updateOne({ _id: first.payment._id }, { $unset: { receiptNumber: "" } });
  const r = await t.call("GET", `/payments/${first.payment._id}/receipt`, M);
  assert.equal(r.status, 200);
  const p = await t.models.Payment.findById(first.payment._id);
  assert.match(p.receiptNumber, /^OR-\d{4}-0000\d\d$/);
});

// ---------- freeze / resume ----------

test("only admins can freeze; renewals that haven't started can't be frozen", async () => {
  assert.equal((await t.call("PATCH", `/subscriptions/${first.sub._id}/freeze`, M, {})).status, 403);
  const r = await t.call("PATCH", `/subscriptions/${renewal.sub._id}/freeze`, A, {});
  assert.equal(r.status, 400);
  assert.match(r.body.message, /hasn't started/);
});

test("freeze longer than 90 days is rejected", async () => {
  const until = new Date(Date.now() + 120 * DAY).toISOString();
  assert.equal((await t.call("PATCH", `/subscriptions/${first.sub._id}/freeze`, A, { until })).status, 400);
});

test("frozen membership: entry denied, then resume extends it and the queued renewal", async () => {
  let r = await t.call("PATCH", `/subscriptions/${first.sub._id}/freeze`, A, { reason: "injury" });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.status, "frozen");
  assert.equal((await t.call("PATCH", `/subscriptions/${first.sub._id}/freeze`, A, {})).status, 400, "double freeze");

  r = await t.call("POST", "/attendance/scan", S, { qr: await t.liveQr(first.qrPass) });
  assert.equal(r.body.data.access, false);
  assert.match(r.body.message, /frozen/i);

  r = await t.call("GET", "/subscriptions/membership", M);
  assert.equal(r.body.data.subscription.status, "frozen");

  // Pretend it was frozen 5 days ago.
  const before1 = await t.models.Subscription.findById(first.sub._id);
  const before2 = await t.models.Subscription.findById(renewal.sub._id);
  await t.models.Subscription.updateOne({ _id: first.sub._id }, { frozenAt: new Date(Date.now() - 5 * DAY) });

  r = await t.call("PATCH", `/subscriptions/${first.sub._id}/unfreeze`, A);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.shiftedDays, 5);
  assert.equal(r.body.data.shiftedRenewals, 1);

  const after1 = await t.models.Subscription.findById(first.sub._id);
  const after2 = await t.models.Subscription.findById(renewal.sub._id);
  const near = (a, b) => Math.abs(a - b) < 5000;
  assert.equal(after1.status, "active");
  assert.ok(near(after1.endDate - before1.endDate, 5 * DAY));
  assert.ok(near(after2.startDate - before2.startDate, 5 * DAY));
  assert.ok(near(after2.endDate - before2.endDate, 5 * DAY));
  assert.equal(after2.startDate.getTime(), after1.endDate.getTime(), "renewal still starts when current ends");
  assert.equal(after1.freezes.length, 1);
  assert.equal(after1.freezes[0].reason, "injury");
  assert.equal(after1.frozenAt, undefined);

  const pass = await t.models.QRPass.findOne({ subscription: first.sub._id });
  assert.equal(pass.expirationDate.getTime(), after1.endDate.getTime());

  r = await t.call("POST", "/attendance/scan", S, { qr: await t.liveQr(first.qrPass) });
  assert.equal(r.body.data.access, true, "entry allowed again");
});

test("auto-resume extends by the planned freeze length", async () => {
  const sub = await t.models.Subscription.findById(first.sub._id);
  const now = Date.now(); // read once, so the freeze is exactly 7 days
  const frozenAt = new Date(now - 10 * DAY);
  const frozenUntil = new Date(now - 3 * DAY); // planned 7 days, job runs late
  await t.models.Subscription.updateOne({ _id: sub._id }, { status: "frozen", frozenAt, frozenUntil });

  const resumed = await scheduler.resumeDueFreezes();
  assert.equal(resumed, 1);
  const after = await t.models.Subscription.findById(sub._id);
  assert.equal(after.status, "active");
  assert.equal(after.endDate - sub.endDate, 7 * DAY);
});

// ---------- front desk ----------

test("front desk is for staff and admins only", async () => {
  assert.equal((await t.call("GET", "/front-desk/members?q=other", M)).status, 403);
});

test("lookup finds members by name, email or phone with membership info", async () => {
  let r = await t.call("GET", "/front-desk/members?q=0917123", S);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.length, 1);
  assert.equal(r.body.data[0].email, "other@t.test");
  r = await t.call("GET", "/front-desk/members?q=member@t", S);
  assert.ok(r.body.data[0].membership, "membership summary included");
  assert.equal(r.body.data[0].password, undefined);
});

test("register walk-in member: duplicate email rejected, set-password flow verifies email", async () => {
  assert.equal(
    (await t.call("POST", "/front-desk/members", S, { firstName: "X", lastName: "Y", email: "member@t.test" })).status,
    409
  );
  const r = await t.call("POST", "/front-desk/members", S, {
    firstName: "Walk",
    lastName: "In",
    email: "walkin@t.test",
    contactNumber: "0999",
  });
  assert.equal(r.status, 201);
  const u = await t.models.User.findOne({ email: "walkin@t.test" }).select("+passwordResetToken +passwordResetExpires");
  assert.equal(u.role, "member");
  assert.ok(u.passwordResetToken);
  assert.ok(u.passwordResetExpires > new Date(Date.now() + 70 * 60 * 60 * 1000), "link valid ~72h");
  assert.equal(u.isEmailVerified, false);
});

test("walk-in sale activates immediately with a receipt; stacks after current coverage", async () => {
  const walkIn = await t.models.User.findOne({ email: "walkin@t.test" });
  let r = await t.call("POST", "/front-desk/sales", S, { memberId: walkIn._id, planId: plan._id, method: "cash" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const { payment, subscription, qrPass } = r.body.data;
  assert.equal(payment.status, "approved");
  assert.equal(payment.source, "walk_in");
  assert.equal(payment.amount, 1000);
  assert.equal(payment.proofImage, undefined);
  assert.match(payment.receiptNumber, /^OR-\d{4}-\d{6}$/);
  assert.equal(subscription.status, "active");
  assert.ok(qrPass?.code);
  assert.equal(qrPass.secret, undefined, "pass secret not in staff response");
  assert.ok(await t.models.Notification.exists({ user: walkIn._id, type: "payment_approved" }));

  // Member who's already covered: new plan starts when coverage ends.
  const coverage = (await t.call("GET", "/subscriptions/membership", M)).body.data.coverageEnd;
  r = await t.call("POST", "/front-desk/sales", A, { memberId: member._id, planId: plan._id });
  assert.equal(r.status, 201);
  assert.equal(new Date(r.body.data.subscription.startDate).getTime(), new Date(coverage).getTime());
});

test("walk-in sale refuses disabled members and non-members", async () => {
  const staff = await t.models.User.findOne({ email: "staff@t.test" });
  assert.equal((await t.call("POST", "/front-desk/sales", S, { memberId: staff._id, planId: plan._id })).status, 404);
  await t.models.User.updateOne({ _id: other._id }, { status: "disabled" });
  assert.equal((await t.call("POST", "/front-desk/sales", S, { memberId: other._id, planId: plan._id })).status, 400);
  await t.models.User.updateOne({ _id: other._id }, { status: "active" });
});

// ---------- reminders ----------

test("expiry reminders skip members who already renewed", async () => {
  const mk = (memberId, start, end) =>
    t.models.Subscription.create({
      member: memberId,
      plan: plan._id,
      basePrice: 1000,
      finalPrice: 1000,
      status: "active",
      startDate: start,
      endDate: end,
    });
  const u1 = await t.makeUser("member", "renewed@t.test");
  const u2 = await t.makeUser("member", "notrenewed@t.test");
  const end = new Date(Date.now() + 3 * DAY);
  const s1 = await mk(u1._id, new Date(), end);
  await mk(u1._id, end, new Date(end.getTime() + 30 * DAY)); // renewal
  const s2 = await mk(u2._id, new Date(), end);

  await scheduler.sendExpiryReminders();
  assert.equal(await t.models.Notification.countDocuments({ "meta.subscriptionId": String(s1._id) }), 0);
  assert.equal(await t.models.Notification.countDocuments({ "meta.subscriptionId": String(s2._id) }), 1);
});
