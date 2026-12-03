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
