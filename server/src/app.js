import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import compression from "compression";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import env from "./config/env.js";
import routes from "./routes/index.js";
import { notFound, errorHandler } from "./middleware/error.js";
import { refuseDuringRestore } from "./middleware/maintenance.js";
import { checkOrigin } from "./middleware/origin.js";
import { cloudflareVisitorIp } from "./middleware/visitorIp.js";
import {
  defaultClientDir,
  hasBuild,
  isApiPath,
  isMalformed,
  pageHelmetOptions,
  serveFrontend,
} from "./middleware/frontend.js";

const app = express();

// In production this server also serves the built client, when there is one.
// Without a build, and in development, it is API-only.
const clientDir = env.clientDist || defaultClientDir;
const servesFrontend = env.isProd && hasBuild(clientDir);

const apiHelmet = helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } });
const pageHelmet = helmet(pageHelmetOptions);

app.set("trust proxy", env.trustProxy);
if (env.cloudflareIp) app.use(cloudflareVisitorIp);
if (env.nodeEnv === "development") app.use(morgan("dev"));
app.use((req, res, next) => {
  const malformed = isMalformed(req);
  const helmetFor = servesFrontend && !malformed && !isApiPath(req) ? pageHelmet : apiHelmet;
  helmetFor(req, res, (err) => {
    if (err) return next(err);
    return malformed ? notFound(req, res) : next();
  });
});
app.use(compression());

// Before the CORS check and the API rate limit: neither applies to pages and files.
if (servesFrontend) app.use(serveFrontend(clientDir));

app.use("/api", checkOrigin);
app.use(cors({ origin: env.clientUrl, credentials: true, exposedHeaders: ["X-Data-Version"] }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api", apiLimiter);

// Payment proofs are NOT served statically: they're available only through
// the authenticated GET /api/payments/:id/proof endpoint.

app.use("/api", refuseDuringRestore, routes);

app.get("/", (_req, res) =>
  res.json({ success: true, message: "Gym Membership Information System API", health: "/api/health" })
);

app.use(notFound);
app.use(errorHandler);

export default app;
