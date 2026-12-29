// Shared setup for API tests. Each test file runs in its own process (node --test)
// and gets its own throwaway database, dropped at the end.
//
// Needs a MongoDB server: TEST_MONGO_URL (default mongodb://127.0.0.1:27017).
import fs from "fs";
import path from "path";

const MONGO_URL = (process.env.TEST_MONGO_URL || "mongodb://127.0.0.1:27017").replace(/\/+$/, "");

export const PASSWORD = "Passw0rd123";

// `env` overrides variables before the app loads, e.g. to test production mode.
export const setupTestApp = async (env = {}) => {
  const dbName = `gym_test_${process.pid}_${Date.now()}`;
  process.env.NODE_ENV = "test";
  process.env.MONGODB_URI = `${MONGO_URL}/${dbName}`;
  // Cloudinary/SMTP off: proofs stay local, emails are only logged. Set to ""
  // (not deleted) so dotenv can't fill them in from a developer's .env.
  for (const k of ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET", "SMTP_USER", "SMTP_PASS"]) {
    process.env[k] = "";
  }
  delete process.env.APP_TIMEZONE; // tests assume the default (Asia/Manila)
  Object.assign(process.env, env);

  const { default: mongoose } = await import("mongoose");
  const { default: app } = await import("../src/app.js");
  const { uploadDir } = await import("../src/middleware/upload.js");
  const models = {
    User: (await import("../src/models/User.js")).default,
    MembershipPlan: (await import("../src/models/MembershipPlan.js")).default,
    Subscription: (await import("../src/models/Subscription.js")).default,
    Payment: (await import("../src/models/Payment.js")).default,
    AttendanceLog: (await import("../src/models/AttendanceLog.js")).default,
    QRPass: (await import("../src/models/QRPass.js")).default,
    Notification: (await import("../src/models/Notification.js")).default,
    JobRun: (await import("../src/models/JobRun.js")).default,
  };

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  await Promise.all(Object.values(models).map((m) => m.init())); // build indexes
  const server = app.listen(0);
  const root = `http://127.0.0.1:${server.address().port}`;
  const uploads = [];

  const call = async (method, urlPath, token, body) => {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const r = await fetch(`${root}/api${urlPath}`, { method, headers, body: payload, redirect: "manual" });
    const ct = r.headers.get("content-type") || "";
    const json = ct.includes("json") ? await r.json() : null;
    if (json?.data?.proofImage) uploads.push(json.data.proofImage);
    return { status: r.status, ct, body: json };
  };

  const makeUser = (role, email, extra = {}) =>
    models.User.create({ firstName: role, lastName: "Test", email, password: PASSWORD, role, ...extra });

  const login = async (email, password = PASSWORD) => {
    const r = await call("POST", "/auth/login", null, { email, password });
    if (r.status !== 200) throw new Error(`login ${email} failed: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body.data;
  };

  const makePlan = (overrides = {}) =>
    models.MembershipPlan.create({
      name: `Plan ${Math.random().toString(36).slice(2, 8)}`,
      type: "monthly",
      durationDays: 30,
      price: 1000,
      ...overrides,
    });

  const proofForm = (subscriptionId, extra = {}) => {
    const fd = new FormData();
    fd.append("subscriptionId", String(subscriptionId));
    fd.append("method", "gcash");
    for (const [k, v] of Object.entries(extra)) fd.append(k, v);
    fd.append("proof", new Blob([Buffer.from("89504e470d0a1a0a", "hex")], { type: "image/png" }), "p.png");
    return fd;
  };

  // Subscribe `memberToken` to `plan`, pay, and have `adminToken` approve.
  const activeMembership = async (memberToken, adminToken, plan) => {
    const sub = (await call("POST", "/subscriptions", memberToken, { planId: plan._id })).body.data;
    const pay = (await call("POST", "/payments", memberToken, proofForm(sub._id))).body.data;
    const r = await call("PATCH", `/payments/${pay._id}/approve`, adminToken);
    if (r.status !== 200) throw new Error(`approve failed: ${JSON.stringify(r.body)}`);
    return { sub: r.body.data.subscription, payment: r.body.data.payment, qrPass: r.body.data.qrPass };
  };

  // The live QR string the member app shows right now (or `windowOffset` windows away).
  const liveQr = async (passLike, windowOffset = 0) => {
    const { currentQrWindow, rotatingOtp } = await import("../src/utils/qrcode.js");
    const pass = await models.QRPass.findOne(passLike.code ? { code: passLike.code } : { _id: passLike._id }).select("+secret");
    const w = currentQrWindow() + windowOffset;
    return `G2:${pass.code}:${w}:${rotatingOtp(pass.secret, pass.code, w)}`;
  };

  const close = async () => {
    for (const p of uploads) {
      if (p && !/^https?:/.test(p)) fs.rmSync(path.join(uploadDir, path.basename(p)), { force: true });
    }
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  };

  return { root, call, login, makeUser, makePlan, proofForm, activeMembership, liveQr, models, close };
};
