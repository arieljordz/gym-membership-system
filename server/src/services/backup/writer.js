// Writes a backup file. The file is finished and checked before anyone gets it.
import fs from "fs";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import zlib from "zlib";
import { ApiError } from "../../utils/ApiError.js";
import { readState, busyError, takeLock } from "../maintenanceService.js";
import { APP_NAME, RAW, format, limits, toLine } from "./format.js";
import { createChecker } from "./checker.js";
import { TABLES, USERS } from "./tables.js";

const SNAPSHOT_UNAVAILABLE = 246; // right after a restore swapped the tables
const LINES_PER_CHUNK = 200;

// MongoDB can show one moment in time to a series of reads from version 5 on,
// but only on a replica set (Atlas always is one).
const supportsSnapshots = async (db) => {
  const hello = await db.admin().command({ hello: 1 });
  return Boolean(hello.setName || hello.msg === "isdbgrid") && hello.maxWireVersion >= 13;
};

const filterFor = (table, kind) => (table.name === USERS && kind !== "server" ? { role: { $ne: "admin" } } : {});

const writeFile = async ({ db, filePath, kind, session }) => {
  const tables = TABLES.filter((t) => kind === "server" || !t.serverOnly);
  const read = (table) =>
    db.collection(table.name).find(filterFor(table, kind), {
      ...RAW,
      session,
      sort: { _id: 1 },
      projection: table.leaveOut.length ? Object.fromEntries(table.leaveOut.map((f) => [f, 0])) : undefined,
    });

  // First pass: make sure that everything can be restored, and collect what
  // the header needs.
  const createdAt = new Date().toISOString();
  const admins =
    kind === "server"
      ? []
      : (await db.collection(USERS).find({ role: "admin" }, { session, projection: { _id: 1 } }).toArray()).map((u) => String(u._id));
  const checker = createChecker({ kind, admins });
  for (const table of tables) {
    for await (const record of read(table)) checker.add(table.name, record, `Record ${record._id}`);
  }
  const header = {
    app: APP_NAME,
    format: format.version,
    createdAt,
    kind,
    admins,
    counts: checker.counts,
    // Members, plans and promotions that were deleted while their payments and
    // subscriptions stayed.
    missing: checker.missing(),
  };

  async function* lines() {
    let chunk = [`${JSON.stringify(header)}\n`];
    for (const table of tables) {
      let count = 0;
      for await (const record of read(table)) {
        const line = toLine([table.name, record]);
        if (Buffer.byteLength(line) > limits.lineBytes) {
          throw new ApiError(500, `Record ${record._id} (${table.label}) is too large for a backup.`);
        }
        count += 1;
        chunk.push(line);
        if (chunk.length >= LINES_PER_CHUNK) {
          yield chunk.join("");
          chunk = [];
        }
      }
      if (count !== (header.counts[table.name] || 0)) {
        throw new ApiError(503, "The data changed while the backup was being made. Try again.");
      }
    }
    if (chunk.length) yield chunk.join("");
  }
  await pipeline(Readable.from(lines()), zlib.createGzip(), fs.createWriteStream(filePath, { flags: "wx", mode: 0o600 }));
  return header;
};

const withSnapshot = async ({ db, client, ...options }) => {
  for (let attempt = 1; ; attempt += 1) {
    const session = client.startSession({ snapshot: true });
    try {
      return await writeFile({ db, session, ...options });
    } catch (e) {
      fs.rmSync(options.filePath, { force: true });
      if (e?.code !== SNAPSHOT_UNAVAILABLE || attempt === 5) throw e;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    } finally {
      await session.endSession();
    }
  }
};

/**
 * Writes everything to `filePath`, which must not exist yet, as it was at one
 * moment. Databases without snapshots get a short pause in changes instead.
 * Returns the file's header.
 */
export const createBackup = async ({ client, db, filePath, kind }) => {
  const state = await readState(db);
  if (state.busy) throw busyError(state.busy);
  try {
    if (await supportsSnapshots(db)) return await withSnapshot({ client, db, filePath, kind });
    const lock = await takeLock("backup", db);
    try {
      await lock.quiet();
      const header = await writeFile({ db, filePath, kind });
      await lock.assertHeld();
      return header;
    } finally {
      await lock.release();
    }
  } catch (e) {
    fs.rmSync(filePath, { force: true });
    // A record the app itself would refuse: say so, rather than make a backup
    // that can't be restored.
    if (e instanceof ApiError && e.statusCode === 400) {
      throw new ApiError(500, `The backup can't be made, because some data is damaged. ${e.message}`);
    }
    throw e;
  }
};
