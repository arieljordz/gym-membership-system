import fs from "fs";
import os from "os";
import path from "path";
import { randomUUID } from "crypto";
import multer from "multer";
import { ApiError } from "../utils/ApiError.js";
import { limits } from "../services/backup/format.js";

// Backups only pass through this folder: each request removes its own file.
const tempDir = path.join(os.tmpdir(), "gym-membership-backups");
const LEFTOVER_MS = 24 * 60 * 60 * 1000;

/** A path for a new temporary file. Also removes files that a stopped server left behind. */
export const tempBackupPath = () => {
  fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
  for (const name of fs.readdirSync(tempDir)) {
    const file = path.join(tempDir, name);
    const age = Date.now() - (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (age > LEFTOVER_MS) fs.rmSync(file, { force: true });
  }
  return path.join(tempDir, `${randomUUID()}.jsonl.gz`);
};

const upload = multer({
  storage: {
    _handleFile: (req, file, cb) => {
      const filePath = tempBackupPath();
      const out = fs.createWriteStream(filePath, { flags: "wx", mode: 0o600 });
      // The sender went away: don't leave half a file behind. ("close" also
      // comes after a complete request.)
      req.once("close", () => {
        if (!req.complete) out.destroy(new Error("The upload was broken off"));
      });
      file.stream.pipe(out);
      out.on("error", (e) => fs.rm(filePath, { force: true }, () => cb(e)));
      out.on("finish", () => cb(null, { path: filePath }));
    },
    _removeFile: (_req, file, cb) => fs.rm(file.path, { force: true }, cb),
  },
  limits: { fileSize: limits.uploadBytes, files: 1, fields: 5, fieldSize: 1000 },
}).single("file");

/** Saves the uploaded backup as `req.file.path`. The handler must remove it. */
export const uploadBackup = (req, res, next) =>
  upload(req, res, (err) => {
    if (err?.code === "LIMIT_FILE_SIZE") {
      const mb = limits.uploadBytes / 1024 / 1024;
      return next(new ApiError(413, `The file is larger than ${mb} MB. Restore it with the server's restore command.`));
    }
    if (err instanceof multer.MulterError) return next(ApiError.badRequest("The upload was not understood. Try again."));
    if (err) return next(err);
    if (!req.file) return next(ApiError.badRequest("Choose a backup file."));
    next();
  });

export default uploadBackup;
