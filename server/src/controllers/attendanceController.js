import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { sendSuccess, paginate } from "../utils/ApiResponse.js";
import { parseQrText, verifyQrSignature } from "../utils/qrcode.js";
import { sendExcel, sendPdf } from "../utils/exporters.js";
import QRPass from "../models/QRPass.js";
import Subscription from "../models/Subscription.js";
import AttendanceLog from "../models/AttendanceLog.js";
import { dateRangeFilter, startOfDay } from "../utils/dates.js";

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

// POST /attendance/scan  { qr: "<json string from QR>" }  (staff/admin)
export const scan = asyncHandler(async (req, res) => {
  const { qr } = req.body;
  const now = new Date();

  // Every scan outcome is written to the attendance log so reports are complete.
  const deny = async ({ result, message, notes, member, subscription, extra = {} }) => {
    await AttendanceLog.create({
      member: member?._id,
      subscription: subscription?._id,
      date: now,
      scanResult: result,
      scannedBy: req.user._id,
      notes: notes || message,
    });
    return sendSuccess(res, {
      message,
      data: { result, access: false, member: publicMember(member), ...extra },
    });
  };

  let parsed = null;
  try {
    parsed = typeof qr === "string" ? JSON.parse(qr) : qr;
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return deny({ result: "not_found", message: "Invalid QR Code", notes: "Unreadable QR payload" });
  }

  const signaturePayload = {
    memberId: String(parsed.memberId),
    subscriptionId: String(parsed.subscriptionId),
    code: String(parsed.code),
    expiryDate: parsed.expiryDate,
    sig: parsed.sig,
  };

  if (!verifyQrSignature(signaturePayload)) {
    return deny({ result: "not_found", message: "Invalid QR Code", notes: "Invalid or tampered QR" });
  }

  const pass = await QRPass.findOne({ code: signaturePayload.code }).populate(
    "member",
    "firstName lastName email status"
  );

  if (
    !pass ||
    !pass.member ||
    String(pass.member._id) !== signaturePayload.memberId ||
    String(pass.subscription) !== signaturePayload.subscriptionId
  ) {
    return deny({ result: "not_found", message: "Invalid QR Code", notes: "QR pass not found or superseded" });
  }

  const member = pass.member;

  if (member.status === "disabled") {
    return deny({ result: "denied_inactive", message: "Account disabled. Access denied.", member });
  }
  if (!pass.active) {
    return deny({ result: "denied_inactive", message: "QR pass has been revoked. Access denied.", member });
  }

  const sub = await Subscription.findById(pass.subscription);

  if (sub?.status === "frozen") {
    return deny({
      result: "denied_inactive",
      message: `Membership is frozen${sub.frozenUntil ? ` until ${sub.frozenUntil.toDateString()}` : ""}. Access denied.`,
      member,
      subscription: sub,
    });
  }

  if (!sub || sub.status !== "active") {
    return deny({
      result: "denied_inactive",
      message: "Membership inactive. Access denied.",
      member,
      subscription: sub,
    });
  }

  if (!sub.endDate || new Date(sub.endDate) < now) {
    return deny({
      result: "denied_expired",
      message: "Membership expired. Access denied.",
      member,
      subscription: sub,
      extra: { expiryDate: sub.endDate },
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

  const todayStart = startOfDay(now);

  // Atomically close today's open session, if any, so two scanners can't both
  // act on the same open log.
  let log = await AttendanceLog.findOneAndUpdate(
    {
      member: member._id,
      scanResult: "granted",
      timeIn: { $gte: todayStart },
      timeOut: null,
    },
    { $set: { timeOut: now } },
    { sort: { timeIn: -1 }, new: true }
  );
  let action = "checkout";

  if (!log) {
    log = await AttendanceLog.create({
      member: member._id,
      subscription: sub._id,
      date: now,
      timeIn: now,
      scanResult: "granted",
      scannedBy: req.user._id,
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
