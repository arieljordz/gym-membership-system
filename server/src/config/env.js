import dotenv from "dotenv";

dotenv.config();

// The gym's local time zone. Day boundaries (today's check-ins, report date
// filters, dashboard charts) and cron schedules all use it, regardless of the
// host's clock (cloud hosts usually run on UTC). Setting process.env.TZ here,
// before any dates are created, makes Node's local-time Date methods use it.
const timezone = process.env.APP_TIMEZONE || "Asia/Manila";
try {
  new Intl.DateTimeFormat("en-US", { timeZone: timezone });
} catch {
  throw new Error(`Invalid APP_TIMEZONE "${timezone}" (use an IANA name like "Asia/Manila")`);
}
process.env.TZ = timezone;

// How many proxies the host puts in front of this server. The request limits and
// the audit log use it to find the visitor's own address: too low and visitors
// share a proxy's address, too high and they can fake theirs. On hosts behind
// Cloudflare, "cf-connecting-ip" uses the address Cloudflare reports instead.
const cloudflareIp = /^cf-connecting-ip$/i.test(process.env.TRUST_PROXY || "");
const trustProxy = cloudflareIp ? 1 : Number(process.env.TRUST_PROXY || 1);
if (!Number.isInteger(trustProxy) || trustProxy < 0) {
  throw new Error(`Invalid TRUST_PROXY "${process.env.TRUST_PROXY}" (use a whole number like 1, or cf-connecting-ip)`);
}

const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProd: process.env.NODE_ENV === "production",
  isTest: process.env.NODE_ENV === "test",
  timezone,
  trustProxy,
  cloudflareIp,
  port: parseInt(process.env.PORT || "5000", 10),
  // No trailing slash: it is compared with the browser's Origin header and
  // put in front of paths in email links.
  clientUrl: (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/+$/, ""),
  // Folder with the built client; empty means client/dist. Tests point it elsewhere.
  clientDist: process.env.CLIENT_DIST || "",
  mongoUri: process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/gym_membership",
  // The size limit of the database plan, such as 512 for Atlas's free one. Lets a
  // restore refuse in time when the old and new data don't fit together.
  databaseLimitMb: Number(process.env.DATABASE_LIMIT_MB) || 0,
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || "dev_access_secret_change_me",
    refreshSecret: process.env.JWT_REFRESH_SECRET || "dev_refresh_secret_change_me",
    accessExpires: process.env.JWT_ACCESS_EXPIRES || "15m",
    refreshExpires: process.env.JWT_REFRESH_EXPIRES || "7d",
  },
  qrSecret: process.env.QR_SECRET || "dev_qr_secret_change_me",
  // Accept the old fixed (non-rotating) QR codes too, e.g. for printed cards.
  // Off by default: fixed codes can be screenshotted and shared.
  qrStaticAllowed: /^(1|true|yes)$/i.test(process.env.QR_STATIC_ALLOWED || ""),
  smtp: {
    host: process.env.SMTP_HOST || "",
    port: parseInt(process.env.SMTP_PORT || "587", 10),
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
  },
  emailFrom: process.env.EMAIL_FROM || "Gym Membership <jordzdevelopment@gmail.com>",
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || "",
    apiKey: process.env.CLOUDINARY_API_KEY || "",
    apiSecret: process.env.CLOUDINARY_API_SECRET || "",
  },
  admin: {
    email: process.env.ADMIN_EMAIL || "admin@demo.test",
    password: process.env.ADMIN_PASSWORD || "Admin@12345",
  },
  // Shown on receipts and emails.
  gym: {
    name: process.env.GYM_NAME || "FitZone Gym",
    address: process.env.GYM_ADDRESS || "",
    contact: process.env.GYM_CONTACT || "",
  },
};

// In production, refuse to start with missing or development-default secrets:
// anyone who knows the defaults could forge JWTs and QR passes.
if (env.isProd) {
  const required = {
    MONGODB_URI: process.env.MONGODB_URI,
    CLIENT_URL: process.env.CLIENT_URL,
    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,
    QR_SECRET: process.env.QR_SECRET,
  };
  const problems = Object.entries(required)
    .filter(([, v]) => !v || /change_me/i.test(v))
    .map(([k]) => k);
  for (const k of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "QR_SECRET"]) {
    if (required[k] && required[k].length < 32 && !problems.includes(k)) problems.push(`${k} (min 32 chars)`);
  }
  if (env.jwt.accessSecret === env.jwt.refreshSecret) problems.push("JWT_ACCESS_SECRET must differ from JWT_REFRESH_SECRET");
  if (problems.length) {
    throw new Error(`Refusing to start in production. Missing or insecure env vars: ${problems.join(", ")}`);
  }
}

export default env;
