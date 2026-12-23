import { baileyOrigin, fetchBailey } from "@/lib/bailey-upstream";
import { dashboardAdminToken, dashboardJson } from "@/lib/dashboard-auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const adminToken = await dashboardAdminToken();
  if (!adminToken) return dashboardJson({ ok: false, error: "Sign in to the dashboard to view the QR code" }, 401);
  const origin = baileyOrigin();
  if (!origin) return dashboardJson({ ok: false, error: "Bailey API origin is not configured" }, 503);
  const json = new URL(request.url).searchParams.get("format") === "json";

  try {
    const upstream = await fetchBailey(new URL(json ? "/qr?format=json" : "/qr", origin), adminToken, "GET");
    if (!upstream.ok) {
      return dashboardJson({ ok: false, error: "Bailey could not provide the QR code" }, upstream.status);
    }
    if (json) return dashboardJson(await upstream.json());
    if (!upstream.headers.get("content-type")?.startsWith("text/html")) throw new Error();
    return new Response(await upstream.text(), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch {
    return dashboardJson({ ok: false, error: "Could not reach Bailey" }, 502);
  }
}
