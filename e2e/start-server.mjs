// Starts the app the way it runs in production (the server serving the built
// client) on its own port, with its own freshly seeded database.
//
// Needs a local MongoDB server: TEST_MONGO_URL (default mongodb://127.0.0.1:27017).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { BASE_URL, PORT } from "./settings.mjs";

const root = path.resolve(import.meta.dirname, "..");
const clientDist = path.join(root, "e2e/.output/client");
const mongoUrl = (process.env.TEST_MONGO_URL || "mongodb://127.0.0.1:27017").replace(/\/+$/, "");

// Every setting that could reach a real service is set here, also when empty,
// so that server/.env can't fill it in.
Object.assign(process.env, {
  PORT: String(PORT),
  CLIENT_URL: BASE_URL,
  CLIENT_DIST: clientDist,
  MONGODB_URI: `${mongoUrl}/gym_e2e`,
  TRUST_PROXY: "1",
  JWT_ACCESS_SECRET: "e2e_access_secret_only_for_local_test_runs",
  JWT_REFRESH_SECRET: "e2e_refresh_secret_only_for_local_test_runs",
  JWT_ACCESS_EXPIRES: "15m",
  JWT_REFRESH_EXPIRES: "7d",
  QR_SECRET: "e2e_qr_secret_only_for_local_test_runs",
  QR_STATIC_ALLOWED: "false",
  APP_TIMEZONE: "Asia/Manila",
  ADMIN_EMAIL: "admin@demo.test",
  ADMIN_PASSWORD: "Admin@12345",
  SMTP_HOST: "",
  SMTP_USER: "",
  SMTP_PASS: "",
  CLOUDINARY_CLOUD_NAME: "",
  CLOUDINARY_API_KEY: "",
  CLOUDINARY_API_SECRET: "",
});

const run = (args, cwd, env) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${args[0]} failed (exit code ${code})`))));
  });

const seed = async () => {
  // The seeder refuses remote databases, so it goes before anything else that
  // changes data. It also refuses production mode.
  await run(["src/seed/seed.js"], path.join(root, "server"), { NODE_ENV: "test" });
  // The seeder leaves these behind from earlier runs.
  const mongoose = createRequire(path.join(root, "server/package.json"))("mongoose");
  const conn = await mongoose.createConnection(process.env.MONGODB_URI).asPromise();
  await Promise.all(["notifications", "auditlogs", "jobruns"].map((name) => conn.collection(name).deleteMany({})));
  await conn.close();
};

const build = () =>
  run(
    ["node_modules/vite/bin/vite.js", "build", "--outDir", clientDist, "--emptyOutDir", "--logLevel", "warn"],
    path.join(root, "client"),
    { NODE_ENV: "production", VITE_API_URL: "/api" }
  );

await Promise.all([seed(), build()]);

process.env.NODE_ENV = "production";
await import("../server/server.js");
