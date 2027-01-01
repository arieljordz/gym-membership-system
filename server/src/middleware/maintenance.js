import { asyncHandler } from "../utils/asyncHandler.js";
import { readState, startChange } from "../services/maintenanceService.js";

const READ_ONLY = ["GET", "HEAD", "OPTIONS"];

// Refuses changes while a backup is being restored, and counts the ones in
// progress so that a restore can wait for them. Every answer says which restore
// the data comes from: when that changes, open devices reload.
export const refuseDuringRestore = asyncHandler(async (req, res, next) => {
  if (req.path === "/health") return next(); // must work without a database

  req.maintenance = await readState();
  res.set("X-Data-Version", req.maintenance.data?.id || "0");

  // The backup page takes the lock itself.
  if (READ_ONLY.includes(req.method) || /^\/backup(\/|$)/i.test(req.path)) return next();

  const finish = await startChange();
  if (res.closed) return finish(); // the visitor left meanwhile
  res.on("close", finish);
  next();
});

export default refuseDuringRestore;
