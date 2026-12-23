import { createRateLimit, dashboardAdminToken, dashboardJson, sameOrigin, signIn, signOut } from "@/lib/dashboard-auth";

export const runtime = "nodejs";
const limitSignIn = createRateLimit(30);

export async function GET() {
  return dashboardJson({ ok: Boolean(await dashboardAdminToken()) });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return dashboardJson({ ok: false, error: "Forbidden" }, 403);
  if (!process.env.ADMIN_TOKEN) {
    return dashboardJson({ ok: false, error: "Dashboard authentication is not configured" }, 503);
  }
  const client = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : null;
  const limited = limitSignIn(client);
  if (limited) return limited;

  const token = /^Bearer +([^\s,]+)$/i.exec(request.headers.get("authorization") || "")?.[1];
  if (!token || !await signIn(token)) {
    return dashboardJson({ ok: false, error: "Invalid admin token" }, 401);
  }
  return dashboardJson({ ok: true });
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return dashboardJson({ ok: false, error: "Forbidden" }, 403);
  await signOut();
  return dashboardJson({ ok: true });
}
