// Restores a backup: all or nothing.
//
//   1. Everything is loaded into temporary tables beside the real ones.
//   2. A "swap" mark is saved. Until then nothing has changed, and stopping
//      only leaves temporary tables behind.
//   3. Each temporary table takes the place of the real one. If the server
//      stops here, `recover()` finishes it at the next start.
//
// A single transaction would be simpler, but a standalone MongoDB has none, and
// a large restore doesn't fit in one.
import mongoose from "mongoose";
import { ApiError } from "../../utils/ApiError.js";
import env from "../../config/env.js";
import logger from "../../utils/logger.js";
import { collection as maintenance } from "../maintenanceService.js";
import { closeStaleCheckins, expireLapsedSubscriptions, resumeDueFreezes } from "../scheduler.js";
import { RAW } from "./format.js";
import { readBackup } from "./reader.js";
import { AUDIT_LOGS, COUNTERS, PAYMENTS, SUBSCRIPTIONS, TABLES, USERS } from "./tables.js";

const TEMP = "restore_tmp_";
const BATCH = 500;
const NAMESPACE_NOT_FOUND = 26;
const INDEX_EXISTS_DIFFERENTLY = [85, 86];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Named after the restore, so that a slow server can never swap in the tables of
// a later one.
const tempName = (id, name) => `${TEMP}${id}_${name}`;

export const dropTempTables = async (db) => {
  const found = await db.listCollections({}, { nameOnly: true }).toArray();
  for (const { name } of found) if (name.startsWith(TEMP)) await db.collection(name).drop();
};

/** What is wrong, without any of the data: database errors can quote records. */
export const describeError = (e) =>
  e instanceof ApiError ? e.message : [e?.name, e?.code, e?.codeName].filter(Boolean).join(" ") || "Unknown error";

// ----- Checks that need the database -----

// Accounts a restore never touches: today's admins, and whoever was an admin
// when the backup was made (the backup doesn't hold their account).
const keptAccounts = (db, file) => {
  const ids = [...file.adminIds].filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.mongo.ObjectId(id));
  return db
    .collection(USERS)
    .find({ $or: [{ role: "admin" }, { _id: { $in: ids } }] }, RAW)
    .toArray();
};

const checkKeptEmails = (kept, file) => {
  for (const account of kept) {
    const owner = file.ownerOf(USERS, "email", account.email);
    if (owner && owner !== String(account._id)) {
      throw ApiError.badRequest(
        `${account.email} belongs to an account that a restore keeps, but to someone else in the backup. Change that account's email first.`
      );
    }
  }
};

// The old and new data are both there for a moment. Only some databases tell how
// much room is left; on the others a full database stops the loading, which
// changes nothing either.
const checkSpace = async (db, file) => {
  const stats = await db.stats();
  const used = (stats.dataSize || 0) + (stats.indexSize || 0);
  const free = [
    env.databaseLimitMb ? env.databaseLimitMb * 1024 * 1024 - used : Infinity,
    stats.fsTotalSize ? stats.fsTotalSize - stats.fsUsedSize : Infinity,
  ];
  if (file.bytes > Math.min(...free)) {
    throw ApiError.badRequest("The database doesn't have enough free space to restore this backup safely.");
  }
};

/** Record counts now and in the backup, for the admin to compare. */
export const inspectBackup = async (db, filePath) => {
  const file = await readBackup(filePath);
  checkKeptEmails(await keptAccounts(db, file), file);
  await checkSpace(db, file);
  const tables = await Promise.all(
    TABLES.filter((t) => !t.serverOnly).map(async ({ name, label }) => ({
      name,
      label,
      now: await db.collection(name).countDocuments(name === USERS ? { role: { $ne: "admin" } } : {}),
      backup: (file.counts[name] || 0) - (name === USERS ? file.adminsInFile : 0),
    }))
  );
  return { createdAt: file.header.createdAt, tables };
};

// ----- Loading -----

// The same indexes as the real table, plus those the app's models ask for.
const createIndexes = async (db, id, table) => {
  const temp = db.collection(tempName(id, table.name));
  const current = await db
    .collection(table.name)
    .indexes()
    .catch((e) => {
      if (e.code === NAMESPACE_NOT_FOUND) return [];
      throw e;
    });
  // eslint-disable-next-line no-unused-vars
  const specs = current.filter((i) => i.name !== "_id_").map(({ v, ns, key, ...options }) => [key, options]);
  for (const [key, options] of [...specs, ...table.schema.indexes()]) {
    try {
      await temp.createIndex(key, options);
    } catch (e) {
      // The real table has this index with other options: keep it that way.
      if (!INDEX_EXISTS_DIFFERENTLY.includes(e.code)) throw e;
    }
  }
};

// Receipt numbers that were given out after the backup was made must not be
// used again, so the highest number wins.
const keepHigherCounters = async (db, id) => {
  const temp = db.collection(tempName(id, COUNTERS));
  for (const counter of await db.collection(COUNTERS).find({}, RAW).toArray()) {
    const restored = await temp.findOne({ _id: counter._id });
    if (!restored || Number(counter.seq) > restored.seq) await temp.replaceOne({ _id: counter._id }, counter, { upsert: true });
  }
};

// An approval takes several steps. When the backup caught one halfway (payment
// approved, membership not active yet), the payment goes back to the admin.
const resetHalfwayApprovals = async (db, id) => {
  const payments = db.collection(tempName(id, PAYMENTS));
  const halfway = await payments
    .aggregate([
      { $match: { status: "approved", receiptNumber: { $exists: false } } },
      { $lookup: { from: tempName(id, SUBSCRIPTIONS), localField: "subscription", foreignField: "_id", as: "sub" } },
      { $match: { "sub.status": "pending" } },
      { $project: { _id: 1 } },
    ])
    .toArray();
  if (!halfway.length) return;
  await payments.updateMany(
    { _id: { $in: halfway.map((p) => p._id) } },
    { $set: { status: "pending" }, $unset: { reviewedBy: "", reviewedAt: "" } }
  );
};

const load = async ({ db, id, filePath, maxUnzipped, tables, kept, full, total, onProgress }) => {
  const keptIds = new Set(kept.map((u) => String(u._id)));
  const names = new Set(tables.map((t) => t.name));
  const loaded = Object.fromEntries(tables.map((t) => [t.name, 0]));
  for (const table of tables) {
    await db.createCollection(tempName(id, table.name));
    await createIndexes(db, id, table);
  }

  let batch = [];
  let batchTable = null;
  let done = 0;
  const flush = async () => {
    if (!batch.length) return;
    await db.collection(tempName(id, batchTable)).insertMany(batch);
    loaded[batchTable] += batch.length;
    batch = [];
    await onProgress({ stage: "loading", done, total });
  };
  // The file is checked again while it is read, and an error in its last line
  // still stops everything.
  await readBackup(filePath, {
    maxUnzipped,
    onRecord: async (name, record) => {
      done += 1;
      if (!names.has(name)) return;
      if (name === USERS && (keptIds.has(String(record._id)) || (record.role === "admin" && !full))) return;
      if (name !== batchTable || batch.length >= BATCH) {
        await flush();
        batchTable = name;
      }
      batch.push(record);
    },
  });
  await flush();

  for (const table of tables) {
    if ((await db.collection(tempName(id, table.name)).countDocuments({})) !== loaded[table.name]) {
      throw new Error("Not every record was loaded");
    }
  }
};

// ----- Swapping -----

// The hourly jobs would do this soon, but would also email members about things
// that happened long before the restore.
const catchUpQuietly = async () => {
  await resumeDueFreezes({ quiet: true });
  await expireLapsedSubscriptions();
  await closeStaleCheckins();
};

const swapOnce = async (db) => {
  const swap = await maintenance(db).findOne({ _id: "swap" });
  if (!swap) return;
  for (const name of swap.tables) {
    try {
      await db.collection(tempName(swap.id, name)).rename(name, { dropTarget: true });
    } catch (e) {
      if (e.code !== NAMESPACE_NOT_FOUND) throw e; // not found: swapped before
    }
  }
  if (!swap.full) {
    await catchUpQuietly().catch((e) => logger.error("Catching up after the restore failed:", describeError(e)));
    // Sign-in tokens carry whole seconds: wait for the next one, so that every
    // token from before the restore is older than this moment.
    await sleep(1000 - (Date.now() % 1000));
    await maintenance(db).updateOne(
      { _id: "data" },
      { $set: { id: swap.id, signedOutBefore: Math.floor(Date.now() / 1000) } },
      { upsert: true }
    );
    await maintenance(db).updateOne(
      { _id: "restore", id: swap.id },
      { $set: { state: "done", message: "The backup is restored.", finishedAt: new Date() } }
    );
  }
  await maintenance(db).deleteOne({ _id: "lock", token: swap.id });
  await maintenance(db).deleteOne({ _id: "swap", id: swap.id });
};

/** Finishes a restore that is fully loaded. Every step can safely be repeated. */
const finishSwap = async (db, { attempts }) => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await swapOnce(db);
    } catch (e) {
      logger.error("Finishing the restore failed, trying again:", describeError(e));
      if (attempt >= attempts) throw e;
      await sleep(Math.min(attempt, 30) * 1000);
    }
  }
};

/**
 * Replaces the data with the backup. `lock` must be held. With `full` (an empty
 * database, from the command line) admins and the activity log are restored too.
 * Throws when nothing was changed.
 */
export const restoreBackup = async ({ db, filePath, lock, full = false, maxUnzipped, onProgress = async () => {} }) => {
  const id = lock.token;
  try {
    await onProgress({ stage: "checking" });
    const file = await readBackup(filePath, { maxUnzipped });
    await checkSpace(db, file);
    await lock.quiet();
    await dropTempTables(db);

    const tables = TABLES.filter((t) => full || t.name !== AUDIT_LOGS);
    const kept = full ? [] : await keptAccounts(db, file);
    checkKeptEmails(kept, file);
    await load({ db, id, filePath, maxUnzipped, tables, kept, full, total: file.total, onProgress });
    if (kept.length) await db.collection(tempName(id, USERS)).insertMany(kept);
    await keepHigherCounters(db, id);
    await resetHalfwayApprovals(db, id);

    await onProgress({ stage: "finishing" });
    await lock.assertHeld();
    await maintenance(db).insertOne(
      { _id: "swap", id, full, tables: tables.map((t) => t.name) },
      { writeConcern: { w: "majority", j: true } }
    );
  } catch (e) {
    // The mark can be saved even though saving it reported an error. Only without
    // it may the loaded tables go; otherwise the restore must be finished.
    const marked = await maintenance(db).findOne({ _id: "swap", id });
    if (!marked) {
      await dropTempTables(db).catch(() => {}); // else removed at the next start
      throw e;
    }
  }
  // From here on there is only one way: forward.
  await finishSwap(db, { attempts: full ? 10 : Infinity });
};

/**
 * Call at startup, before accepting requests: finishes a restore that was
 * loaded, and cleans up after one that wasn't.
 */
export const recover = async (db = mongoose.connection.db) => {
  const state = maintenance(db);
  if (await state.findOne({ _id: "swap" })) {
    logger.warn("Finishing a restore that was interrupted...");
    await finishSwap(db, { attempts: 10 });
    logger.info("The interrupted restore is finished");
    return;
  }
  const lock = await state.findOne({ _id: "lock", expiresAt: { $gt: new Date() } });
  if (lock) {
    // Another server is restoring, or this one stopped less than a minute ago.
    const wait = lock.expiresAt.getTime() - Date.now() + 1000;
    setTimeout(() => recover(db).catch((e) => logger.error("Cleaning up failed:", describeError(e))), wait).unref();
    return;
  }
  await dropTempTables(db);
  await state.updateOne(
    { _id: "restore", state: "running" },
    { $set: { state: "failed", message: "The server stopped during the restore. Nothing was changed.", finishedAt: new Date() } }
  );
};
