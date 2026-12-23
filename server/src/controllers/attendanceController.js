import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { sendSuccess, paginate } from "../utils/ApiResponse.js";
import { verifyQrSignature, parseRotatingQr, verifyRotatingOtp } from "../utils/qrcode.js";
import { sendExcel, sendPdf } from "../utils/exporters.js";
import QRPass from "../models/QRPass.js";
import Subscription from "../models/Subscription.js";
import AttendanceLog from "../models/AttendanceLog.js";
import User from "../models/User.js";
import env from "../config/env.js";
import { dateRangeFilter, startOfDay } from "../utils/dates.js";
import { getMembershipStatus } from "../services/membershipService.js";

const buildAttendanceFilter = (q) => {
  const { member, result } = q;
  const filter = { ...dateRangeFilter(q, "date") };
  if (member) filter.member = member;
  if (result) filter.scanResult = result;
  return filter;
};

// Ignore repeat scans of the same member within this window so a QR held in
// front of the camera (or scanned twice by accident) doesn't check the member
// in and immediately out again.
const SCAN_COOLDOWN_MS = 60 * 1000;

const publicMember = (m) =>
  m ? { _id: m._id, firstName: m.firstName, lastName: m.lastName, email: m.email } : undefined;

// Shared by QR scans and manual check-ins: decides whether `member` may enter
// on `sub`, logs every outcome, and checks the member in or out.
const admit = async ({ req, res, member, sub, pass, method }) => {
  const now = new Date();
  const methodNote = method === "manual" ? "Manual check-in by staff" : undefined;

  const deny = async ({ result, message, extra = {} }) => {
    await AttendanceLog.create({
      member: member?._id,
      subscription: sub?._id,
      date: now,
      scanResult: result,
      method,
      scannedBy: req.user._id,
      notes: [methodNote, message].filter(Boolean).join(" · "),
    });
    return sendSuccess(res, {
      message,
      data: { result, access: false, member: publicMember(member), ...extra },
    });
  };

  if (member.status === "disabled") {
    return deny({ result: "denied_inactive", message: "Account disabled. Access denied." });
  }
  if (pass && !pass.active) {
    return deny({ result: "denied_inactive", message: "QR pass has been revoked. Access denied." });
  }
  if (sub?.status === "frozen") {
    return deny({
      result: "denied_inactive",
      message: `Membership is frozen${sub.frozenUntil ? ` until ${sub.frozenUntil.toDateString()}` : ""}. Access denied.`,
    });
  }
  if (!sub || sub.status !== "active") {
    return deny({ result: "denied_inactive", message: "Membership inactive. Access denied." });
  }
  if (!sub.endDate || new Date(sub.endDate) < now) {
    return deny({
      result: "denied_expired",
      message: "Membership expired. Access denied.",
      extra: { expiryDate: sub.endDate },
    });
  }
  if (sub.startDate && new Date(sub.startDate) > now) {
    return deny({
      result: "denied_inactive",
      message: `Membership starts on ${new Date(sub.startDate).toDateString()}. Access denied.`,
    });
  }

  const recentCutoff = new Date(now.getTime() - SCAN_COOLDOWN_MS);
  const recent = await AttendanceLog.findOne({
    member: member._id,
    scanResult: "granted",
    $or: [{ timeIn: { $gte: recentCutoff } }, { timeOut: { $gte: recentCutoff } }],
  }).sort({ updatedAt: -1 });

  if (recent) {
    return sendSuccess(res, {
      message: `${member.firstName} ${member.lastName} was already scanned just now.`,
      data: {
        result: "granted",
        access: true,
        action: "duplicate",
        member: publicMember(member),
        expiryDate: sub.endDate,
        log: recent,
      },
    });
  }

  // Atomically close today's open session, if any, so two scanners can't both
  // act on the same open log.
  let log = await AttendanceLog.findOneAndUpdate(
    {
      member: member._id,
      scanResult: "granted",
      timeIn: { $gte: startOfDay(now) },
      timeOut: null,
    },
    { $set: { timeOut: now } },
    { sort: { timeIn: -1 }, returnDocument: "after" }
  );
  let action = "checkout";

  if (!log) {
    log = await AttendanceLog.create({
      member: member._id,
      subscription: sub._id,
      date: now,
      timeIn: now,
      scanResult: "granted",
      method,
      scannedBy: req.user._id,
      notes: methodNote,
    });
    action = "checkin";
  }

  return sendSuccess(res, {
    message:
      action === "checkin"
        ? `Access Granted. Welcome ${member.firstName} ${member.lastName}!`
        : `Checked out. Goodbye ${member.firstName} ${member.lastName}!`,
    data: {
      result: "granted",
      access: true,
      action,
      member: publicMember(member),
      expiryDate: sub.endDate,
      log,
    },
  });
};

// Logs and answers a scan that doesn't identify a valid pass.
const rejectQr = async (req, res, notes, message = "Invalid QR Code") => {
  await AttendanceLog.create({
    date: new Date(),
    scanResult: "not_found",
    method: "qr",
    scannedBy: req.user._id,
    notes,
  });
  return sendSuccess(res, { message, data: { result: "not_found", access: false } });
};

// Finds the pass for a fixed (signed JSON) QR payload, or explains why not.
const passFromStaticQr = async (qr) => {
  let parsed = null;
  try {
    parsed = typeof qr === "string" ? JSON.parse(qr) : qr;
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { error: "Unreadable QR payload" };

  const signaturePayload = {
    memberId: String(parsed.memberId),
    subscriptionId: String(parsed.subscriptionId),
    code: String(parsed.code),
    expiryDate: parsed.expiryDate,
    sig: parsed.sig,
  };
  if (!verifyQrSignature(signaturePayload)) return { error: "Invalid or tampered QR" };

  if (!env.qrStaticAllowed) {
    return {
      error: "Fixed QR code (screenshot or printout) used",
      message: "This QR is no longer accepted. Ask the member to open their live QR in the app.",
    };
  }

  const pass = await QRPass.findOne({ code: signaturePayload.code }).populate("member", "firstName lastName email status");
  if (
    !pass ||
    !pass.member ||
    String(pass.member._id) !== signaturePayload.memberId ||
    String(pass.subscription) !== signaturePayload.subscriptionId
  ) {
    return { error: "QR pass not found or superseded" };
  }
  return { pass };
};

// Finds the pass for a rotating "G2:..." code, or explains why not.
const passFromRotatingQr = async (token) => {
  const pass = await QRPass.findOne({ code: token.code })
    .select("+secret")
    .populate("member", "firstName lastName email status");
  if (!pass || !pass.member) return { error: "QR pass not found or superseded" };
  if (!verifyRotatingOtp(pass.secret, token)) {
    return {
      error: "Expired or invalid live code",
      message: "QR code expired. Ask the member to show the live code in their app (check the phone's clock).",
    };
  }
  return { pass };
};

// POST /attendance/scan  { qr: "<text from QR>" }  (staff/admin)
export const scan = asyncHandler(async (req, res) => {
  const { qr } = req.body;
  const token = parseRotatingQr(qr);
  const { pass, error, message } = token ? await passFromRotatingQr(token) : await passFromStaticQr(qr);
  if (!pass) return rejectQr(req, res, error, message);

  const sub = await Subscription.findById(pass.subscription);
  return admit({ req, res, member: pass.member, sub, pass, method: "qr" });
});

// POST /attendance/check-in  { memberId }  (staff/admin)
// For members who forgot their phone: staff look them up by name instead.
export const manualCheckIn = asyncHandler(async (req, res) => {
  const member = await User.findOne({ _id: req.body.memberId, role: "member" }).select(
    "firstName lastName email status"
  );
  if (!member) throw ApiError.notFound("Member not found");

  let { current: sub } = await getMembershipStatus(member._id);
  if (!sub) {
    // No current membership: use the latest one so the reason is accurate.
    sub = await Subscription.findOne({ member: member._id, status: { $ne: "pending" } }).sort({ endDate: -1 });
  }
  return admit({ req, res, member, sub, method: "manual" });
});

// GET /attendance/occupancy  (staff/admin) — who's in the gym right now.
// Someone who checked in more than PRESENT_HOURS ago without scanning out is
// assumed to have left.
const PRESENT_HOURS = 4;
const presentFilter = (now = new Date()) => ({
  scanResult: "granted",
  timeOut: null,
  timeIn: {
    $gte: new Date(Math.max(startOfDay(now).getTime(), now.getTime() - PRESENT_HOURS * 60 * 60 * 1000)),
  },
});

export const occupancy = asyncHandler(async (_req, res) => {
  const logs = await AttendanceLog.find(presentFilter())
    .populate("member", "firstName lastName")
    .sort({ timeIn: -1 })
    .limit(500);
  sendSuccess(res, {
    data: {
      count: logs.length,
      presentHours: PRESENT_HOURS,
      people: logs.map((l) => ({
        logId: l._id,
        member: publicMember(l.member),
        since: l.timeIn,
        method: l.method || "qr",
      })),
    },
  });
});

// GET /attendance/busyness  (any signed-in user) — how busy the gym is now and
// the typical number of check-ins per hour (last 4 weeks), without names.
export const busyness = asyncHandler(async (_req, res) => {
  const now = new Date();
  const since = new Date(startOfDay(now).getTime() - 28 * 24 * 60 * 60 * 1000);
  const [current, byHour] = await Promise.all([
    AttendanceLog.countDocuments(presentFilter(now)),
    AttendanceLog.aggregate([
      { $match: { scanResult: "granted", timeIn: { $gte: since, $lt: startOfDay(now) } } },
      { $group: { _id: { $hour: { date: "$timeIn", timezone: env.timezone } }, count: { $sum: 1 } } },
    ]),
  ]);
  const counts = Object.fromEntries(byHour.map((h) => [h._id, h.count]));
  const typical = [...Array(24)].map((_, hour) => ({
    hour,
    avgCheckIns: Math.round(((counts[hour] || 0) / 28) * 10) / 10,
  }));
  const peak = Math.max(...typical.map((t) => t.avgCheckIns), 0);
  // The level reflects who's in right now, measured against the busiest usual
  // hour (people present ≈ check-ins per hour, since a visit lasts about an hour).
  let level = "unknown";
  if (peak > 0 || current > 0) {
    const ref = Math.max(peak, 1);
    level = current >= ref * 0.66 ? "busy" : current >= ref * 0.33 ? "moderate" : "quiet";
  }

  sendSuccess(res, { data: { current, level, typical, hourNow: now.getHours() } });
});

export const myAttendance = asyncHandler(async (req, res) => {
  const logs = await AttendanceLog.find({ member: req.user._id }).sort({ date: -1 }).limit(100);
  sendSuccess(res, { data: logs });
});

export const listAttendance = asyncHandler(async (req, res) => {
  const filter = buildAttendanceFilter(req.query);
  const { skip, limit, page } = paginate(req.query, req.query);
  const [items, total] = await Promise.all([
    AttendanceLog.find(filter)
      .populate("member", "firstName lastName email")
      .populate("scannedBy", "firstName lastName")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    AttendanceLog.countDocuments(filter),
  ]);
  sendSuccess(res, { data: items, meta: { total, page, limit, pages: Math.ceil(total / limit) } });
});

export const exportAttendance = asyncHandler(async (req, res) => {
  const filter = buildAttendanceFilter(req.query);
  const format = req.query.format || "excel";
  const logs = await AttendanceLog.find(filter)
    .populate("member", "firstName lastName email")
    .sort({ createdAt: -1 });

  const rows = logs.map((l) => ({
    member: l.member ? `${l.member.firstName} ${l.member.lastName}` : "-",
    email: l.member?.email || "-",
    date: l.date ? new Date(l.date).toLocaleDateString() : "-",
    timeIn: l.timeIn ? new Date(l.timeIn).toLocaleTimeString() : "-",
    timeOut: l.timeOut ? new Date(l.timeOut).toLocaleTimeString() : "-",
    result: l.scanResult,
  }));
  const columns = [
    { header: "Member", key: "member", width: 24 },
    { header: "Email", key: "email", width: 28 },
    { header: "Date", key: "date", width: 16 },
    { header: "Time In", key: "timeIn", width: 14 },
    { header: "Time Out", key: "timeOut", width: 14 },
    { header: "Result", key: "result", width: 16 },
  ];

  if (format === "pdf") {
    return sendPdf(res, { filename: "attendance.pdf", title: "Attendance Report", columns, rows });
  }
  return sendExcel(res, { filename: "attendance.xlsx", sheetName: "Attendance", columns, rows });
});
