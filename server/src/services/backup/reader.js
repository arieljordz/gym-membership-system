// Reads a backup file line by line and checks all of it. Nothing in the file is
// trusted: every size is limited and every record is checked before it is used.
import fs from "fs";
import zlib from "zlib";
import { ApiError } from "../../utils/ApiError.js";
import { APP_NAME, format, fromLine, limits } from "./format.js";
import { createChecker } from "./checker.js";
import { tableByName } from "./tables.js";

const DAMAGED = "The file is damaged or incomplete. Use another copy of the backup.";
const NOT_A_BACKUP = "This is not a backup file of this app.";

const isPlainObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

async function* readLines(filePath, maxUnzipped) {
  const source = fs.createReadStream(filePath);
  const unzip = zlib.createGunzip();
  source.on("error", (e) => unzip.destroy(e));
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const decode = (bytes) => {
    try {
      return decoder.decode(bytes);
    } catch {
      throw ApiError.badRequest(DAMAGED);
    }
  };

  let total = 0;
  let parts = [];
  let length = 0;
  try {
    for await (const chunk of source.pipe(unzip)) {
      total += chunk.length;
      if (total > maxUnzipped) throw ApiError.badRequest("The file is too large once unpacked.");
      let from = 0;
      while (from < chunk.length) {
        const end = chunk.indexOf(10, from);
        const part = chunk.subarray(from, end === -1 ? chunk.length : end);
        length += part.length;
        if (length > limits.lineBytes) throw ApiError.badRequest("The file has a line that is too long.");
        parts.push(part);
        if (end === -1) break;
        yield decode(parts.length === 1 ? parts[0] : Buffer.concat(parts));
        parts = [];
        length = 0;
        from = end + 1;
      }
    }
  } catch (e) {
    if (e instanceof ApiError || !String(e.code).startsWith("Z_")) throw e;
    throw ApiError.badRequest(e.message === "incorrect header check" ? NOT_A_BACKUP : DAMAGED);
  } finally {
    source.destroy();
    unzip.destroy();
  }
  // Every line, also the last one, ends with a line break.
  if (length) throw ApiError.badRequest(DAMAGED);
}

const parseHeader = (text) => {
  let header;
  try {
    header = JSON.parse(text);
  } catch {
    throw ApiError.badRequest(NOT_A_BACKUP);
  }
  if (!isPlainObject(header) || typeof header.app !== "string") throw ApiError.badRequest(NOT_A_BACKUP);
  if (header.app !== APP_NAME) throw ApiError.badRequest("This backup was made by another app.");
  if (!Number.isInteger(header.format) || header.format < 1) throw ApiError.badRequest(DAMAGED);
  if (header.format > format.version) {
    throw ApiError.badRequest("This backup was made by a newer version of the app. Update the app first.");
  }
  const isIdList = (v) => Array.isArray(v) && v.every((id) => typeof id === "string");
  const complete =
    typeof header.createdAt === "string" &&
    !Number.isNaN(Date.parse(header.createdAt)) &&
    ["download", "server"].includes(header.kind) &&
    isIdList(header.admins) &&
    isPlainObject(header.counts) &&
    isPlainObject(header.missing) &&
    Object.values(header.missing).every(isIdList);
  if (!complete) throw ApiError.badRequest(DAMAGED);
  return header;
};

// Fields that didn't exist yet when an older backup was made. Only fixed
// defaults: "now" would be a wrong date for an old record.
const fillMissing = (table, record) => {
  for (const [name, type] of Object.entries(table.schema.paths)) {
    if (name in record || name === "_id" || table.leaveOut.includes(name)) continue;
    if (type.instance === "Array") record[name] = [];
    else if (type.defaultValue !== undefined && typeof type.defaultValue !== "function") record[name] = type.defaultValue;
  }
  return record;
};

const upgrade = (tableName, record, from) => {
  const table = tableByName.get(tableName);
  if (from === format.version || !table || !isPlainObject(record)) return record;
  let result = record;
  for (let v = from; v < format.version; v += 1) result = format.upgrades[v]?.(tableName, result) ?? result;
  return fillMissing(table, result);
};

/**
 * Checks the whole file. `onRecord(tableName, record)` gets each record that
 * passed, but the file as a whole is only good once this resolves, with
 * { header, counts, total, bytes, adminIds, adminsInFile, ownerOf }.
 */
export const readBackup = async (filePath, { onRecord, maxUnzipped = limits.unzippedBytes } = {}) => {
  if ((await fs.promises.stat(filePath)).size === 0) throw ApiError.badRequest("The file is empty.");

  let header;
  let checker;
  let lineNumber = 0;
  let total = 0;
  let bytes = 0;
  for await (const text of readLines(filePath, maxUnzipped)) {
    lineNumber += 1;
    bytes += text.length;
    if (!header) {
      header = parseHeader(text);
      checker = createChecker(header);
      continue;
    }
    let entry;
    try {
      entry = fromLine(text);
    } catch {
      entry = null;
    }
    if (!Array.isArray(entry) || entry.length !== 2) throw ApiError.badRequest(`Line ${lineNumber} is damaged.`);
    const [tableName] = entry;
    const record = upgrade(tableName, entry[1], header.format);
    checker.add(tableName, record, `Line ${lineNumber}`);
    total += 1;
    if (onRecord) await onRecord(tableName, record);
  }
  if (!header) throw ApiError.badRequest("The file is empty.");

  const { counts, adminIds, ownerOf } = checker;
  for (const name of new Set([...Object.keys(header.counts), ...Object.keys(counts)])) {
    if ((header.counts[name] || 0) !== (counts[name] || 0)) throw ApiError.badRequest(DAMAGED);
  }
  // Records of deleted members, plans and promotions are normal in this app. The
  // header lists them; any other link that leads nowhere means a broken file.
  for (const [name, gone] of Object.entries(checker.missing())) {
    const known = new Set(header.missing[name]);
    if (gone.some((id) => !known.has(id))) {
      throw ApiError.badRequest(`Some records in the file refer to missing records (${tableByName.get(name).label}).`);
    }
  }
  return { header, counts, total, bytes, adminIds, adminsInFile: adminIds.size - new Set(header.admins).size, ownerOf };
};
