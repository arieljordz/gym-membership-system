import env from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

// In production, refuse API requests that a browser sends from another site.
// CORS alone only hides the response; the request would still run. Requests
// without an Origin header (same-site GETs, health checks) are let through.
export const checkOrigin = (req, _res, next) => {
  const { origin } = req.headers;
  if (env.isProd && origin && origin !== env.clientUrl) {
    return next(ApiError.forbidden("Requests from this site are not allowed"));
  }
  next();
};

export default checkOrigin;
