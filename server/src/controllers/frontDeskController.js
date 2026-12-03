// Front desk (admin + staff): find or register a member and record an in-person
// payment that activates their membership immediately, with no proof upload.
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import User from "../models/User.js";
import MembershipPlan from "../models/MembershipPlan.js";
import Subscription from "../models/Subscription.js";
import Payment from "../models/Payment.js";
import env from "../config/env.js";
import { escapeRegex, escapeHtml } from "../utils/html.js";
import { randomToken, hashToken } from "../utils/token.js";
import { queueEmail } from "../utils/email.js";
import { recordAudit } from "../middleware/audit.js";
import {
  computePricing,
  resolvePromo,
  activateSubscription,
  completePurchase,
  getMembershipStatus,
} from "../services/membershipService.js";

const SET_PASSWORD_HOURS = 72;

// GET /front-desk/members?q=  — search members by name, email or phone.
export const lookupMembers = asyncHandler(async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 100);
  if (q.length < 2) return sendSuccess(res, { data: [] });

  const re = new RegExp(escapeRegex(q), "i");
  const users = await User.find({
    role: "member",
    $or: [{ firstName: re }, { lastName: re }, { email: re }, { contactNumber: re }],
  })
    .select("firstName lastName email contactNumber status")
    .sort({ firstName: 1, lastName: 1 })
    .limit(10);

  const data = await Promise.all(
    users.map(async (u) => {
      const { current, coverageEnd } = await getMembershipStatus(u._id);
      return {
        _id: u._id,
        firstName: u.firstName,
        lastName: u.lastName,
        email: u.email,
        contactNumber: u.contactNumber,
        status: u.status,
        membership: current
          ? { status: current.status, plan: current.plan?.name, endDate: current.endDate, coverageEnd }
          : null,
      };
    })
  );
  sendSuccess(res, { data });
});

// POST /front-desk/members  { firstName, lastName, email, contactNumber? }
// Creates the account with an unusable random password and emails the member a
// link to set their own password.
export const registerWalkInMember = asyncHandler(async (req, res) => {
  const { firstName, lastName, email, contactNumber } = req.body;
  const normalized = String(email).toLowerCase().trim();
  if (await User.exists({ email: normalized })) throw ApiError.conflict("Email is already registered");

  const raw = randomToken(24);
  const user = await User.create({
    firstName,
    lastName,
    email: normalized,
    contactNumber,
    password: randomToken(24), // never shared; the member sets their own
    role: "member",
    passwordResetToken: hashToken(raw),
    passwordResetExpires: new Date(Date.now() + SET_PASSWORD_HOURS * 60 * 60 * 1000),
  });

  const url = `${env.clientUrl}/reset-password?token=${raw}&email=${encodeURIComponent(user.email)}`;
  queueEmail({
    to: user.email,
    subject: `Welcome to ${env.gym.name}: set your password`,
    text: `Hi ${user.firstName}, your ${env.gym.name} account is ready. Set your password (link valid ${SET_PASSWORD_HOURS} hours): ${url}`,
    html:
      `<p>Hi ${escapeHtml(user.firstName)}, your ${escapeHtml(env.gym.name)} account is ready.</p>` +
      `<p>Set your password to see your QR pass, payments and attendance (link valid ${SET_PASSWORD_HOURS} hours):</p>` +
      `<p><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>`,
  });

  await recordAudit({ action: "register_walk_in_member", entity: "User", entityId: user._id, req });
  sendSuccess(res, {
    statusCode: 201,
    message: "Member registered. A set-password link was emailed to them.",
    data: { user },
  });
});

// POST /front-desk/sales  { memberId, planId, method?, referenceNumber?, promoCode? }
export const recordWalkInSale = asyncHandler(async (req, res) => {
  const { memberId, planId, method = "cash", referenceNumber, promoCode } = req.body;

  const member = await User.findOne({ _id: memberId, role: "member" });
  if (!member) throw ApiError.notFound("Member not found");
  if (member.status === "disabled") throw ApiError.badRequest("This member's account is disabled");

  const plan = await MembershipPlan.findOne({ _id: planId, isActive: true });
  if (!plan) throw ApiError.notFound("Plan not found or inactive");

  const promo = await resolvePromo(plan, { promoCode });
  const pricing = computePricing(plan, promo);

  const sub = await Subscription.create({
    member: member._id,
    plan: plan._id,
    promo: promo?._id || null,
    ...pricing,
    status: "pending",
  });
  const payment = await Payment.create({
    subscription: sub._id,
    member: member._id,
    amount: pricing.finalPrice,
    method,
    referenceNumber,
    status: "approved",
    source: "walk_in",
    reviewedBy: req.user._id,
    reviewedAt: new Date(),
  });

  const activated = await activateSubscription(sub);
  if (!activated) throw new Error("Failed to activate walk-in subscription");
  const { qrPass, receiptNumber } = await completePurchase({ payment, subscription: sub, member });
  payment.receiptNumber = receiptNumber;

  await recordAudit({
    action: "walk_in_sale",
    entity: "Payment",
    entityId: payment._id,
    meta: { member: String(member._id), plan: plan.name, amount: payment.amount, method },
    req,
  });

  await sub.populate(["plan", "promo"]);
  sendSuccess(res, {
    statusCode: 201,
    message: `Payment recorded. Receipt ${receiptNumber}.`,
    data: {
      member: { _id: member._id, firstName: member.firstName, lastName: member.lastName, email: member.email },
      subscription: sub,
      payment,
      qrPass,
    },
  });
});
