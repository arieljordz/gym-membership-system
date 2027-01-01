import fs from "fs";
import mongoose from "mongoose";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import logger from "../utils/logger.js";
import User from "../models/User.js";
import { recordAudit } from "../middleware/audit.js";
import { tempBackupPath } from "../middleware/uploadBackup.js";
import { collection, takeLock } from "../services/maintenanceService.js";
import { backupFileName } from "../services/backup/format.js";
import { createBackup } from "../services/backup/writer.js";
import { describeError, inspectBackup, restoreBackup } from "../services/backup/restore.js";

const PROGRESS_MS = 500;

const confirmPassword = async (req) => {
  const { password } = req.body || {};
  const user = await User.findById(req.user._id).select("+password");
  // Not a 401: the client would take that for an expired sign-in.
  if (typeof password !== "string" || !(await user.comparePassword(password))) {
    throw ApiError.forbidden("The password is incorrect");
  }
};

// Errors from the database can quote the data, so only their kind is logged.
const safely = async (what, fn) => {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError) throw e;
    logger.error(`${what} failed:`, describeError(e));
    throw new ApiError(500, `${what} failed. Nothing was changed. Try again.`);
  }
};

const removeFile = (filePath) => fs.promises.rm(filePath, { force: true }).catch(() => {});

// POST /backup/download  { password }
export const downloadBackup = asyncHandler(async (req, res) => {
  await confirmPassword(req);
  const filePath = tempBackupPath();
  try {
    await safely("Making the backup", () =>
      createBackup({ client: mongoose.connection.getClient(), db: mongoose.connection.db, filePath, kind: "download" })
    );
    await recordAudit({ action: "download_backup", entity: "Backup", req });
    // The size is sent first, so a download that breaks off can't look complete.
    await new Promise((resolve) => {
      res.set({ "Content-Type": "application/gzip", "Cache-Control": "no-store" });
      res.download(filePath, backupFileName(), (e) => {
        if (e && !res.headersSent) res.status(500).json({ success: false, message: "The download failed. Try again." });
        resolve();
      });
    });
  } finally {
    await removeFile(filePath);
  }
});

// POST /backup/check  (multipart: file) — changes nothing
export const checkBackup = asyncHandler(async (req, res) => {
  try {
    const data = await safely("Checking the file", () => inspectBackup(mongoose.connection.db, req.file.path));
    sendSuccess(res, { data });
  } finally {
    await removeFile(req.file.path);
  }
});

const runRestore = async ({ req, lock, filePath }) => {
  const status = { _id: "restore", id: lock.token };
  let savedAt = 0;
  const onProgress = async (progress) => {
    if (progress.stage === "loading" && Date.now() - savedAt < PROGRESS_MS) return;
    savedAt = Date.now();
    await collection().updateOne(status, { $set: progress });
  };
  try {
    await restoreBackup({ db: mongoose.connection.db, filePath, lock, onProgress });
    await recordAudit({ action: "restore_backup", entity: "Backup", req });
    logger.info("A backup was restored");
  } catch (e) {
    const message = e instanceof ApiError ? e.message : "The restore failed.";
    logger.error("Restoring a backup failed:", describeError(e));
    await collection()
      .updateOne(status, { $set: { state: "failed", message: `${message} Nothing was changed.`, finishedAt: new Date() } })
      .catch(() => {});
    await recordAudit({ action: "restore_backup_failed", entity: "Backup", req });
  } finally {
    await lock.release().catch(() => {}); // else it expires within a minute
    await removeFile(filePath);
  }
};

// POST /backup/restore  (multipart: password, confirm: "RESTORE", file)
// Answers as soon as the restore has started: GET /backup/status tells the rest.
// Hosts cut off requests that stay silent for too long.
export const startRestore = asyncHandler(async (req, res) => {
  const filePath = req.file.path;
  let lock;
  try {
    await confirmPassword(req);
    if (req.body.confirm !== "RESTORE") throw ApiError.badRequest("Type RESTORE to confirm");
    lock = await takeLock("restore");
    await collection().replaceOne(
      { _id: "restore" },
      { id: lock.token, state: "running", stage: "checking", startedAt: new Date() },
      { upsert: true }
    );
  } catch (e) {
    await lock?.release();
    await removeFile(filePath);
    throw e;
  }
  runRestore({ req, lock, filePath });
  sendSuccess(res, { statusCode: 202, message: "The restore has started", data: { id: lock.token } });
});

// GET /backup/status — the latest restore, or null
export const getStatus = asyncHandler(async (req, res) => {
  const { restore, busy } = req.maintenance;
  res.set("Cache-Control", "no-store");
  if (!restore) return sendSuccess(res, { data: null });
  const { id, state, stage, done, total, message, finishedAt } = restore;
  const stopped = state === "running" && busy !== "restore";
  sendSuccess(res, {
    data: stopped
      ? { id, state: "failed", message: "The server stopped during the restore. Nothing was changed." }
      : // Only finished once changes are allowed again, a moment later.
        { id, state: busy === "restore" ? "running" : state, stage, done, total, message, finishedAt },
  });
});
