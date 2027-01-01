// npm run backup — saves the whole database, admin logins included, to
// server/backups. Uses the database in MONGODB_URI.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import env from "../config/env.js";
import { backupFileName } from "../services/backup/format.js";
import { createBackup } from "../services/backup/writer.js";
import { describeError } from "../services/backup/restore.js";

const folder = process.env.BACKUP_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "../../backups");

const run = async () => {
  const client = await new mongoose.mongo.MongoClient(env.mongoUri, { serverSelectionTimeoutMS: 10000 }).connect();
  let partial;
  try {
    const db = client.db();
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    const target = path.join(folder, backupFileName());
    if (fs.existsSync(target)) throw new Error(`${target} already exists. Try again in a minute.`);
    partial = `${target}.${process.pid}.partial`;
    console.log(`Backing up the database "${db.databaseName}"...`);
    const header = await createBackup({ client, db, filePath: partial, kind: "server" });
    fs.renameSync(partial, target);
    console.table(header.counts);
    console.log(`Saved ${target}`);
    console.log("It holds private data and password hashes, also of the admins. Keep it somewhere safe.");
  } finally {
    if (partial) fs.rmSync(partial, { force: true });
    await client.close();
  }
};

run().catch((e) => {
  console.error("Backup failed:", e.name?.startsWith("Mongo") ? describeError(e) : e.message);
  process.exitCode = 1;
});
