export function createAdminMiddleware(adminToken) {
  return function requireAdmin(req, res, next) {
    const header = req.get("authorization") || "";
    const bearerToken = header.startsWith("Bearer ") ? header.slice(7) : null;
    const queryToken = req.query.token;
    const token = bearerToken || queryToken;

    if (!adminToken || token !== adminToken) {
      return res.status(401).json({ ok: false, error: "Unauthorized" });
    }

    next();
  };
}
