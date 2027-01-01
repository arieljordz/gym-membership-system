import MembershipPlan from "../models/MembershipPlan.js";
import Promotion from "../models/Promotion.js";
import QRPass from "../models/QRPass.js";
import Subscription from "../models/Subscription.js";
import Payment from "../models/Payment.js";
import { nextSequence } from "../models/Counter.js";
import { ApiError } from "../utils/ApiError.js";
import { duringChange } from "./maintenanceService.js";
import { notify } from "./notificationService.js";
import { randomToken } from "../utils/token.js";
import { signQrPayload, generateQrDataUrl } from "../utils/qrcode.js";

const DAY_MS = 24 * 60 * 60 * 1000;

// Highest-discount promo that is live today and applies to the given plan.
export const findBestPromoForPlan = async (planId) => {
  const now = new Date();
  const promos = await Promotion.find({
    status: "active",
    startDate: { $lte: now },
    endDate: { $gte: now },
    $or: [{ appliesToPlans: { $size: 0 } }, { appliesToPlans: planId }],
  }).sort({ discountPercentage: -1 });
  return promos[0] || null;
};

export const computePricing = (plan, promo) => {
  const basePrice = plan.price;
  const pct = promo ? promo.discountPercentage : 0;
  const discountAmount = Math.round(((basePrice * pct) / 100) * 100) / 100;
  const finalPrice = Math.max(basePrice - discountAmount, 0);
  return { basePrice, discountAmount, finalPrice };
};

// Issues (or refreshes) a signed QR pass for an active subscription.
export const generateQrPassForSubscription = async (subscription, member) => {
  const memberId = String(member?._id || member);
  const code = `GYM-${randomToken(6).toUpperCase()}`;
  const payload = signQrPayload({
    memberId,
    subscriptionId: String(subscription._id),
    code,
    expiryDate: new Date(subscription.endDate).toISOString(),
  });
  const qrImage = await generateQrDataUrl(JSON.stringify(payload));

  return QRPass.findOneAndUpdate(
    { subscription: subscription._id },
    {
      member: memberId,
      subscription: subscription._id,
      code,
      payload,
      qrImage,
      expirationDate: subscription.endDate,
      active: true,
      secret: randomToken(32),
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );
};

// Returns the pass's rotating-QR secret, creating one for passes issued before
// rotating codes existed. Runs while a page is only being viewed, hence duringChange.
export const ensurePassSecret = async (passId) => {
  const pass = await QRPass.findById(passId).select("+secret");
  if (!pass) return null;
  if (pass.secret) return pass.secret;
  const secret = randomToken(32);
  const updated = await duringChange(() =>
    QRPass.findOneAndUpdate(
      { _id: passId, secret: { $exists: false } },
      { $set: { secret } },
      { returnDocument: "after" }
    ).select("+secret")
  );
  return updated ? updated.secret : (await QRPass.findById(passId).select("+secret")).secret;
};

// Sets the active window based on the plan duration and flips status to active.
//
// - Only a *pending* subscription can be activated, and the flip is a single
//   conditional update, so approving twice (or two admins at once) can never
//   reset the dates of an already-active membership.
// - Early renewal: if the member still has active time left on another
//   subscription, the new one starts when that one ends, so no paid days are lost.
//
// Returns the updated subscription document (also copied onto the passed-in
// doc), or null if it was no longer pending.
export const activateSubscription = async (subscription) => {
  const plan = await MembershipPlan.findById(subscription.plan);
  if (!plan) throw new Error("Membership plan not found for subscription");

  const now = new Date();
  const latestActive = await Subscription.findOne({
    _id: { $ne: subscription._id },
    member: subscription.member,
    // A frozen membership still has days left (even past its original end
    // date); resumeSubscription shifts later renewals along with it.
    $or: [{ status: "frozen" }, { status: "active", endDate: { $gt: now } }],
  })
    .sort({ endDate: -1 })
    .select("endDate");

  const start =
    latestActive && latestActive.endDate > now ? new Date(latestActive.endDate) : now;
  const end = new Date(start.getTime() + plan.durationDays * DAY_MS);

  const updated = await Subscription.findOneAndUpdate(
    { _id: subscription._id, status: "pending" },
    { $set: { startDate: start, endDate: end, status: "active" } },
    { returnDocument: "after" }
  );
  if (!updated) return null;

  subscription.set({ startDate: updated.startDate, endDate: updated.endDate, status: updated.status });
  return updated;
};

// Resolves which promotion applies to a new subscription.
// - promoId / promoCode given: must be live and apply to the plan, else 400.
// - nothing given: the best live promo for the plan (or none).
export const resolvePromo = async (plan, { promoId, promoCode } = {}) => {
  let promo = null;
  if (promoId) promo = await Promotion.findById(promoId);
  else if (promoCode) promo = await Promotion.findOne({ code: String(promoCode).toUpperCase() });
  else promo = await findBestPromoForPlan(plan._id);

  if (!promo) {
    if (promoId || promoCode) throw ApiError.badRequest("Selected promo is not valid for this plan");
    return null;
  }
  const now = new Date();
  const live = promo.status === "active" && promo.startDate <= now && promo.endDate >= now;
  const applies =
    !promo.appliesToPlans?.length || promo.appliesToPlans.map(String).includes(String(plan._id));
  if (!live || !applies) {
    if (promoId || promoCode) throw ApiError.badRequest("Selected promo is not valid for this plan");
    return null;
  }
  return promo;
};

// The member's membership as of now:
// - current: the active/frozen subscription covering today (or frozen)
// - upcoming: a paid renewal that starts after the current one ends
// - coverageEnd: last day the member is covered, across current + renewals
export const getMembershipStatus = async (memberId) => {
  const now = new Date();
  const subs = await Subscription.find({
    member: memberId,
    // A frozen membership counts even if its original end date has passed:
    // the end date moves back when it resumes.
    $or: [{ status: "frozen" }, { status: "active", endDate: { $gte: now } }],
  })
    .populate("plan")
    .populate("promo")
    .sort({ startDate: 1 });

  const current =
    subs.find((s) => s.status === "frozen" || (s.startDate && s.startDate <= now)) || subs[0] || null;
  const upcoming = subs.filter((s) => s !== current);
  const coverageEnd = subs.length ? subs[subs.length - 1].endDate : null;
  return { current, upcoming, coverageEnd };
};

// ----- Freeze / resume -----

const MAX_FREEZE_DAYS = 90;

// Pauses a member's current membership. Entry is denied while frozen, and the
// end date is pushed back by the frozen time when it resumes.
export const freezeSubscription = async (subscriptionId, { until, reason, by } = {}) => {
  const now = new Date();
  if (until) {
    until = new Date(until);
    if (Number.isNaN(until.getTime()) || until <= now) {
      throw ApiError.badRequest("Freeze end date must be in the future");
    }
    if (until - now > MAX_FREEZE_DAYS * DAY_MS) {
      throw ApiError.badRequest(`A freeze can last at most ${MAX_FREEZE_DAYS} days`);
    }
  }

  const set = { status: "frozen", frozenAt: now };
  if (until) set.frozenUntil = until;
  if (reason) set.freezeReason = String(reason).slice(0, 200);
  if (by) set.frozenBy = by;

  const sub = await Subscription.findOneAndUpdate(
    { _id: subscriptionId, status: "active", startDate: { $lte: now }, endDate: { $gt: now } },
    { $set: set },
    { returnDocument: "after" }
  );
  if (!sub) {
    const existing = await Subscription.findById(subscriptionId).select("status startDate");
    if (!existing) throw ApiError.notFound("Subscription not found");
    if (existing.status === "frozen") throw ApiError.badRequest("Membership is already frozen");
    if (existing.status === "active" && existing.startDate > now) {
      throw ApiError.badRequest("This renewal hasn't started yet; freeze the current membership instead");
    }
    throw ApiError.badRequest(`Only an active membership can be frozen (this one is ${existing.status})`);
  }
  return sub;
};

// Resumes a frozen membership: endDate (and any later renewals) move back by
// the time spent frozen. `at` defaults to now; auto-resume passes frozenUntil.
export const resumeSubscription = async (subscriptionId, { at } = {}) => {
  const sub = await Subscription.findById(subscriptionId);
  if (!sub) throw ApiError.notFound("Subscription not found");
  if (sub.status !== "frozen" || !sub.frozenAt) throw ApiError.badRequest("Membership is not frozen");

  const end = at ? new Date(Math.min(new Date(at).getTime(), Date.now())) : new Date();
  const shiftMs = Math.max(end.getTime() - sub.frozenAt.getTime(), 0);
  const oldEnd = sub.endDate;
  const newEnd = new Date(oldEnd.getTime() + shiftMs);

  const updated = await Subscription.findOneAndUpdate(
    { _id: sub._id, status: "frozen", frozenAt: sub.frozenAt },
    {
      $set: { status: "active", endDate: newEnd },
      $unset: { frozenAt: "", frozenUntil: "", freezeReason: "", frozenBy: "" },
      $push: { freezes: { start: sub.frozenAt, end, reason: sub.freezeReason, frozenBy: sub.frozenBy } },
    },
    { returnDocument: "after" }
  );
  if (!updated) throw ApiError.conflict("Membership was changed by someone else; reload and try again");

  // Paid renewals queued after this membership move back too.
  const later = await Subscription.find({
    _id: { $ne: sub._id },
    member: sub.member,
    status: { $in: ["active", "frozen"] },
    startDate: { $gte: oldEnd },
  }).select("_id");
  const shiftedIds = later.map((s) => s._id);
  if (shiftMs && shiftedIds.length) {
    await Subscription.updateMany(
      { _id: { $in: shiftedIds } },
      [{ $set: { startDate: { $add: ["$startDate", shiftMs] }, endDate: { $add: ["$endDate", shiftMs] } } }],
      { updatePipeline: true }
    );
  }
  // QR passes show the expiry date; scanning always checks the subscription itself.
  const affected = await Subscription.find({ _id: { $in: [sub._id, ...shiftedIds] } }).select("endDate");
  await Promise.all(
    affected.map((s) => QRPass.updateOne({ subscription: s._id }, { $set: { expirationDate: s.endDate } }))
  );

  return { subscription: updated, shiftedDays: Math.round(shiftMs / DAY_MS), shiftedRenewals: shiftedIds.length };
};

// ----- Receipts -----

// Assigns the next official receipt number (OR-<year>-000001) to an approved
// payment, if it doesn't have one yet. Returns the receipt number.
export const assignReceiptNumber = async (paymentId) => {
  const existing = await Payment.findById(paymentId).select("receiptNumber status");
  if (!existing) throw ApiError.notFound("Payment not found");
  if (existing.receiptNumber) return existing.receiptNumber;
  if (existing.status !== "approved") throw ApiError.badRequest("Receipts are issued for approved payments only");

  const year = new Date().getFullYear();
  const seq = await nextSequence(`receipt-${year}`);
  const receiptNumber = `OR-${year}-${String(seq).padStart(6, "0")}`;
  const updated = await Payment.findOneAndUpdate(
    { _id: paymentId, receiptNumber: { $exists: false } },
    { $set: { receiptNumber } },
    { returnDocument: "after" }
  );
  // Lost a race with another request: use the number it assigned.
  return updated ? updated.receiptNumber : (await Payment.findById(paymentId).select("receiptNumber")).receiptNumber;
};

// After a payment is approved and its subscription activated (online approval
// or a front-desk sale): issue the QR pass, the receipt number, and tell the member.
export const completePurchase = async ({ payment, subscription, member }) => {
  const qrPass = await generateQrPassForSubscription(subscription, member);
  const receiptNumber = await assignReceiptNumber(payment._id);

  const start = new Date(subscription.startDate);
  const end = new Date(subscription.endDate).toDateString();
  const isRenewal = start.getTime() > Date.now() + 60 * 1000;

  await notify({
    user: member,
    type: "payment_approved",
    title: "Payment Received",
    message: `We received your payment of PHP ${payment.amount}. Receipt no. ${receiptNumber}.`,
    email: true,
  });
  await notify({
    user: member,
    type: "subscription_activated",
    title: isRenewal ? "Renewal Confirmed" : "Membership Activated",
    message: isRenewal
      ? `Your renewal starts on ${start.toDateString()} (right after your current membership) and runs until ${end}.`
      : `Your membership is now active until ${end}.`,
    email: true,
  });

  return { qrPass, receiptNumber };
};
