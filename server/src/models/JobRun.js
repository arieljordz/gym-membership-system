import mongoose from "mongoose";

// One document per unit of scheduled work that must happen at most once, e.g.
// "daily-reminders:2026-12-03" or "reminder:<subscriptionId>:3". The unique key
// makes the insert itself the lock, so several server instances (or a restart
// in the middle of a run) can't do the same work twice.
const jobRunSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    // Old entries are removed automatically by MongoDB's TTL monitor.
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  { timestamps: true, versionKey: false }
);

export const JobRun = mongoose.model("JobRun", jobRunSchema);

// Returns true if this caller claimed `key`, false if it was already claimed.
export const claimJob = async (key, ttlDays = 60) => {
  try {
    await JobRun.create({ key, expiresAt: new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000) });
    return true;
  } catch (e) {
    if (e?.code === 11000) return false;
    throw e;
  }
};

// Releases a claim (used when the work failed and should be retried later).
export const releaseJob = (key) => JobRun.deleteOne({ key });

export default JobRun;
