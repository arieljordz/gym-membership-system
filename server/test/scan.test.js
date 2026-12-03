import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setupTestApp } from "./helpers.js";

let t, A, S, M, member, plan;

before(async () => {
  t = await setupTestApp();
  await t.makeUser("admin", "admin@t.test");
  await t.makeUser("staff", "staff@t.test");
  member = await t.makeUser("member", "member@t.test");
  plan = await t.makePlan();
  A = (await t.login("admin@t.test")).accessToken;
  S = (await t.login("staff@t.test")).accessToken;
  M = (await t.login("member@t.test")).accessToken;
});
after(() => t.close());

const scan = (qr) => t.call("POST", "/attendance/scan", S, { qr });

test("malformed QR payloads return not_found (no 500) and are logged", async () => {
  const before = await t.models.AttendanceLog.countDocuments();
  const inputs = [
    "null",
    "[]",
    "{}",
    "not json",
    '{"code":"x","sig":"abc"}',
    `{"code":"x","sig":"${"g".repeat(64)}"}`,
    `{"code":"x","sig":"${"a".repeat(64)}"}`,
  ];
  for (const qr of inputs) {
    const r = await scan(qr);
    assert.equal(r.status, 200, qr);
    assert.equal(r.body.data.result, "not_found", qr);
  }
  assert.equal(await t.models.AttendanceLog.countDocuments(), before + inputs.length);
});

test("members can't scan", async () => {
  const r = await t.call("POST", "/attendance/scan", M, { qr: "{}" });
  assert.equal(r.status, 403);
});

test("check-in, duplicate within cooldown, then check-out", async () => {
  const { qrPass } = await t.activeMembership(M, A, plan);
  const qr = JSON.stringify(qrPass.payload);

  let r = await scan(qr);
  assert.equal(r.body.data.action, "checkin");
  assert.equal(r.body.data.member.status, undefined, "member status not exposed");

  const count = await t.models.AttendanceLog.countDocuments();
  r = await scan(qr);
  assert.equal(r.body.data.action, "duplicate");
  assert.equal(await t.models.AttendanceLog.countDocuments(), count, "duplicate creates no log");

  await t.models.AttendanceLog.updateOne(
    { member: member._id, scanResult: "granted", timeOut: null },
    { timeIn: new Date(Date.now() - 2 * 60 * 1000) }
  );
  r = await scan(qr);
  assert.equal(r.body.data.action, "checkout");
});

test("revoked pass, disabled member, expired and cancelled memberships are denied and logged", async () => {
  const pass = await t.models.QRPass.findOne({ member: member._id });
  const sub = await t.models.Subscription.findById(pass.subscription);
  const qr = JSON.stringify(pass.payload);
  const expectDenied = async (result) => {
    const before = await t.models.AttendanceLog.countDocuments();
    const r = await scan(qr);
    assert.equal(r.body.data.result, result);
    assert.equal(r.body.data.access, false);
    assert.equal(await t.models.AttendanceLog.countDocuments(), before + 1);
  };

  await t.models.QRPass.updateOne({ _id: pass._id }, { active: false });
  await expectDenied("denied_inactive");
  await t.models.QRPass.updateOne({ _id: pass._id }, { active: true });

  await t.models.User.updateOne({ _id: member._id }, { status: "disabled" });
  await expectDenied("denied_inactive");
  await t.models.User.updateOne({ _id: member._id }, { status: "active" });

  await t.models.Subscription.updateOne({ _id: sub._id }, { endDate: new Date(Date.now() - 1000) });
  await expectDenied("denied_expired");

  await t.models.Subscription.updateOne({ _id: sub._id }, { status: "cancelled", endDate: sub.endDate });
  await expectDenied("denied_inactive");
});
