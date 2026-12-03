import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { sendSuccess, paginate } from "../utils/ApiResponse.js";
import Subscription from "../models/Subscription.js";
import MembershipPlan from "../models/MembershipPlan.js";
import QRPass from "../models/QRPass.js";
import {
  computePricing,
  resolvePromo,
  getMembershipStatus,
  ensurePassSecret,
  freezeSubscription,
  resumeSubscription,
} from "../services/membershipService.js";
import { notify } from "../services/notificationService.js";
import { recordAudit } from "../middleware/audit.js";
import { parseQueryDate } from "../utils/dates.js";
import { QR_WINDOW_SECONDS } from "../utils/qrcode.js";
import env from "../config/env.js";

export const createSubscription = asyncHandler(async (req, res) => {
  const { planId, promoId, promoCode } = req.body;

  const plan = await MembershipPlan.findOne({ _id: planId, isActive: true });
  if (!plan) throw ApiError.notFound("Plan not found or inactive");

  const existingPending = await Subscription.findOne({ member: req.user._id, status: "pending" });
  if (existingPending) {
    throw ApiError.conflict("You already have a pending subscription. Complete or cancel it first.");
  }

  const promo = await resolvePromo(plan, { promoId, promoCode });

  const { basePrice, discountAmount, finalPrice } = computePricing(plan, promo);
  const sub = await Subscription.create({
    member: req.user._id,
    plan: plan._id,
    promo: promo?._id || null,
    basePrice,
    discountAmount,
    finalPrice,
    status: "pending",
  });

  await sub.populate(["plan", "promo"]);
  sendSuccess(res, {
    statusCode: 201,
    message: "Subscription created. Submit payment to activate.",
    data: sub,
  });
});

export const listMySubscriptions = asyncHandler(async (req, res) => {
  const subs = await Subscription.find({ member: req.user._id })
    .populate("plan")
    .populate("promo")
    .sort({ createdAt: -1 });
  sendSuccess(res, { data: subs });
});

// Current membership (with its QR pass), any paid renewals queued after it,
// and the last day the member is covered.
export const getMyMembership = asyncHandler(async (req, res) => {
  const { current, upcoming, coverageEnd } = await getMembershipStatus(req.user._id);
  let qrPass = current ? await QRPass.findOne({ subscription: current._id }) : null;
  if (qrPass) {
    // The owner's app needs the secret to draw the rotating code (also offline).
    const secret = await ensurePassSecret(qrPass._id);
    qrPass = { ...qrPass.toObject(), secret, rotation: { windowSeconds: QR_WINDOW_SECONDS } };
    if (!env.qrStaticAllowed) {
      // The fixed code wouldn't be accepted at the door, so don't hand it out.
      delete qrPass.payload;
      delete qrPass.qrImage;
    }
  }
  sendSuccess(res, {
    data: { subscription: current, qrPass, upcoming, coverageEnd, serverTime: new Date().toISOString() },
  });
});

// ===== Admin: freeze / resume =====

// PATCH /subscriptions/:id/freeze  { until?: date, reason?: string }
export const freeze = asyncHandler(async (req, res) => {
  const { until, reason } = req.body || {};
  const sub = await freezeSubscription(req.params.id, {
    until: until ? parseQueryDate(until, "until") : undefined,
    reason,
    by: req.user._id,
  });
  await sub.populate("member", "firstName lastName email");

  await notify({
    user: sub.member,
    type: "subscription_frozen",
    title: "Membership Frozen",
    message: `Your membership is on hold${
      sub.frozenUntil ? ` until ${sub.frozenUntil.toDateString()}` : ""
    }. Your end date will be extended by the time it's frozen.`,
    email: true,
  });
  await recordAudit({ action: "freeze_subscription", entity: "Subscription", entityId: sub._id, meta: { until, reason }, req });
  sendSuccess(res, { message: "Membership frozen", data: sub });
});

// PATCH /subscriptions/:id/unfreeze
export const unfreeze = asyncHandler(async (req, res) => {
  const result = await resumeSubscription(req.params.id);
  const sub = await result.subscription.populate("member", "firstName lastName email");

  await notify({
    user: sub.member,
    type: "subscription_resumed",
    title: "Membership Resumed",
    message: `Your membership is active again and now ends on ${sub.endDate.toDateString()}.`,
    email: true,
  });
  await recordAudit({ action: "unfreeze_subscription", entity: "Subscription", entityId: sub._id, meta: result, req });
  sendSuccess(res, {
    message: `Membership resumed; end date extended by ${result.shiftedDays} day(s)`,
    data: { subscription: sub, shiftedDays: result.shiftedDays, shiftedRenewals: result.shiftedRenewals },
  });
});

export const cancelSubscription = asyncHandler(async (req, res) => {
  const sub = await Subscription.findById(req.params.id);
  if (!sub) throw ApiError.notFound("Subscription not found");

  const isOwner = String(sub.member) === String(req.user._id);
  if (!isOwner && req.user.role !== "admin") throw ApiError.forbidden();
  if (["expired", "cancelled"].includes(sub.status)) {
    throw ApiError.badRequest("Subscription is already closed");
  }
  sub.status = "cancelled";
  await sub.save();
  sendSuccess(res, { message: "Subscription cancelled", data: sub });
});

// ===== Admin =====
export const listSubscriptions = asyncHandler(async (req, res) => {
  const { status, member } = req.query;
  const filter = {};
  if (status) filter.status = status;
  if (member) filter.member = member;

  const { skip, limit, page } = paginate(req.query, req.query);
  const [items, total] = await Promise.all([
    Subscription.find(filter)
      .populate("member", "firstName lastName email")
      .populate("plan", "name price durationDays")
      .populate("promo", "promoName discountPercentage")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Subscription.countDocuments(filter),
  ]);
  sendSuccess(res, { data: items, meta: { total, page, limit, pages: Math.ceil(total / limit) } });
});

export const getSubscription = asyncHandler(async (req, res) => {
  const sub = await Subscription.findById(req.params.id)
    .populate("member", "firstName lastName email")
    .populate("plan")
    .populate("promo");
  if (!sub) throw ApiError.notFound("Subscription not found");
  if (req.user.role !== "admin" && String(sub.member._id) !== String(req.user._id)) {
    throw ApiError.forbidden();
  }
  sendSuccess(res, { data: sub });
});
