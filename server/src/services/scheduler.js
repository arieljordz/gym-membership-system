import cron from "node-cron";
import Subscription from "../models/Subscription.js";
import AttendanceLog from "../models/AttendanceLog.js";
import { notify } from "./notificationService.js";
import logger from "../utils/logger.js";
import env from "../config/env.js";
import { claimJob, releaseJob } from "../models/JobRun.js";
import { startOfDay, endOfDay, dateKey } from "../utils/dates.js";

const DAY = 24 * 60 * 60 * 1000;
// Local hour from which the day's expiry reminders may be sent.
const REMINDER_HOUR = 8;

// Flip lapsed active memberships to "expired". Idempotent: safe to run anytime.
export const expireLapsedSubscriptions = async () => {
  const expired = await Subscription.updateMany(
    { status: "active", endDate: { $lt: new Date() } },
    { status: "expired" }
  );
  if (expired.modifiedCount) logger.info(`Auto-expired ${expired.modifiedCount} subscription(s)`);
  return expired.modifiedCount;
};

// Send 7/3/1-day expiry reminders. Each (subscription, days) reminder is claimed
// in the JobRun collection first, so it is sent at most once even if this runs
// several times a day, on several instances, or after a restart.
export const sendExpiryReminders = async () => {
  const now = new Date();
  let sent = 0;

  for (const days of [7, 3, 1]) {
    const target = new Date(now.getTime() + days * DAY);

    const subs = await Subscription.find({
      status: "active",
      endDate: { $gte: startOfDay(target), $lte: endOfDay(target) },
    }).populate("member");

    for (const sub of subs) {
      if (!sub.member) continue;
      const key = `reminder:${sub._id}:${days}`;
      if (!(await claimJob(key))) continue;
      try {
        await notify({
          user: sub.member,
          type: "membership_expiry",
          title: "Membership Expiring Soon",
          message: `Your membership expires in ${days} day(s) on ${new Date(
            sub.endDate
          ).toDateString()}.`,
          email: true,
          meta: { subscriptionId: String(sub._id), days },
        });
        sent++;
      } catch (e) {
        await releaseJob(key); // let a later run retry it
        throw e;
      }
    }
  }
  if (sent) logger.info(`Sent ${sent} expiry reminder(s)`);
  return sent;
};

// Kept for compatibility: expire + remind in one call.
export const runExpiryChecks = async () => {
  await expireLapsedSubscriptions();
  await sendExpiryReminders();
};

// Close check-ins from previous days that never got a checkout scan, so they
// don't stay "open" forever. timeOut is set to the end of the check-in day.
export const closeStaleCheckins = async () => {
  const stale = await AttendanceLog.find({
    scanResult: "granted",
    timeIn: { $lt: startOfDay() },
    timeOut: null,
  }).select("_id timeIn");

  if (!stale.length) return 0;

  const ops = stale.map((log) => ({
    updateOne: {
      filter: { _id: log._id, timeOut: null },
      update: { $set: { timeOut: endOfDay(log.timeIn), notes: "Auto-closed: no checkout scan" } },
    },
  }));
  const r = await AttendanceLog.bulkWrite(ops);
  if (r.modifiedCount) logger.info(`Auto-closed ${r.modifiedCount} stale check-in(s)`);
  return r.modifiedCount;
};

// Everything the scheduler does, safe to call as often as you like: each step is
// idempotent, and reminders go out once per day (from REMINDER_HOUR local time),
// claimed through the JobRun lock so only one instance sends them.
//
// Running it hourly and on startup (rather than once at a fixed time) means a
// server that was asleep or restarting at 08:00 still catches up.
export const runScheduledJobs = async (now = new Date()) => {
  const run = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      logger.error(`${name} failed:`, e.message);
    }
  };

  await run("Expire lapsed subscriptions", expireLapsedSubscriptions);
  await run("Close stale check-ins", closeStaleCheckins);

  if (now.getHours() >= REMINDER_HOUR) {
    const dayKey = `daily-reminders:${dateKey(now)}`;
    if (await claimJob(dayKey, 7)) {
      await run("Expiry reminders", async () => {
        try {
          await sendExpiryReminders();
        } catch (e) {
          await releaseJob(dayKey); // retry on the next run
          throw e;
        }
      });
    }
  }
};

export const startSchedulers = () => {
  if (env.isTest) return;
  cron.schedule("0 * * * *", () => runScheduledJobs(), { timezone: env.timezone });
  // Catch up right away after a deploy, restart or wake-up.
  setTimeout(() => runScheduledJobs(), 5_000);
  logger.info(
    `Schedulers started (hourly, ${env.timezone}; expiry reminders daily from ${REMINDER_HOUR}:00)`
  );
};

export default startSchedulers;
