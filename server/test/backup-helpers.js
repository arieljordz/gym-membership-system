// Shared by the backup tests: a small gym with something in every table.
import zlib from "zlib";
import { PASSWORD, setupTestApp } from "./helpers.js";

export { PASSWORD };
export const gzip = (lines) => zlib.gzipSync(lines.map((l) => `${typeof l === "string" ? l : JSON.stringify(l)}\n`).join(""));
export const unzip = (file) => zlib.gunzipSync(file).toString().trimEnd().split("\n").map((l) => JSON.parse(l));

export const setupGym = async (env) => {
  const t = await setupTestApp(env);
  const { default: mongoose } = await import("mongoose");
  const { settings } = await import("../src/services/maintenanceService.js");
  settings.settleMs = 0; // no other servers here
  const { EJSON, Decimal128, Long, Binary } = mongoose.mongo.BSON;
  const db = mongoose.connection.db;

  await t.makeUser("admin", "admin@test.local");
  const staffUser = await t.makeUser("staff", "staff@test.local");
  await t.makeUser("member", "member@test.local");
  const gone = await t.makeUser("member", "gone@test.local");
  const tokens = {};
  for (const who of ["admin", "staff", "member", "gone"]) tokens[who] = (await t.login(`${who}@test.local`)).accessToken;

  const plan = await t.makePlan();
  const bought = await t.activeMembership(tokens.member, tokens.admin, plan);
  await t.activeMembership(tokens.gone, tokens.admin, plan);
  await t.call("POST", "/attendance/scan", tokens.staff, { qr: await t.liveQr(bought.qrPass) });
  await t.call("POST", "/promos", tokens.admin, {
    promoName: "Promo",
    discountPercentage: 10,
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    appliesToPlans: [plan._id],
  });
  // Deleted, while the payments and subscriptions stay: normal in this app.
  await t.call("DELETE", `/users/${gone._id}`, tokens.admin);
  // Types that JSON alone would lose.
  await db.collection("notifications").insertOne({
    user: staffUser._id,
    title: "Types",
    message: "ünï ✓\nline two",
    isRead: false,
    createdAt: new Date("2020-02-29T12:34:56.789Z"),
    meta: {
      decimal: Decimal128.fromString("1234567890.123456789"),
      long: Long.fromString("9007199254740993"),
      binary: new Binary(Buffer.from([0, 255, 10, 13])),
      nothing: null,
    },
  });

  const SIGN_IN_FIELDS = ["refreshSessions", "lastLoginAt", "passwordResetToken", "passwordResetExpires"];
  /** Every table a backup holds, in exact types. Users without what signing in and reset links change. */
  const dump = async (filter = {}) => {
    const result = {};
    for (const name of ["users", "membershipplans", "promotions", "subscriptions", "payments", "attendancelogs", "qrpasses", "notifications", "counters"]) {
      const docs = await db
        .collection(name)
        .find(name === "users" ? filter : {}, { promoteValues: false, sort: { _id: 1 } })
        .toArray();
      for (const d of docs) for (const f of SIGN_IN_FIELDS) delete d[f];
      result[name] = docs.map((d) => EJSON.stringify(d, { relaxed: false }));
    }
    return result;
  };
  const indexes = async (name) =>
    (await db.collection(name).indexes()).map(({ key, unique, sparse }) => JSON.stringify({ key, unique, sparse })).sort();

  const post = (path, token, body, form) =>
    fetch(`${t.root}/api/backup${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, ...(form ? {} : { "Content-Type": "application/json" }) },
      body: form || JSON.stringify(body),
    });
  const formWith = (file, fields = {}) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    if (file) form.append("file", new Blob([file]), "b.jsonl.gz");
    return form;
  };
  const answer = async (r) => ({ status: r.status, body: await r.json() });

  const download = async (token = tokens.admin, password = PASSWORD) => {
    const r = await post("/download", token, { password });
    if (r.status !== 200) return answer(r);
    return { status: 200, headers: r.headers, file: Buffer.from(await r.arrayBuffer()) };
  };
  const check = async (file, token = tokens.admin) => answer(await post("/check", token, null, formWith(file)));
  const startRestore = async (file, { token = tokens.admin, password = PASSWORD, confirm = "RESTORE" } = {}) =>
    answer(await post("/restore", token, null, formWith(file, { password, confirm })));
  const finished = async () => {
    for (let i = 0; i < 300; i += 1) {
      const { body } = await t.call("GET", "/backup/status", tokens.admin);
      if (body.data.state !== "running") return body.data;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("The restore takes too long");
  };
  const restore = async (file, options) => {
    const started = await startRestore(file, options);
    return started.status === 202 ? finished() : started;
  };
  const leftovers = async () =>
    (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => n.startsWith("restore_tmp_"));

  return { ...t, mongoose, db, tokens, plan, bought, dump, indexes, download, check, startRestore, finished, restore, leftovers };
};
