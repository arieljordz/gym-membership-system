import PDFDocument from "pdfkit";
import env from "../config/env.js";

const peso = (n) =>
  `PHP ${Number(n || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-PH", { year: "numeric", month: "short", day: "numeric" }) : "-";
const fmtDateTime = (d) =>
  d
    ? new Date(d).toLocaleString("en-PH", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "-";
const titleCase = (s) => String(s || "-").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Streams a one-page PDF receipt for an approved payment.
 * `payment` must have member, subscription (with plan, promo) and reviewedBy populated.
 */
export const sendReceiptPdf = (res, payment) => {
  const doc = new PDFDocument({ size: "A5", margin: 36 });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="receipt-${payment.receiptNumber}.pdf"`);
  doc.pipe(res);

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const sub = payment.subscription || {};
  const member = payment.member || {};

  // Header
  doc.font("Helvetica-Bold").fontSize(16).text(env.gym.name, { align: "center" });
  doc.font("Helvetica").fontSize(8).fillColor("#555");
  if (env.gym.address) doc.text(env.gym.address, { align: "center" });
  if (env.gym.contact) doc.text(env.gym.contact, { align: "center" });
  doc.fillColor("#000").moveDown(0.6);
  doc.font("Helvetica-Bold").fontSize(12).text("OFFICIAL RECEIPT", { align: "center" });
  doc.moveDown(0.6);

  const row = (label, value, bold = false) => {
    const y = doc.y;
    doc.font("Helvetica").fontSize(9).fillColor("#555").text(label, left, y, { width: width * 0.42 });
    doc
      .font(bold ? "Helvetica-Bold" : "Helvetica")
      .fillColor("#000")
      .text(String(value ?? "-"), left + width * 0.42, y, { width: width * 0.58, align: "right" });
    doc.moveDown(0.35);
  };
  const rule = () => {
    doc.moveDown(0.2).moveTo(left, doc.y).lineTo(left + width, doc.y).strokeColor("#ccc").stroke();
    doc.moveDown(0.5);
  };

  row("Receipt No.", payment.receiptNumber, true);
  row("Date", fmtDateTime(payment.reviewedAt || payment.createdAt));
  row("Received from", `${member.firstName || ""} ${member.lastName || ""}`.trim() || "-");
  row("Email", member.email);
  rule();

  row("Membership plan", sub.plan?.name);
  row("Coverage", `${fmtDate(sub.startDate)} – ${fmtDate(sub.endDate)}`);
  row("Base price", peso(sub.basePrice ?? payment.amount));
  if (sub.discountAmount) {
    row(`Discount${sub.promo?.promoName ? ` (${sub.promo.promoName})` : ""}`, `- ${peso(sub.discountAmount)}`);
  }
  rule();

  doc.fontSize(11);
  row("AMOUNT PAID", peso(payment.amount), true);
  row("Payment method", titleCase(payment.method));
  if (payment.referenceNumber) row("Reference no.", payment.referenceNumber);
  row("Channel", payment.source === "walk_in" ? "Front desk" : "Online");
  if (payment.reviewedBy) row("Received by", `${payment.reviewedBy.firstName} ${payment.reviewedBy.lastName}`);

  doc.moveDown(1.2);
  doc
    .font("Helvetica")
    .fontSize(8)
    .fillColor("#777")
    .text("Thank you for training with us!", left, doc.y, { width, align: "center" });
  doc.end();
};
