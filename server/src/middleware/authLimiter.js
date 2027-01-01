import rateLimit from "express-rate-limit";

// One limit for everything that checks a password or a one-time link: wrong
// tries on the backup page and on the sign-in page count together.
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
});

export default authLimiter;
