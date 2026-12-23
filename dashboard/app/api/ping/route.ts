import { baileyOrigin, fetchBailey } from "@/lib/bailey-upstream";
import { dashboardAdminToken, dashboardJson, sameOrigin } from "@/lib/dashboard-auth";

export const runtime = "nodejs";
export const maxDuration = 65;

const allowedPaths = new Map([
  ["GET", new Set(["/health", "/status", "/queue", "/groups"])],
  ["POST", new Set([
    "/send", "/send/group", "/session/reset", "/queue", "/queue/start", "/queue/pause",
    "/queue/settings", "/queue/requeue", "/queue/remove", "/queue/clear"
  ])]
]);

export async function POST(request: Request) {
  if (!sameOrigin(request)) return dashboardJson({ ok: false, error: "Forbidden" }, 403);
  const adminToken = await dashboardAdminToken();
  if (!adminToken) return dashboardJson({ ok: false, error: "Sign in to the dashboard" }, 401);
  const origin = baileyOrigin();
  if (!origin) return dashboardJson({ ok: false, error: "Bailey API origin is not configured" }, 503);

  const body = await request.json().catch(() => null);
  const { path, method, payload } = body ?? {};
  if (!allowedPaths.get(method)?.has(path) || Object.hasOwn(body, "url")) {
    return dashboardJson({ ok: false, error: "Unsupported Bailey API request" }, 400);
  }

  const startedAt = Date.now();
  try {
    const upstream = await fetchBailey(new URL(path, origin), adminToken, method, payload);
    const data = await upstream.json().catch(() => null);
    if (upstream.ok && data === null) {
      return dashboardJson({ ok: false, error: "Bailey returned an invalid response" }, 502);
    }
    const headers: Record<string, string> = {};
    const retryAfter = upstream.headers.get("retry-after");
    if (retryAfter && /^\d+$/.test(retryAfter)) headers["Retry-After"] = retryAfter;
    return dashboardJson({
      ok: upstream.ok,
      status: upstream.status,
      statusText: upstream.statusText,
      latencyMs: Date.now() - startedAt,
      data
    }, upstream.status, headers);
  } catch (error) {
    return dashboardJson({
      ok: false,
      error: error instanceof Error && error.name === "TimeoutError" ? "Request timed out" : "Could not reach Bailey",
      latencyMs: Date.now() - startedAt
    }, 502);
  }
}
