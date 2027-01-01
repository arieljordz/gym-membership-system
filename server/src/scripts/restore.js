// npm run restore -- <file> <new database> — restores a backup into an empty
// database, for recovery after losing everything. <new database> is a name on
// the server in MONGODB_URI, or a full mongodb:// address.
import path from "path";
import mongoose from "mongoose";
import env from "../config/env.js";
import { MAINTENANCE, takeLock } from "../services/maintenanceService.js";
import { readBackup } from "../services/backup/reader.js";
import { describeError, restoreBackup } from "../services/backup/restore.js";

// npm changes the folder: read the path from where the command was typed.
const fromHere = (file) => path.resolve(process.env.INIT_CWD || process.cwd(), file);

const run = async () => {
  const [file, target] = process.argv.slice(2);
  if (!file || !target) throw new Error("Usage: npm run restore -- <file> <new database>");
  const isAddress = /^mongodb(\+srv)?:\/\//.test(target);
  if (!isAddress && !/^[\w-]{1,38}$/.test(target)) throw new Error("The database name can only have letters, digits, - and _");
  if (isAddress && !/^mongodb(\+srv)?:\/\/[^/]+\/[^/?]+/.test(target)) {
    throw new Error("The address must include the name of the new database");
  }

  const client = await new mongoose.mongo.MongoClient(isAddress ? target : env.mongoUri, {
    serverSelectionTimeoutMS: 10000,
  }).connect();
  try {
    const db = isAddress ? client.db() : client.db(target);
    if (["admin", "local", "config"].includes(db.databaseName)) throw new Error("This name is used by MongoDB itself");
    if ((await db.listCollections({}, { nameOnly: true }).toArray()).length) {
      throw new Error(`The database "${db.databaseName}" is not empty. Choose a new name: this command never replaces data.`);
    }

    const filePath = fromHere(file);
    // Your own file on your own computer: no limit on the unpacked size.
    const { header, counts, adminsInFile } = await readBackup(filePath, { maxUnzipped: Infinity });
    console.log(`Restoring the backup of ${new Date(header.createdAt).toLocaleString()} into "${db.databaseName}"...`);

    const lock = await takeLock("restore", db);
    try {
      await restoreBackup({ db, filePath, lock, full: true, maxUnzipped: Infinity });
    } catch (e) {
      // After a failure before the swap only our own notes are left.
      if (!(await db.collection(MAINTENANCE).findOne({ _id: "swap" }))) await db.collection(MAINTENANCE).drop();
      throw e;
    } finally {
      await lock.release();
    }
    await db.collection(MAINTENANCE).drop();
    console.table(counts);
    console.log("Done. To use it, set MONGODB_URI to this database and restart the app.");
    if (!adminsInFile) {
      console.warn('This file has no admin login, because it was downloaded from the admin page. Only "npm run backup" includes it.');
    }
  } finally {
    await client.close();
  }
};

run().then(
  () => process.exit(0),
  (e) => {
    console.error("Restore failed:", e.name?.startsWith("Mongo") ? describeError(e) : e.message);
    process.exit(1);
  }
);
