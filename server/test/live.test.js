// Live (rotating) QR codes, check-in by name, occupancy, busyness and insights.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setupTestApp } from "./helpers.js";

const DAY = 24 * 60 * 60 * 1000;
let t, A, S, M, M2, member, member2, plan, pass;

before(async () => {
  t = await setupTestApp();
  await t.makeUser("admin", "admin@t.test");
  await t.makeUser("staff", "staff@t.test");
  member = await t.makeUser("member", "member@t.test");
  member2 = await t.makeUser("member", "member2@t.test", { firstName: "Bea", lastName: "Idle" });
  plan = await t.makePlan();
  A = (await t.login("admin@t.test")).accessToken;
  S = (await t.login("staff@t.test")).accessToken;
  M = (await t.login("member@t.test")).accessToken;
  M2 = (await t.login("member2@t.test")).accessToken;
  ({ qrPass: pass } = await t.activeMembership(M, A, plan));
});
after(() => t.close());

const scan = (qr) => t.call("POST", "/attendance/scan", S, { qr });

test("approval response doesn't leak the pass secret; the owner gets it with the server time", async () => {
  assert.ok(pass.code);
  assert.equal(pass.secret, undefined);

  const r = await t.call("GET", "/subscriptions/membership", M);
  const { qrPass, serverTime } = r.body.data;
  assert.match(qrPass.secret, /^[0-9a-f]{64}$/);
  assert.equal(qrPass.rotation.windowSeconds, 30);
  assert.equal(qrPass.payload, undefined, "fixed code not handed out");
  assert.equal(qrPass.qrImage, undefined);
  assert.ok(Math.abs(Date.parse(serverTime) - Date.now()) < 5000);

  const list = await t.call("GET", "/attendance/occupancy", S);
  assert.equal(JSON.stringify(list.body).includes(qrPass.secret), false);
});

test("expired, future-skewed, forged and fixed codes are refused and logged", async () => {
  const good = await t.liveQr(pass);
  const [, code, w] = good.split(":");
  const cases = [
    await t.liveQr(pass, -3), // a screenshot from ~90s ago
    await t.liveQr(pass, 3),
    `G2:${code}:${w}:${"0".repeat(20)}`,
    `G2:GYM-DEADBEEF:${w}:${"a".repeat(20)}`,
  ];
  for (const qr of cases) {
    const r = await scan(qr);
    assert.equal(r.status, 200);
    assert.equal(r.body.data.result, "not_found", qr);
    assert.equal(r.body.data.access, false);
  }

  const stored = await t.models.QRPass.findOne({ code: pass.code });
  const r = await scan(JSON.stringify(stored.payload));
  assert.equal(r.body.data.access, false);
  assert.match(r.body.message, /live QR/);
  assert.equal(await t.models.AttendanceLog.countDocuments({ scanResult: "granted" }), 0);
});

test("the live code checks in, tolerating a minute of clock drift", async () => {
  const r = await scan(await t.liveQr(pass, -2));
  assert.equal(r.body.data.action, "checkin");
  const log = await t.models.AttendanceLog.findOne({ member: member._id, scanResult: "granted" });
  assert.equal(log.method, "qr");
});

test("staff can check in a member by name; members can't", async () => {
  assert.equal((await t.call("POST", "/attendance/check-in", M, { memberId: member2._id })).status, 403);
  assert.equal((await t.call("POST", "/attendance/check-in", S, { memberId: "nope" })).status, 400);

  // No membership yet: denied, with the reason logged.
  let r = await t.call("POST", "/attendance/check-in", S, { memberId: member2._id });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.access, false);

  await t.activeMembership(M2, A, plan);
  r = await t.call("POST", "/attendance/check-in", S, { memberId: member2._id });
  assert.equal(r.body.data.action, "checkin");
  const log = await t.models.AttendanceLog.findOne({ member: member2._id, scanResult: "granted" });
  assert.equal(log.method, "manual");
  assert.equal(String(log.scannedBy), String((await t.models.User.findOne({ email: "staff@t.test" }))._id));
});

test("occupancy lists who's in; busyness is open to members without names", async () => {
  let r = await t.call("GET", "/attendance/occupancy", S);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.count, 2);
  assert.deepEqual(r.body.data.people.map((p) => p.method).sort(), ["manual", "qr"]);
  assert.equal((await t.call("GET", "/attendance/occupancy", M)).status, 403);

  // Someone who checked in 5h ago and never scanned out is assumed gone.
  await t.models.AttendanceLog.updateOne(
    { member: member2._id, scanResult: "granted" },
    { timeIn: new Date(Date.now() - 5 * 60 * 60 * 1000) }
  );
  r = await t.call("GET", "/attendance/occupancy", S);
  assert.equal(r.body.data.count, 1);

  r = await t.call("GET", "/attendance/busyness", M);
  assert.equal(r.status, 200);
  assert.equal(r.body.data.typical.length, 24);
  assert.equal(r.body.data.current, 1);
  assert.ok(["quiet", "moderate", "busy", "unknown"].includes(r.body.data.level));
  assert.equal(JSON.stringify(r.body).includes("member"), false, "no member data");
});

test("insights: at-risk members, renewal rate, run-rate; admin only", async () => {
  // member2 last visited 20 days ago.
  await t.models.AttendanceLog.updateMany({ member: member2._id }, { timeIn: new Date(Date.now() - 20 * DAY) });

  assert.equal((await t.call("GET", "/dashboard/insights", S)).status, 403);
  const r = await t.call("GET", "/dashboard/insights", A);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const d = r.body.data;
  assert.equal(d.activeMembers, 2);
  assert.equal(d.atRiskCount, 1);
  assert.equal(String(d.atRisk[0].member._id), String(member2._id));
  assert.ok(d.atRisk[0].daysSinceVisit >= 19);
  assert.equal(d.monthlyRunRate, 2000);
  assert.equal(d.revenue.last30, 2000);
  assert.ok(Array.isArray(d.promoStats));
  assert.equal(d.promoStats[0].sales, 2);
});
