import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setupTestApp } from "./helpers.js";

let t, member, admin;
let hashToken;

before(async () => {
  t = await setupTestApp();
  ({ hashToken } = await import("../src/utils/token.js"));
  admin = await t.makeUser("admin", "admin@t.test");
  member = await t.makeUser("member", "member@t.test");
});
after(() => t.close());

const refresh = (refreshToken) => t.call("POST", "/auth/refresh", null, { refreshToken });

test("login doesn't leak session hashes", async () => {
  const s = await t.login("member@t.test");
  assert.equal(s.user.refreshSessions, undefined);
});

test("refresh rotates tokens with a short grace window", async () => {
  const s1 = await t.login("member@t.test");
  let r = await refresh(s1.refreshToken);
  assert.equal(r.status, 200);
  assert.notEqual(r.body.data.refreshToken, s1.refreshToken);

  r = await refresh(s1.refreshToken);
  assert.equal(r.status, 200, "old token still valid inside grace window");

  await t.models.User.updateOne(
    { _id: member._id, "refreshSessions.tokenHash": hashToken(s1.refreshToken) },
    { $set: { "refreshSessions.$.expiresAt": new Date(Date.now() - 1000) } }
  );
  assert.equal((await refresh(s1.refreshToken)).status, 401);
});

test("logout revokes only this device", async () => {
  const a = await t.login("member@t.test");
  const b = await t.login("member@t.test");
  assert.equal((await t.call("POST", "/auth/logout", null, { refreshToken: a.refreshToken })).status, 200);
  assert.equal((await refresh(a.refreshToken)).status, 401);
  assert.equal((await refresh(b.refreshToken)).status, 200);
});

test("password change signs out other devices and returns a fresh session", async () => {
  const other = await t.login("member@t.test");
  const current = await t.login("member@t.test");
  const r = await t.call("POST", "/users/change-password", current.accessToken, {
    currentPassword: "Passw0rd123",
    newPassword: "NewPassw0rd1",
  });
  assert.equal(r.status, 200);
  assert.equal((await refresh(other.refreshToken)).status, 401);
  assert.equal((await refresh(r.body.data.refreshToken)).status, 200);
});

test("password reset signs out everywhere", async () => {
  const s = await t.login("member@t.test", "NewPassw0rd1");
  await t.models.User.updateOne(
    { _id: member._id },
    { passwordResetToken: hashToken("rawtok"), passwordResetExpires: new Date(Date.now() + 60000) }
  );
  const r = await t.call("POST", "/auth/reset-password", null, {
    email: "member@t.test",
    token: "rawtok",
    password: "Passw0rd123",
  });
  assert.equal(r.status, 200);
  assert.equal((await refresh(s.refreshToken)).status, 401);
});

test("disabling a user revokes their sessions", async () => {
  const A = (await t.login("admin@t.test")).accessToken;
  const s = await t.login("member@t.test");
  assert.equal((await t.call("PATCH", `/users/${member._id}`, A, { status: "disabled" })).status, 200);
  assert.equal((await refresh(s.refreshToken)).status, 401);
  await t.call("PATCH", `/users/${member._id}`, A, { status: "active" });
});

test("admins can't demote or disable themselves", async () => {
  const A = (await t.login("admin@t.test")).accessToken;
  assert.equal((await t.call("PATCH", `/users/${admin._id}`, A, { role: "member" })).status, 400);
  assert.equal((await t.call("PATCH", `/users/${admin._id}`, A, { status: "disabled" })).status, 400);
  assert.equal((await t.models.User.findById(admin._id)).role, "admin");
});

test("user search treats regex characters literally", async () => {
  const A = (await t.login("admin@t.test")).accessToken;
  let r = await t.call("GET", `/users?search=${encodeURIComponent("(a+)+$[")}`, A);
  assert.equal(r.status, 200);
  r = await t.call("GET", `/users?search=${encodeURIComponent("member@t.test")}`, A);
  assert.equal(r.body.data.length, 1);
});
