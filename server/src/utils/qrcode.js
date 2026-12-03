import crypto from "crypto";
import QRCode from "qrcode";
import env from "../config/env.js";

// Deterministic, key-sorted JSON so signatures are reproducible.
const canonical = (obj) =>
  JSON.stringify(
    Object.keys(obj)
      .sort()
      .reduce((acc, k) => {
        acc[k] = obj[k];
        return acc;
      }, {})
  );

// Returns the original payload plus an HMAC signature (`sig`).
export const signQrPayload = (payload) => {
  const sig = crypto
    .createHmac("sha256", env.qrSecret)
    .update(canonical(payload))
    .digest("hex");
  return { ...payload, sig };
};

// Verifies the signature and returns true if valid, false otherwise.
export const verifyQrSignature = (signed) => {
  if (!signed || typeof signed !== "object") return false;

  const { sig, ...payload } = signed;
  // SHA-256 HMAC hex digest is always 64 hex chars. Reject anything else up
  // front: timingSafeEqual throws when buffer lengths differ.
  if (typeof sig !== "string" || !/^[0-9a-f]{64}$/i.test(sig)) return false;

  const expected = crypto
    .createHmac("sha256", env.qrSecret)
    .update(canonical(payload))
    .digest("hex");

  return crypto.timingSafeEqual(
    Buffer.from(sig, "hex"),
    Buffer.from(expected, "hex")
  );
};

// ----- Rotating ("live") QR codes -----
//
// The QR text is  G2:<pass code>:<window>:<otp>  where window = floor(unix seconds / 30)
// and otp = first 20 hex chars of HMAC-SHA256(pass secret, "<code>:<window>").
// The member's app computes it locally every 30 s (so it works offline); a
// screenshot stops working about a minute later.
export const QR_WINDOW_SECONDS = 30;
export const QR_ALLOWED_DRIFT_WINDOWS = 2; // ±60 s for phone clock drift

export const currentQrWindow = (now = Date.now()) => Math.floor(now / 1000 / QR_WINDOW_SECONDS);

export const rotatingOtp = (secret, code, window) =>
  crypto.createHmac("sha256", secret).update(`${code}:${window}`).digest("hex").slice(0, 20);

// Parses "G2:<code>:<window>:<otp>"; returns null for anything else.
export const parseRotatingQr = (text) => {
  if (typeof text !== "string") return null;
  const m = /^G2:(GYM-[0-9A-F]+):(\d{1,12}):([0-9a-f]{20})$/i.exec(text.trim());
  if (!m) return null;
  return { code: m[1].toUpperCase(), window: Number(m[2]), otp: m[3].toLowerCase() };
};

// True if `otp` is valid for `window`, and `window` is close enough to now.
export const verifyRotatingOtp = (secret, { code, window, otp }, now = Date.now()) => {
  if (!secret) return false;
  if (Math.abs(window - currentQrWindow(now)) > QR_ALLOWED_DRIFT_WINDOWS) return false;
  const expected = rotatingOtp(secret, code, window);
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(otp));
};

// Encodes any string into a PNG data URL.
export const generateQrDataUrl = (text) =>
  QRCode.toDataURL(text, { errorCorrectionLevel: "M", margin: 1, width: 320 });

export const parseQrText = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};
