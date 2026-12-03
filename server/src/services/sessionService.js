import jwt from "jsonwebtoken";
import User from "../models/User.js";
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  randomToken,
  hashToken,
} from "../utils/token.js";

// Most devices a user can stay signed in on at once; the oldest is dropped.
const MAX_SESSIONS = 10;
// After a refresh token is rotated, it keeps working this long so that two
// tabs refreshing at the same moment don't sign each other out.
const ROTATION_GRACE_MS = 30 * 1000;

// Signs a new access/refresh token pair and records the refresh token as a session.
export const issueSession = async (user) => {
  const payload = { sub: String(user._id), role: user.role };
  const accessToken = signAccessToken(payload);
  // jti makes every refresh token unique, even two issued in the same second.
  const refreshToken = signRefreshToken({ ...payload, jti: randomToken(16) });
  const expiresAt = new Date(jwt.decode(refreshToken).exp * 1000);

  await User.updateOne({ _id: user._id }, { $pull: { refreshSessions: { expiresAt: { $lte: new Date() } } } });
  await User.updateOne(
    { _id: user._id },
    { $push: { refreshSessions: { $each: [{ tokenHash: hashToken(refreshToken), expiresAt }], $slice: -MAX_SESSIONS } } }
  );

  return { accessToken, refreshToken };
};

// Exchanges a refresh token for a new pair. Returns null if the token is
// invalid, revoked, expired, or belongs to a disabled/deleted account.
export const rotateSession = async (refreshToken) => {
  let decoded;
  try {
    decoded = verifyRefreshToken(refreshToken);
  } catch {
    return null;
  }

  const now = new Date();
  const tokenHash = hashToken(refreshToken);
  const user = await User.findOne({
    _id: decoded.sub,
    refreshSessions: { $elemMatch: { tokenHash, expiresAt: { $gt: now } } },
  });
  if (!user || user.status === "disabled") return null;

  // Shorten the old session to the grace window (only if it isn't already shorter).
  const graceUntil = new Date(now.getTime() + ROTATION_GRACE_MS);
  await User.updateOne(
    { _id: user._id, refreshSessions: { $elemMatch: { tokenHash, expiresAt: { $gt: graceUntil } } } },
    { $set: { "refreshSessions.$.expiresAt": graceUntil } }
  );

  return { user, ...(await issueSession(user)) };
};

// Revokes a single session (logout on this device).
export const revokeSession = async (refreshToken) => {
  if (!refreshToken) return;
  let decoded;
  try {
    decoded = verifyRefreshToken(refreshToken);
  } catch {
    return;
  }
  await User.updateOne(
    { _id: decoded.sub },
    { $pull: { refreshSessions: { tokenHash: hashToken(refreshToken) } } }
  );
};

// Signs the user out on every device.
export const revokeAllSessions = (userId) =>
  User.updateOne({ _id: userId }, { $set: { refreshSessions: [] } });
