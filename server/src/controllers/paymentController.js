import fs from "fs";
import path from "path";
import { uploadDir } from "../middleware/upload.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { sendSuccess, paginate } from "../utils/ApiResponse.js";
import Payment from "../models/Payment.js";
import Subscription from "../models/Subscription.js";
import cloudinary, { cloudinaryEnabled } from "../config/cloudinary.js";
import {
  activateSubscription,
  completePurchase,
  assignReceiptNumber,
} from "../services/membershipService.js";
import { sendReceiptPdf } from "../utils/receipt.js";
import { duringChange } from "../services/maintenanceService.js";
import { notify } from "../services/notificationService.js";
import { recordAudit } from "../middleware/audit.js";

export const submitPayment = asyncHandler(async (req, res) => {
  // `amount` from the client is intentionally ignored: the amount due is always
  // the server-computed subscription price.
  const { subscriptionId, method, referenceNumber } = req.body;

  const discardUpload = () => req.file && fs.unlink(req.file.path, () => {});

  const sub = await Subscription.findOne({ _id: subscriptionId, member: req.user._id });
  if (!sub) {
    discardUpload();
    throw ApiError.notFound("Subscription not found");
  }
  if (sub.status !== "pending") {
    discardUpload();
    throw ApiError.badRequest("This subscription is not awaiting payment");
  }
  if (!req.file) throw ApiError.badRequest("Proof of payment image is required");

  const alreadyPending = await Payment.exists({ subscription: sub._id, status: "pending" });
  if (alreadyPending) {
    discardUpload();
    throw ApiError.conflict(
      "A payment for this subscription is already awaiting review. Please wait for the admin's decision."
    );
  }

  let proofImage = `/uploads/${req.file.filename}`;
  let proofPublicId;
  if (cloudinaryEnabled) {
    const up = await cloudinary.uploader.upload(req.file.path, { folder: "gym/payments" });
    proofImage = up.secure_url;
    proofPublicId = up.public_id;
    fs.unlink(req.file.path, () => {});
  }

  const payment = await Payment.create({
    subscription: sub._id,
    member: req.user._id,
    amount: sub.finalPrice,
    method,
    referenceNumber,
    proofImage,
    proofPublicId,
    status: "pending",
  });

  sendSuccess(res, {
    statusCode: 201,
    message: "Payment submitted. Awaiting admin approval.",
    data: payment,
  });
});

export const listMyPayments = asyncHandler(async (req, res) => {
  const payments = await Payment.find({ member: req.user._id })
    .populate({ path: "subscription", populate: { path: "plan", select: "name" } })
    .sort({ createdAt: -1 });
  sendSuccess(res, { data: payments });
});

// ===== Admin =====
export const listPayments = asyncHandler(async (req, res) => {
  const { status } = req.query;
  const filter = {};
  if (status) filter.status = status;

  const { skip, limit, page } = paginate(req.query, req.query);
  const [items, total] = await Promise.all([
    Payment.find(filter)
      .populate("member", "firstName lastName email")
      .populate({ path: "subscription", populate: { path: "plan", select: "name price" } })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Payment.countDocuments(filter),
  ]);
  sendSuccess(res, { data: items, meta: { total, page, limit, pages: Math.ceil(total / limit) } });
});

export const getPayment = asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id)
    .populate("member", "firstName lastName email")
    .populate("subscription");
  if (!payment) throw ApiError.notFound("Payment not found");
  if (req.user.role !== "admin" && String(payment.member._id) !== String(req.user._id)) {
    throw ApiError.forbidden();
  }
  sendSuccess(res, { data: payment });
});

// GET /payments/:id/proof — streams a locally stored proof image to the payment's
// owner or an admin. (Uploads are no longer served publicly.)
export const getPaymentProof = asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id).select("member proofImage");
  if (!payment || !payment.proofImage) throw ApiError.notFound("Proof not found");
  if (req.user.role !== "admin" && String(payment.member) !== String(req.user._id)) {
    throw ApiError.forbidden();
  }

  if (/^https?:\/\//i.test(payment.proofImage)) return res.redirect(payment.proofImage);

  // basename() keeps the lookup inside the uploads folder.
  const filePath = path.join(uploadDir, path.basename(payment.proofImage));
  if (!fs.existsSync(filePath)) throw ApiError.notFound("Proof file is missing");
  res.set("Cache-Control", "private, no-store");
  res.sendFile(filePath);
});

// GET /payments/:id/receipt — PDF receipt for an approved payment.
// Available to the paying member, admins and front-desk staff.
export const getReceipt = asyncHandler(async (req, res) => {
  const found = await Payment.findById(req.params.id).select("member status receiptNumber");
  if (!found) throw ApiError.notFound("Payment not found");
  const isOwner = String(found.member) === String(req.user._id);
  if (!isOwner && !["admin", "staff"].includes(req.user.role)) throw ApiError.forbidden();
  if (found.status !== "approved") throw ApiError.badRequest("Receipts are available for approved payments only");

  // Payments approved before receipts existed get their number on first request.
  if (!found.receiptNumber) await duringChange(() => assignReceiptNumber(found._id));
  const payment = await Payment.findById(found._id)
    .populate("member", "firstName lastName email")
    .populate("reviewedBy", "firstName lastName")
    .populate({ path: "subscription", populate: [{ path: "plan", select: "name" }, { path: "promo", select: "promoName" }] });
  sendReceiptPdf(res, payment);
});

export const approvePayment = asyncHandler(async (req, res) => {
  const existing = await Payment.findById(req.params.id);
  if (!existing) throw ApiError.notFound("Payment not found");
  if (existing.status !== "pending") {
    throw ApiError.badRequest(`Payment was already ${existing.status}`);
  }

  const sub = await Subscription.findById(existing.subscription);
  if (!sub) throw ApiError.notFound("Subscription not found");
  if (sub.status !== "pending") {
    throw ApiError.badRequest(
      `This subscription is already ${sub.status}, so this payment can't activate it. Reject it instead.`
    );
  }

  // Claim the payment atomically: only one approval can ever win.
  const payment = await Payment.findOneAndUpdate(
    { _id: existing._id, status: "pending" },
    {
      $set: { status: "approved", reviewedBy: req.user._id, reviewedAt: new Date() },
      $unset: { rejectionReason: "" },
    },
    { returnDocument: "after" }
  ).populate("member");
  if (!payment) throw ApiError.conflict("Payment was already reviewed");

  const activated = await activateSubscription(sub);
  if (!activated) {
    // Subscription changed state in the meantime: undo the claim.
    await Payment.updateOne(
      { _id: payment._id, status: "approved" },
      { $set: { status: "pending" }, $unset: { reviewedBy: "", reviewedAt: "" } }
    );
    throw ApiError.conflict("Subscription is no longer awaiting payment");
  }
  const { qrPass, receiptNumber } = await completePurchase({ payment, subscription: sub, member: payment.member });
  payment.receiptNumber = receiptNumber;
  await recordAudit({ action: "approve_payment", entity: "Payment", entityId: payment._id, req });

  sendSuccess(res, {
    message: "Payment approved and membership activated",
    data: { payment, subscription: sub, qrPass },
  });
});

export const rejectPayment = asyncHandler(async (req, res) => {
  const { reason } = req.body;
  // Only pending payments can be rejected. Rejecting an approved payment used to
  // leave the membership it activated running, which made no sense.
  const payment = await Payment.findOneAndUpdate(
    { _id: req.params.id, status: "pending" },
    {
      $set: {
        status: "rejected",
        reviewedBy: req.user._id,
        reviewedAt: new Date(),
        rejectionReason: reason,
      },
    },
    { returnDocument: "after" }
  ).populate("member");
  if (!payment) {
    const exists = await Payment.findById(req.params.id).select("status");
    if (!exists) throw ApiError.notFound("Payment not found");
    throw ApiError.badRequest(`Payment was already ${exists.status}`);
  }

  await notify({
    user: payment.member,
    type: "payment_rejected",
    title: "Payment Rejected",
    message: `Your payment was rejected. ${reason || ""}`.trim(),
    email: true,
  });
  await recordAudit({ action: "reject_payment", entity: "Payment", entityId: payment._id, req });

  sendSuccess(res, { message: "Payment rejected", data: payment });
});
