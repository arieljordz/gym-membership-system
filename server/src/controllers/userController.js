import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { sendSuccess, paginate } from "../utils/ApiResponse.js";
import User from "../models/User.js";
import env from "../config/env.js";
import { recordAudit } from "../middleware/audit.js";
import { escapeRegex } from "../utils/html.js";
import { issueSession, revokeAllSessions } from "../services/sessionService.js";

export const getMe = asyncHandler(async (req, res) =>
  sendSuccess(res, { data: { user: req.user } })
);

export const updateMe = asyncHandler(async (req, res) => {
  const allowed = ["firstName", "lastName", "gender", "birthdate", "contactNumber", "address", "avatar"];
  allowed.forEach((f) => {
    if (req.body[f] !== undefined) req.user[f] = req.body[f];
  });
  await req.user.save();
  sendSuccess(res, { message: "Profile updated", data: { user: req.user } });
});

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select("+password");
  if (!(await user.comparePassword(currentPassword))) {
    throw ApiError.badRequest("Current password is incorrect");
  }
  user.password = newPassword;
  await user.save();

  // Sign out every other device, then give this device a fresh session.
  await revokeAllSessions(user._id);
  const { accessToken, refreshToken } = await issueSession(user);
  res.cookie("refreshToken", refreshToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.isProd,
    path: "/api/auth",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  sendSuccess(res, {
    message: "Password changed successfully",
    data: { accessToken, refreshToken },
  });
});

// ===== Admin =====
export const listUsers = asyncHandler(async (req, res) => {
  const { role, search, status } = req.query;
  const filter = {};
  if (role) filter.role = role;
  if (status) filter.status = status;
  if (search) {
    // Escape so characters like "(" or "+" are matched literally instead of
    // breaking the query (or building a pathological regex).
    const re = new RegExp(escapeRegex(String(search).slice(0, 100)), "i");
    filter.$or = [{ firstName: re }, { lastName: re }, { email: re }];
  }
  const { skip, limit, page } = paginate(req.query, req.query);
  const [items, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);
  sendSuccess(res, {
    data: items,
    meta: { total, page, limit, pages: Math.ceil(total / limit) },
  });
});

export const getUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound("User not found");
  sendSuccess(res, { data: { user } });
});

export const updateUser = asyncHandler(async (req, res) => {
  const { role, status } = req.body;
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound("User not found");

  // An admin can't demote or disable themselves, so the system always keeps
  // at least one working admin account.
  const isSelf = String(user._id) === String(req.user._id);
  if (isSelf && ((role && role !== "admin") || status === "disabled")) {
    throw ApiError.badRequest("You cannot change your own role or disable your own account");
  }

  const roleChanged = Boolean(role) && role !== user.role;
  const disabled = status === "disabled" && user.status !== "disabled";
  if (role) user.role = role;
  if (status) user.status = status;
  await user.save();
  // Existing sessions carry the old role/state: force a fresh sign-in.
  if (roleChanged || disabled) await revokeAllSessions(user._id);
  await recordAudit({ action: "update_user", entity: "User", entityId: user._id, meta: { role, status }, req });
  sendSuccess(res, { message: "User updated", data: { user } });
});

export const deleteUser = asyncHandler(async (req, res) => {
  if (String(req.params.id) === String(req.user._id)) {
    throw ApiError.badRequest("You cannot delete your own account");
  }
  const user = await User.findByIdAndDelete(req.params.id);
  if (!user) throw ApiError.notFound("User not found");
  await recordAudit({ action: "delete_user", entity: "User", entityId: req.params.id, req });
  sendSuccess(res, { message: "User deleted" });
});
