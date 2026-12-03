import { asyncHandler } from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import User from "../models/User.js";
import Subscription from "../models/Subscription.js";
import Payment from "../models/Payment.js";
import AttendanceLog from "../models/AttendanceLog.js";
import env from "../config/env.js";
import { dateKey } from "../utils/dates.js";

const sumAmount = async (match) => {
  const r = await Payment.aggregate([{ $match: match }, { $group: { _id: null, t: { $sum: "$amount" } } }]);
  return r[0]?.t || 0;
};

export const adminDashboard = asyncHandler(async (_req, res) => {
  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfWeek = new Date(startOfToday);
  startOfWeek.setDate(startOfWeek.getDate() - 6);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [totalMembers, activeMembers, expiredSubs, newThisWeek] = await Promise.all([
    User.countDocuments({ role: "member" }),
    Subscription.countDocuments({ status: "active", endDate: { $gte: now } }),
    Subscription.countDocuments({ status: "expired" }),
    User.countDocuments({ role: "member", createdAt: { $gte: startOfWeek } }),
  ]);

  const [revTotal, revDaily, revWeekly, revMonthly] = await Promise.all([
    sumAmount({ status: "approved" }),
    sumAmount({ status: "approved", reviewedAt: { $gte: startOfToday } }),
    sumAmount({ status: "approved", reviewedAt: { $gte: startOfWeek } }),
    sumAmount({ status: "approved", reviewedAt: { $gte: startOfMonth } }),
  ]);

  const [attToday, attWeek, attMonth] = await Promise.all([
    AttendanceLog.countDocuments({ scanResult: "granted", date: { $gte: startOfToday } }),
    AttendanceLog.countDocuments({ scanResult: "granted", date: { $gte: startOfWeek } }),
    AttendanceLog.countDocuments({ scanResult: "granted", date: { $gte: startOfMonth } }),
  ]);

  const [revenueByDay, attByDay, planDist] = await Promise.all([
    Payment.aggregate([
      { $match: { status: "approved", reviewedAt: { $gte: startOfWeek } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$reviewedAt", timezone: env.timezone } }, total: { $sum: "$amount" } } },
    ]),
    AttendanceLog.aggregate([
      { $match: { scanResult: "granted", date: { $gte: startOfWeek } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$date", timezone: env.timezone } }, count: { $sum: 1 } } },
    ]),
    Subscription.aggregate([
      { $match: { status: "active" } },
      { $group: { _id: "$plan", count: { $sum: 1 } } },
      { $lookup: { from: "membershipplans", localField: "_id", foreignField: "_id", as: "plan" } },
      { $unwind: "$plan" },
      { $project: { name: "$plan.name", count: 1, _id: 0 } },
    ]),
  ]);

  // Local calendar day, matching the timezone-aware $dateToString above.
  const key = dateKey;
  const last7 = [...Array(7)].map((_, i) => {
    const d = new Date(startOfToday);
    d.setDate(d.getDate() - (6 - i));
    return d;
  });
  const revMap = Object.fromEntries(revenueByDay.map((r) => [r._id, r.total]));
  const attMap = Object.fromEntries(attByDay.map((r) => [r._id, r.count]));

  sendSuccess(res, {
    data: {
      members: { total: totalMembers, active: activeMembers, expired: expiredSubs, newThisWeek },
      revenue: { total: revTotal, daily: revDaily, weekly: revWeekly, monthly: revMonthly },
      attendance: { today: attToday, week: attWeek, month: attMonth },
      charts: {
        revenueTrend: last7.map((d) => ({ date: key(d), total: revMap[key(d)] || 0 })),
        attendanceTrend: last7.map((d) => ({ date: key(d), count: attMap[key(d)] || 0 })),
        planDistribution: planDist,
      },
    },
  });
});

// GET /dashboard/insights  (admin) — retention and revenue health.
const AT_RISK_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export const insights = asyncHandler(async (_req, res) => {
  const now = new Date();

  // --- members at risk: covered right now, but haven't visited in AT_RISK_DAYS ---
  const current = await Subscription.find({
    status: "active",
    startDate: { $lte: now },
    endDate: { $gte: now },
  })
    .populate("member", "firstName lastName email contactNumber status")
    .populate("plan", "name durationDays");

  const memberIds = current.map((s) => s.member?._id).filter(Boolean);
  const lastVisits = await AttendanceLog.aggregate([
    { $match: { member: { $in: memberIds }, scanResult: "granted" } },
    { $group: { _id: "$member", last: { $max: "$timeIn" } } },
  ]);
  const lastVisitMap = Object.fromEntries(lastVisits.map((v) => [String(v._id), v.last]));

  const atRisk = current
    .filter((s) => s.member && s.member.status !== "disabled")
    .map((s) => {
      const last = lastVisitMap[String(s.member._id)] || null;
      // Never visited: count from when the membership started.
      const reference = last || s.startDate;
      return {
        member: {
          _id: s.member._id,
          firstName: s.member.firstName,
          lastName: s.member.lastName,
          email: s.member.email,
          contactNumber: s.member.contactNumber,
        },
        plan: s.plan?.name,
        endDate: s.endDate,
        lastVisit: last,
        daysSinceVisit: Math.floor((now - new Date(reference)) / DAY_MS),
      };
    })
    .filter((r) => r.daysSinceVisit >= AT_RISK_DAYS)
    .sort((a, b) => b.daysSinceVisit - a.daysSinceVisit);

  // --- monthly run-rate: what current memberships are worth per 30 days ---
  const monthlyRunRate = Math.round(
    current.reduce((sum, s) => sum + (s.finalPrice / Math.max(s.plan?.durationDays || 30, 1)) * 30, 0)
  );

  // --- revenue: last 30 days vs the 30 before ---
  const [last30, prev30] = await Promise.all([
    sumAmount({ status: "approved", reviewedAt: { $gte: new Date(now - 30 * DAY_MS) } }),
    sumAmount({ status: "approved", reviewedAt: { $gte: new Date(now - 60 * DAY_MS), $lt: new Date(now - 30 * DAY_MS) } }),
  ]);

  // --- renewal rate: memberships that ended in the last 90 days, and whether
  // the member bought another one starting within 7 days of the end ---
  const ended = await Subscription.find({
    status: { $in: ["active", "expired"] },
    endDate: { $gte: new Date(now - 90 * DAY_MS), $lt: now },
  }).select("member endDate");
  let renewed = 0;
  for (const s of ended) {
    const next = await Subscription.exists({
      _id: { $ne: s._id },
      member: s.member,
      status: { $in: ["active", "frozen", "expired"] },
      startDate: { $gte: new Date(s.endDate.getTime() - 60 * 1000), $lte: new Date(s.endDate.getTime() + 7 * DAY_MS) },
    });
    if (next) renewed++;
  }

  // --- expiring in the next 7 days with no renewal queued ---
  const expiringSoon = await Subscription.find({
    status: "active",
    endDate: { $gte: now, $lte: new Date(now.getTime() + 7 * DAY_MS) },
  }).select("member endDate");
  let expiringUnrenewed = 0;
  for (const s of expiringSoon) {
    const queued = await Subscription.exists({
      _id: { $ne: s._id },
      member: s.member,
      status: { $in: ["active", "frozen"] },
      startDate: { $gte: s.endDate },
    });
    if (!queued) expiringUnrenewed++;
  }

  // --- promo performance (approved payments, all time) ---
  const promoStats = await Payment.aggregate([
    { $match: { status: "approved" } },
    { $lookup: { from: "subscriptions", localField: "subscription", foreignField: "_id", as: "sub" } },
    { $unwind: "$sub" },
    {
      $group: {
        _id: "$sub.promo",
        sales: { $sum: 1 },
        revenue: { $sum: "$amount" },
        discountGiven: { $sum: { $ifNull: ["$sub.discountAmount", 0] } },
      },
    },
    { $lookup: { from: "promotions", localField: "_id", foreignField: "_id", as: "promo" } },
    { $project: { _id: 0, promoName: { $ifNull: [{ $arrayElemAt: ["$promo.promoName", 0] }, "No promo"] }, sales: 1, revenue: 1, discountGiven: 1 } },
    { $sort: { sales: -1 } },
  ]);

  sendSuccess(res, {
    data: {
      atRiskDays: AT_RISK_DAYS,
      atRisk: atRisk.slice(0, 100),
      atRiskCount: atRisk.length,
      activeMembers: current.length,
      monthlyRunRate,
      revenue: { last30, prev30, changePct: prev30 ? Math.round(((last30 - prev30) / prev30) * 100) : null },
      renewal: { ended: ended.length, renewed, ratePct: ended.length ? Math.round((renewed / ended.length) * 100) : null },
      expiringUnrenewed,
      promoStats,
    },
  });
});
