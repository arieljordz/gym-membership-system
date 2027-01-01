// Backup and restore through the API.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { PASSWORD, gzip, setupGym, unzip } from "./backup-helpers.js";

let g;
before(async () => {
  g = await setupGym();
});
after(() => g.close());

const find = (entries, table) => entries.slice(1).filter(([name]) => name === table);

test("the file has a header, every table, and no admins, sessions or one-time links", async () => {
  await g.call("POST", "/auth/forgot-password", null, { email: "member@test.local" });
  const r = await g.download();
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-disposition"), /gym-membership-system-\d{4}-\d\d-\d\d-\d{4}\.jsonl\.gz/);
  assert.equal(Number(r.headers.get("content-length")), r.file.length);

  const entries = unzip(r.file);
  const [header] = entries;
  assert.equal(header.app, "gym-membership-system");
  assert.equal(header.format, 1);
  assert.ok(Date.now() - Date.parse(header.createdAt) < 60_000);
  assert.deepEqual(
    [...new Set(entries.slice(1).map(([name]) => name))],
    ["users", "membershipplans", "promotions", "subscriptions", "payments", "attendancelogs", "qrpasses", "notifications", "counters"]
  );
  const users = find(entries, "users").map(([, u]) => u);
  assert.deepEqual(users.map((u) => u.role).sort(), ["member", "staff"]);
  for (const u of users) {
    for (const f of ["refreshSessions", "passwordResetToken", "emailVerificationToken"]) assert.ok(!(f in u), f);
  }
});

test("only admins with the right password can download or restore", async () => {
  const before = await g.dump();
  const { file } = await g.download();
  for (const who of ["staff", "member"]) {
    assert.equal((await g.download(g.tokens[who])).status, 403);
    assert.equal((await g.check(file, g.tokens[who])).status, 403);
    assert.equal((await g.startRestore(file, { token: g.tokens[who] })).status, 403);
    assert.equal((await g.call("GET", "/backup/status", g.tokens[who])).status, 403);
  }
  assert.equal((await g.call("POST", "/backup/download", null, { password: PASSWORD })).status, 401);
  assert.equal((await g.download(g.tokens.admin, "wrong")).status, 403);
  assert.equal((await g.download(g.tokens.admin, { $ne: "" })).status, 403);
  assert.equal((await g.startRestore(file, { password: "wrong" })).status, 403);
  assert.equal((await g.startRestore(file, { confirm: "restore" })).status, 400);
  assert.deepEqual(await g.dump(), before);
});

test("bad files are refused with a clear reason and change nothing", async () => {
  const { file } = await g.download();
  const lines = unzip(file);
  const [header, ...rest] = lines;
  const edit = (table, change, options = {}) => {
    const copy = structuredClone(lines);
    change(copy.slice(1).find(([name]) => name === table)[1]);
    return gzip([{ ...header, ...options }, ...copy.slice(1)]);
  };
  const withExtra = (entry, table = entry[0]) =>
    gzip([{ ...header, counts: { ...header.counts, [table]: (header.counts[table] || 0) + 1 } }, ...rest, entry]);
  const user = structuredClone(rest.find(([name]) => name === "users")[1]);
  const other = { ...user, _id: { $oid: "0123456789abcdef01234567" } };
  const damaged = Buffer.from(file);
  damaged[Math.floor(damaged.length / 2)] ^= 0xff;

  const cases = {
    "an empty file": [Buffer.alloc(0), /empty/],
    "no lines": [gzip([]), /empty/],
    "not gzip": [Buffer.from("hello"), /not a backup file/],
    "other JSON": [gzip([["users", {}]]), /not a backup file/],
    "damaged": [damaged, /damaged/],
    "damaged at the start": [Buffer.concat([file.subarray(0, 12), Buffer.from([0xff, 0xff, 0xff]), file.subarray(15)]), /damaged/],
    "cut off": [file.subarray(0, file.length - 40), /damaged or incomplete/],
    "missing its last records": [gzip(lines.slice(0, -1)), /damaged or incomplete/],
    "another app": [gzip([{ ...header, app: "shop" }, ...rest]), /another app/],
    "a newer version": [gzip([{ ...header, format: 2 }, ...rest]), /newer version/],
    "an unknown table": [withExtra(["sessions", {}]), /no such table/],
    "an inherited name as table": [withExtra(["constructor", {}]), /no such table/],
    "the same record twice": [withExtra(rest[0]), /twice/],
    "the same email twice": [withExtra(["users", other]), /same "email"/],
    "a broken relation": [edit("payments", (p) => (p.subscription = { $oid: "0123456789abcdef01234567" })), /refer to missing records/],
    "a missing field": [edit("users", (u) => delete u.firstName), /"firstName" is missing/],
    "a wrong type": [edit("payments", (p) => (p.amount = "1000")), /"amount" has the wrong type/],
    "an unknown value": [edit("subscriptions", (s) => (s.status = "free")), /"status" has an unknown value/],
    "an admin account": [edit("users", (u) => (u.role = "admin")), /admin account/],
    "a sign-in session": [edit("users", (u) => (u.refreshSessions = [])), /"refreshSessions" doesn't belong/],
    "a password that isn't hashed": [edit("users", (u) => (u.password = "secret")), /not a password hash/],
    "the activity log": [withExtra(["auditlogs", {}]), /doesn't belong/],
    "a line that isn't a record": [gzip([...lines, "nonsense"]), /Line \d+ is damaged/],
  };
  const before = await g.dump();
  for (const [name, [content, reason]] of Object.entries(cases)) {
    const r = await g.check(content);
    assert.equal(r.status, 400, name);
    assert.match(r.body.message, reason, name);
  }
  // The restore itself checks again, whatever the earlier check said.
  for (const name of ["cut off", "a broken relation", "the same record twice"]) {
    const result = await g.restore(cases[name][0]);
    assert.equal(result.state, "failed", name);
    assert.match(result.message, cases[name][1]);
    assert.match(result.message, /Nothing was changed/);
  }
  assert.deepEqual(await g.dump(), before);
  assert.deepEqual(await g.leftovers(), []);
});

test("files over the size limits are refused", async () => {
  const { limits } = await import("../src/services/backup/format.js");
  const { file } = await g.download();
  const saved = { ...limits };
  try {
    limits.unzippedBytes = 1000;
    assert.match((await g.check(file)).body.message, /too large once unpacked/);
    Object.assign(limits, saved, { lineBytes: 300 });
    assert.match((await g.check(file)).body.message, /line that is too long/);
  } finally {
    Object.assign(limits, saved);
  }
  const r = await g.check(Buffer.alloc(limits.uploadBytes + 1));
  assert.equal(r.status, 413);
  assert.match(r.body.message, /larger than 50 MB/);
});

test("everything comes back exactly, and only the admins are left alone", async () => {
  const notAdmin = { role: { $ne: "admin" } };
  const original = await g.dump(notAdmin);
  const names = Object.keys(original);
  const originalIndexes = await Promise.all(names.map(g.indexes));
  const jobs = await g.models.JobRun.create({ key: "reminder:x", expiresAt: new Date(Date.now() + 1e9) });
  const { file } = await g.download();

  // Change, add and delete, and give out another receipt number.
  await g.call("PATCH", "/users/me", g.tokens.admin, { firstName: "Renamed" });
  await g.call("PATCH", "/users/me", g.tokens.member, { firstName: "Changed" });
  await g.makeUser("member", "new@test.local");
  const newToken = (await g.login("new@test.local")).accessToken;
  await g.activeMembership(newToken, g.tokens.admin, g.plan);
  await g.models.QRPass.deleteMany({});
  await g.models.AttendanceLog.deleteMany({});
  const adminBefore = await g.db.collection("users").findOne({ email: "admin@test.local" });
  const counters = (await g.dump()).counters;
  assert.notDeepEqual(counters, original.counters);

  const checked = await g.check(file);
  assert.equal(checked.status, 200);
  const users = checked.body.data.tables.find((x) => x.name === "users");
  assert.deepEqual([users.now, users.backup], [3, 2]);

  const version = async (token) =>
    (await fetch(`${g.root}/api/users/me`, { headers: { Authorization: `Bearer ${token}` } })).headers.get("x-data-version");
  const versionBefore = await version(g.tokens.admin);
  const memberSession = await g.login("member@test.local");
  const result = await g.restore(file);
  assert.equal(result.state, "done", result.message);

  const restored = await g.dump(notAdmin);
  for (const name of names) {
    // Receipt numbers given out since the backup are never used again.
    assert.deepEqual(restored[name], name === "counters" ? counters : original[name], name);
  }
  assert.deepEqual(await Promise.all(names.map(g.indexes)), originalIndexes);
  assert.deepEqual(await g.leftovers(), []);
  assert.ok(await g.models.JobRun.exists({ _id: jobs._id }));

  // The admin's account is untouched and still signed in; the others are not.
  assert.deepEqual(await g.db.collection("users").findOne({ email: "admin@test.local" }), adminBefore);
  assert.equal((await g.call("GET", "/users/me", g.tokens.admin)).status, 200);
  assert.equal((await g.call("GET", "/users/me", g.tokens.member)).status, 401);
  assert.equal((await g.call("GET", "/users/me", newToken)).status, 401);
  const refreshed = await g.call("POST", "/auth/refresh", null, { refreshToken: memberSession.refreshToken });
  assert.equal(refreshed.status, 401);
  assert.notEqual(await version(g.tokens.admin), versionBefore);

  // People can sign in and use the app, and the QR pass opens the door.
  for (const who of ["member", "staff"]) g.tokens[who] = (await g.login(`${who}@test.local`)).accessToken;
  assert.equal((await g.call("GET", "/subscriptions/membership", g.tokens.member)).status, 200);
  await g.models.AttendanceLog.deleteMany({});
  const scan = await g.call("POST", "/attendance/scan", g.tokens.staff, { qr: await g.liveQr(g.bought.qrPass) });
  assert.equal(scan.body.data.access, true, scan.body.message);
  await g.makeUser("member", "after@test.local");
  const sale = await g.activeMembership((await g.login("after@test.local")).accessToken, g.tokens.admin, g.plan);
  assert.match(sale.payment.receiptNumber, /-000004$/);
});

test("other changes and a second restore are refused during a restore", async () => {
  const { file } = await g.download();
  const { Collection } = g.mongoose.mongo;
  const { insertMany } = Collection.prototype;
  let go;
  const waiting = new Promise((resolve) => (go = resolve));
  Collection.prototype.insertMany = async function (...args) {
    await waiting;
    return insertMany.apply(this, args);
  };
  const { duringChange } = await import("../src/services/maintenanceService.js");
  try {
    assert.equal((await g.startRestore(file)).status, 202);
    const busy = /A backup is being restored\. Try again in a minute\./;
    const refused = [
      await g.call("PATCH", "/users/me", g.tokens.member, { firstName: "X" }),
      await g.call("POST", "/auth/login", null, { email: "member@test.local", password: PASSWORD }),
      await g.startRestore(file),
      await g.download(),
    ];
    for (const r of refused) {
      assert.equal(r.status, 503);
      assert.match(r.body.message, busy);
    }
    await assert.rejects(duringChange(() => assert.fail("must not run")), busy); // the hourly jobs
    assert.equal((await g.call("GET", "/users/me", g.tokens.member)).status, 200); // looking is fine
  } finally {
    go();
    Collection.prototype.insertMany = insertMany;
  }
  assert.equal((await g.finished()).state, "done");
  g.tokens.member = (await g.login("member@test.local")).accessToken;
  assert.equal((await g.call("PATCH", "/users/me", g.tokens.member, { firstName: "Y" })).status, 200);
});

test("a restore waits for changes that already started", async () => {
  const { duringChange, takeLock } = await import("../src/services/maintenanceService.js");
  let finish;
  const change = duringChange(() => new Promise((resolve) => (finish = resolve)));
  while (!finish) await new Promise((resolve) => setTimeout(resolve, 5));
  const lock = await takeLock("restore");
  let quiet = false;
  const wait = lock.quiet().then(() => (quiet = true));
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(quiet, false);
  finish();
  await Promise.all([change, wait]);
  await lock.release();
});

test("an approval that the backup caught halfway goes back to the admin", async () => {
  const { file } = await g.download();
  const lines = unzip(file);
  const payment = lines.slice(1).find(([name]) => name === "payments")[1];
  delete payment.receiptNumber;
  lines.slice(1).find(([name, s]) => name === "subscriptions" && s._id.$oid === payment.subscription.$oid)[1].status = "pending";
  assert.equal((await g.restore(gzip(lines))).state, "done");
  const saved = await g.models.Payment.findById(payment._id.$oid);
  assert.equal(saved.status, "pending");
  assert.equal(saved.reviewedBy, undefined);
});

test("a backup email that now belongs to an admin is refused", async () => {
  const { file } = await g.download();
  await g.db.collection("users").updateOne({ email: "member@test.local" }, { $set: { email: "moved@test.local" } });
  const extra = await g.makeUser("admin", "member@test.local");
  assert.match((await g.check(file)).body.message, /restore keeps/);
  await g.models.User.deleteOne({ _id: extra._id });
  assert.equal((await g.check(file)).status, 200);
});

// Last: it uses up the tries.
test("wrong passwords share the sign-in page's limit", async () => {
  let status;
  for (let i = 0; i < 51 && status !== 429; i += 1) {
    const r = await g.call("POST", "/backup/download", g.tokens.admin, { password: "wrong" });
    status = r.status;
  }
  assert.equal(status, 429);
  assert.equal((await g.call("POST", "/auth/login", null, { email: "a@test.local", password: "x" })).status, 429);
});
