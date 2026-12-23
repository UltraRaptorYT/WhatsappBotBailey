import { createHash, timingSafeEqual } from "node:crypto";

export function bearerToken(req) {
  if (Object.hasOwn(req.query, "token")) return;
  return /^Bearer +([^\s,]+)$/i.exec(req.get("authorization") || "")?.[1];
}

export function secretsMatch(candidate, secret) {
  if (!candidate || !secret) return false;
  const digest = (value) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(candidate), digest(secret));
}

export function createAdminMiddleware(adminToken) {
  return function requireAdmin(req, res, next) {
    res.set("Cache-Control", "no-store");
    if (!secretsMatch(bearerToken(req), adminToken)) {
      res.set("WWW-Authenticate", "Bearer");
      return res.status(401).json({ ok: false, error: "Unauthorized" });
    }

    next();
  };
}

export function createRateLimit(maxRequests) {
  const windowMs = 60_000;
  let resetAt = 0;
  let requests = 0;

  return (_req, res, next) => {
    const now = Date.now();
    if (now >= resetAt) {
      resetAt = now + windowMs;
      requests = 0;
    }
    if (requests >= maxRequests) {
      res.set("Retry-After", String(Math.ceil((resetAt - now) / 1000)));
      return res.status(429).json({ ok: false, error: "Too many requests. Try again shortly." });
    }
    requests += 1;
    next();
  };
}
