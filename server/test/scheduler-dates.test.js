import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setupTestApp } from "./helpers.js";

let t, A, member, plan;
let dates, scheduler;

before(async () => {
  t = await setupTestApp();
  dates = await import("../src/utils/dates.js");
  scheduler = await import("../src/services/scheduler.js");
  await t.makeUser("admin", "admin@t.test");
  member = await t.makeUser("member", "member@t.test");
  plan = await t.makePlan();
  A = (await t.login("admin@t.test")).accessToken;
});
after(() => t.close());

const atHour = (h) => {
  const d = new Date();
  d.setHours(h, 0, 0, 0);
  return d;
};

test("app runs in the configured time zone (default Asia/Manila)", () => {
  assert.equal(process.env.TZ, "Asia/Manila");
  const d = dates.parseQueryDate("2026-12-01");
  assert.equal(d.toISOString(), "2026-11-30T16:00:00.000Z", "YYYY-MM-DD is local midnight");
  assert.equal(dates.dateKey(new Date("2026-11-30T16:30:00Z")), "2026-12-01");
});

test("invalid or reversed date filters are rejected with 400", async () => {
  assert.equal((await t.call("GET", "/attendance?dateFrom=garbage", A)).status, 400);
  assert.equal((await t.call("GET", "/reports/revenue?dateTo=nope", A)).status, 400);
  assert.equal((await t.call("GET", "/attendance?dateFrom=2026-12-05&dateTo=2026-12-01", A)).status, 400);
  assert.equal((await t.call("GET", "/attendance?dateFrom=2026-12-01&dateTo=2026-12-05", A)).status, 200);
});

test("dashboard groups by local day, not UTC", async () => {
  // 00:30 local is the previous day in UTC: it must still count as "today".
  const earlyToday = new Date(dates.startOfDay().getTime() + 30 * 60 * 1000);
  await t.models.AttendanceLog.create({ member: member._id, date: earlyToday, timeIn: earlyToday, scanResult: "granted" });
  const r = await t.call("GET", "/dashboard/admin", A);
  assert.equal(r.status, 200);
  const trend = r.body.data.charts.attendanceTrend;
  const today = trend[trend.length - 1];
  assert.equal(today.date, dates.dateKey(new Date()));
  assert.ok(today.count >= 1, JSON.stringify(trend));
});

test("expiry reminders: not before 08:00, then exactly once", async () => {
  const sub = await t.models.Subscription.create({
    member: member._id,
    plan: plan._id,
    basePrice: 1000,
    finalPrice: 1000,
    status: "active",
    startDate: new Date(),
    endDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
  });
  const reminders = () =>
    t.models.Notification.countDocuments({ type: "membership_expiry", "meta.subscriptionId": String(sub._id) });

  await scheduler.runScheduledJobs(atHour(7));
  assert.equal(await reminders(), 0, "nothing before reminder hour");

  await scheduler.runScheduledJobs(atHour(9));
  assert.equal(await reminders(), 1);

  await scheduler.runScheduledJobs(atHour(10));
  assert.equal(await reminders(), 1, "hourly re-runs don't resend");

  // Even if the daily lock is gone (another day / another instance), the
  // per-subscription claim prevents a duplicate.
  await t.models.JobRun.deleteMany({ key: /^daily-reminders:/ });
  await Promise.all([scheduler.runScheduledJobs(atHour(9)), scheduler.runScheduledJobs(atHour(9))]);
  assert.equal(await reminders(), 1, "concurrent runs don't resend");
});

test("scheduled run expires lapsed subscriptions and closes stale check-ins", async () => {
  const lapsed = await t.models.Subscription.create({
    member: member._id,
    plan: plan._id,
    basePrice: 1000,
    finalPrice: 1000,
    status: "active",
    startDate: new Date(Date.now() - 40 * 864e5),
    endDate: new Date(Date.now() - 60 * 1000),
  });
  const yesterday = new Date(dates.startOfDay().getTime() - 6 * 60 * 60 * 1000); // 18:00 yesterday
  const stale = await t.models.AttendanceLog.create({
    member: member._id,
    date: yesterday,
    timeIn: yesterday,
    scanResult: "granted",
  });

  await scheduler.runScheduledJobs(atHour(1));

  assert.equal((await t.models.Subscription.findById(lapsed._id)).status, "expired");
  const closed = await t.models.AttendanceLog.findById(stale._id);
  assert.equal(closed.timeOut.getTime(), dates.endOfDay(yesterday).getTime());
});
