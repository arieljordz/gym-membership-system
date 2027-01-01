// The backup file: gzipped JSON Lines. The first line is a header, every other
// line is [tableName, record]. Values are written as canonical Extended JSON,
// which keeps the exact database types (dates, ids, decimals, long integers,
// binary data), so a record comes back identical.
import mongoose from "mongoose";

const { EJSON } = mongoose.mongo.BSON;

export const APP_NAME = "gym-membership-system";
const MB = 1024 * 1024;

export const format = {
  // Raise this when the models change, so that older backups get their missing
  // fields filled in. If that isn't enough, add a step to `upgrades`.
  version: 1,
  // { [version]: (tableName, record) => record } turns a record of that version
  // into one of the next version.
  upgrades: {},
};

export const limits = {
  uploadBytes: 50 * MB,
  lineBytes: 8 * MB,
  unzippedBytes: 400 * MB,
};

// Reads values in their exact database types instead of plain JavaScript ones.
export const RAW = { promoteValues: false, bsonRegExp: true };

export const toLine = (value) => `${EJSON.stringify(value, { relaxed: false })}\n`;
export const fromLine = (text) => EJSON.parse(text, { relaxed: false });

const pad = (n) => String(n).padStart(2, "0");

/** <app-name>-YYYY-MM-DD-HHmm.jsonl.gz in local time. */
export const backupFileName = (d = new Date()) => {
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${APP_NAME}-${day}-${pad(d.getHours())}${pad(d.getMinutes())}.jsonl.gz`;
};
