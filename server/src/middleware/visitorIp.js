import { isIP } from "net";

// Uses the visitor address Cloudflare reports as req.ip, for the request limits
// and the audit log. Only for hosts where every request comes through Cloudflare
// (such as Render): it replaces the header, so visitors can't fake it there.
export const cloudflareVisitorIp = (req, _res, next) => {
  const ip = req.headers["cf-connecting-ip"];
  if (isIP(ip)) Object.defineProperty(req, "ip", { value: ip, configurable: true });
  next();
};

export default cloudflareVisitorIp;
