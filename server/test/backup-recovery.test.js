// Backup and restore when things go wrong, older backups, and the commands.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { PASSWORD, gzip, setupGym, unzip } from "./backup-helpers.js";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let g, folder, newDb;

before(async () => {
  g = await setupGym();
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "gym-backup-test-"));
  newDb = `${g.db.databaseName}_new`;
});
after(async () => {
  await g.mongoose.connection.getClient().db(newDb).dropDatabase();
  fs.rmSync(folder, { recursive: true, force: true });
  await g.close();
});

const run = (args) =>
  new Promise((resolve) => {
    const env = { ...process.env, INIT_CWD: folder, BACKUP_DIR: path.join(folder, "backups") };
    const child = execFile(process.execPath, args, { cwd: serverDir, env, timeout: 60_000 }, (_error, stdout, stderr) =>
      resolve({ status: child.exitCode, stdout, stderr })
    );
  });

test("a failure while loading changes nothing", async () => {
  const { file } = await g.download();
  await g.call("PATCH", "/users/me", g.tokens.member, { firstName: "Kept" });
  const before = await g.dump();
  const { Collection } = g.mongoose.mongo;
  const { insertMany } = Collection.prototype;
  let calls = 0;
  Collection.prototype.insertMany = function (...args) {
    calls += 1;
    if (calls === 4) throw Object.assign(new Error("secret data"), { name: "MongoServerError", code: 8000 });
    return insertMany.apply(this, args);
  };
  let result;
  try {
    result = await g.restore(file);
  } finally {
    Collection.prototype.insertMany = insertMany;
  }
  assert.equal(result.state, "failed");
  assert.equal(result.message, "The restore failed. Nothing was changed.");
  assert.deepEqual(await g.dump(), before);
  assert.deepEqual(await g.leftovers(), []);
  assert.equal((await g.call("PATCH", "/users/me", g.tokens.member, { firstName: "Member" })).status, 200);
});

test("an older backup gets its missing fields and data updates", async () => {
  const { format } = await import("../src/services/backup/format.js");
  const { file } = await g.download();
  const lines = unzip(file);
  for (const [name, record] of lines.slice(1)) {
    if (name === "payments") delete record.source;
    if (name === "membershipplans") record.title = record.name;
    if (name === "membershipplans") delete record.name;
  }
  const expected = await g.dump({ role: { $ne: "admin" } });
  const saved = { ...format };
  Object.assign(format, {
    version: 2,
    upgrades: {
      1: (table, record) => {
        if (table !== "membershipplans") return record;
        const { title, ...rest } = record;
        return { ...rest, name: title };
      },
    },
  });
  try {
    const result = await g.restore(gzip(lines));
    assert.equal(result.state, "done", result.message);
  } finally {
    Object.assign(format, saved);
  }
  const sorted = (dump) => JSON.stringify(Object.values(dump).map((rows) => rows.map((r) => Object.entries(JSON.parse(r)).sort())));
  const actual = await g.dump({ role: { $ne: "admin" } });
  for (const t of ["payments", "membershipplans"]) {
    assert.equal(sorted({ x: actual[t] }), sorted({ x: expected[t] }), t);
  }
  g.tokens.member = (await g.login("member@test.local")).accessToken;
});

// Restores in its own process, which dies at the given moment.
const crashingRestore = (file, method, afterCalls) =>
  run([
    "--input-type=module",
    "-e",
    `
    const { default: mongoose } = await import("mongoose");
    await mongoose.connect(process.env.MONGODB_URI, { autoIndex: false, autoCreate: false });
    const { settings, takeLock } = await import("./src/services/maintenanceService.js");
    settings.settleMs = 0;
    settings.lockMs = 1; // as if the server stopped more than a minute ago
    settings.renewMs = 1e9;
    const { restoreBackup } = await import("./src/services/backup/restore.js");
    const proto = mongoose.mongo.Collection.prototype;
    const original = proto.${method};
    let calls = 0;
    proto.${method} = async function (...args) {
      if (calls++ === ${afterCalls}) process.exit(7);
      return original.apply(this, args);
    };
    const lock = await takeLock("restore");
    await restoreBackup({ db: mongoose.connection.db, filePath: ${JSON.stringify(file)}, lock });
    `,
  ]);

test("a server that stops while loading cleans up at the next start", async () => {
  const { recover } = await import("../src/services/backup/restore.js");
  const filePath = path.join(folder, "load.jsonl.gz");
  fs.writeFileSync(filePath, (await g.download()).file);
  const before = await g.dump();
  const r = await crashingRestore(filePath, "insertMany", 3);
  assert.equal(r.status, 7, r.stderr);
  assert.ok((await g.leftovers()).length > 0);
  await recover();
  assert.deepEqual(await g.leftovers(), []);
  assert.deepEqual(await g.dump(), before);
});

test("a server that stops in the middle of the swap finishes it at the next start", async () => {
  const { recover } = await import("../src/services/backup/restore.js");
  const filePath = path.join(folder, "swap.jsonl.gz");
  const original = await g.dump();
  fs.writeFileSync(filePath, (await g.download()).file);
  await g.models.Notification.deleteMany({});
  await g.models.AttendanceLog.deleteMany({});
  await g.call("PATCH", "/users/me", g.tokens.member, { firstName: "Changed" });

  const r = await crashingRestore(filePath, "rename", 2);
  assert.equal(r.status, 7, r.stderr);
  assert.equal((await g.leftovers()).length, 7); // two of the nine are swapped
  const refused = await g.call("PATCH", "/users/me", g.tokens.admin, { firstName: "X" });
  assert.equal(refused.status, 503);

  await recover();
  assert.deepEqual(await g.dump(), original);
  assert.deepEqual(await g.leftovers(), []);
  assert.equal((await g.call("GET", "/users/me", g.tokens.member)).status, 401);
  assert.equal((await g.call("GET", "/users/me", g.tokens.admin)).status, 200);
  g.tokens.member = (await g.login("member@test.local")).accessToken;
});

test("the commands save everything and restore it into an empty database only", async () => {
  const r = await run(["src/scripts/backup.js"]);
  assert.equal(r.status, 0, r.stderr);
  const saved = fs.readdirSync(path.join(folder, "backups"));
  assert.equal(saved.length, 1);
  assert.match(saved[0], /^gym-membership-system-\d{4}-\d\d-\d\d-\d{4}\.jsonl\.gz$/);
  const file = path.join("backups", saved[0]); // relative to where the command was typed
  const entries = unzip(fs.readFileSync(path.join(folder, file)));
  assert.ok(entries.slice(1).some(([name, u]) => name === "users" && u.role === "admin"));
  assert.ok(entries.slice(1).some(([name]) => name === "auditlogs"));

  const full = await run(["src/scripts/restore.js", file, g.db.databaseName]);
  assert.equal(full.status, 1);
  assert.match(full.stderr, /is not empty/);

  const before = await g.dump();
  const restored = await run(["src/scripts/restore.js", file, newDb]);
  assert.equal(restored.status, 0, restored.stderr);
  assert.deepEqual(await g.dump(), before);
  const copy = g.mongoose.connection.getClient().db(newDb);
  const names = (await copy.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).sort();
  assert.deepEqual(names, [...new Set([...Object.keys(before), "auditlogs"])].sort());
  for (const name of names) {
    const raw = (db) => db.collection(name).find({}, { promoteValues: false, sort: { _id: 1 }, projection: { refreshSessions: 0 } }).toArray();
    assert.deepEqual(await raw(copy), await raw(g.db), name);
  }

  // Everyone can sign in there, the admin included.
  const admin = await copy.collection("users").findOne({ role: "admin" });
  const { default: bcrypt } = await import("bcryptjs");
  assert.ok(await bcrypt.compare(PASSWORD, admin.password));
});

test("the admin page accepts a file of the backup command, without touching admins", async () => {
  const [name] = fs.readdirSync(path.join(folder, "backups"));
  const admin = await g.db.collection("users").findOne({ role: "admin" });
  const result = await g.restore(fs.readFileSync(path.join(folder, "backups", name)));
  assert.equal(result.state, "done", result.message);
  assert.deepEqual(await g.db.collection("users").findOne({ role: "admin" }), admin);
});
