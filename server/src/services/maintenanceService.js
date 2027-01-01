// Keeps everyone else from changing data while a backup is being restored. The
// lock is in the database, so it also holds when several servers are running.
//
// The `maintenance` collection has at most four documents:
//   lock     who is busy; expires by itself when that server stops
//   swap     a restore is fully loaded and must be finished (see restore.js)
//   restore  progress and result of the latest restore, for the admin page
//   data     changes with every restore, so devices know they must reload
import crypto from "crypto";
import mongoose from "mongoose";
import { ApiError } from "../utils/ApiError.js";

export const MAINTENANCE = "maintenance";

export const settings = {
  lockMs: 60_000,
  renewMs: 10_000,
  // How long changes that already started may take to finish.
  drainMs: 30_000,
  // Extra wait for changes that started on another server.
  settleMs: 3_000,
};

const MESSAGES = {
  restore: "A backup is being restored. Try again in a minute.",
  backup: "A backup is being made. Try again in a minute.",
};
export const busyError = (kind) => new ApiError(503, MESSAGES[kind] || MESSAGES.restore);

export const collection = (db = mongoose.connection.db) => db.collection(MAINTENANCE);

/** { busy: null | "restore" | "backup", data: { id, signedOutBefore } | null } */
export const readState = async (db = mongoose.connection.db) => {
  if (!db) return { busy: null, data: null }; // not connected: nothing can change either
  const docs = await collection(db).find({}).toArray();
  const byId = Object.fromEntries(docs.map((d) => [d._id, d]));
  const locked = byId.lock && byId.lock.expiresAt > new Date();
  return {
    busy: byId.swap ? "restore" : locked ? byId.lock.kind : null,
    data: byId.data || null,
    restore: byId.restore || null,
  };
};

// ----- Changes in progress on this server -----

let changes = 0;

/** Marks a change as started. Returns the function that marks it as finished. */
export const startChange = async () => {
  changes += 1; // before looking at the lock, so a restore that takes it waits for us
  let finished = false;
  const finish = () => {
    if (!finished) changes -= 1;
    finished = true;
  };
  try {
    const state = await readState();
    if (state.busy) throw busyError(state.busy);
  } catch (e) {
    finish();
    throw e;
  }
  return finish;
};

/** Runs work that changes data outside a normal request, such as the hourly jobs. */
export const duringChange = async (fn) => {
  const finish = await startChange();
  try {
    return await fn();
  } finally {
    finish();
  }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const waitForChanges = async () => {
  const deadline = Date.now() + settings.drainMs;
  while (changes > 0) {
    if (Date.now() > deadline) throw new ApiError(503, "Other changes are still being saved. Try again in a minute.");
    await sleep(50);
  }
  await sleep(settings.settleMs);
};

// ----- The lock -----

/**
 * Takes the lock, or throws when someone else has it. The lock is renewed until
 * `release()`. `assertHeld()` throws when it was lost, for example because this
 * server hung for a minute. `quiet()` waits until running changes are finished.
 */
export const takeLock = async (kind, db = mongoose.connection.db) => {
  const token = crypto.randomUUID();
  const expiresAt = () => new Date(Date.now() + settings.lockMs);
  const locks = collection(db);

  const state = await readState(db);
  if (state.busy) throw busyError(state.busy);
  try {
    await locks.updateOne(
      { _id: "lock", expiresAt: { $lte: new Date() } },
      { $set: { kind, token, expiresAt: expiresAt() } },
      { upsert: true }
    );
  } catch (e) {
    if (e?.code === 11000) throw busyError((await readState(db)).busy || kind);
    throw e;
  }

  const renew = async () => {
    const r = await locks.updateOne({ _id: "lock", token }, { $set: { expiresAt: expiresAt() } });
    if (r.matchedCount === 0) throw new ApiError(503, "The server was interrupted.");
  };
  const timer = setInterval(() => renew().catch(() => {}), settings.renewMs);
  timer.unref();

  return {
    token,
    quiet: waitForChanges,
    assertHeld: renew,
    release: async () => {
      clearInterval(timer);
      await locks.deleteOne({ _id: "lock", token });
    },
  };
};
