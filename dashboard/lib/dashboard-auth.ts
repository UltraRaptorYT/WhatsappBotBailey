import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const secureCookies = process.env.NODE_ENV === "production";
const cookieName = secureCookies ? "__Host-bailey-session" : "bailey-session";
const sessionLifetime = 8 * 60 * 60;
const noStore = { "Cache-Control": "no-store" };

export function dashboardJson(body: unknown, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { ...noStore, ...headers } });
}

export function sameOrigin(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  const host = request.headers.get("host") || url.host;
  return (!site || site === "same-origin") && (!origin || origin === `${url.protocol}//${host}`);
}

function equal(left: string, right: string) {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(left), digest(right));
}

function sessionSignature(expires: string, adminToken: string) {
  return createHmac("sha256", adminToken).update(`bailey-dashboard-session-v1:${expires}`).digest("base64url");
}

export async function dashboardAdminToken() {
  const adminToken = process.env.ADMIN_TOKEN;
  const value = (await cookies()).get(cookieName)?.value;
  if (!adminToken || !value) return null;

  const match = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!match || Number(match[1]) <= Math.floor(Date.now() / 1000)) return null;
  return equal(match[2], sessionSignature(match[1], adminToken)) ? adminToken : null;
}

export async function signIn(candidate: string) {
  const adminToken = process.env.ADMIN_TOKEN;
  if (!adminToken || !equal(candidate, adminToken)) return false;
  const expires = String(Math.floor(Date.now() / 1000) + sessionLifetime);
  await writeSessionCookie(`${expires}.${sessionSignature(expires, adminToken)}`, sessionLifetime);
  return true;
}

export async function signOut() {
  await writeSessionCookie("", 0);
}

async function writeSessionCookie(value: string, maxAge: number) {
  (await cookies()).set(cookieName, value, {
    httpOnly: true,
    secure: secureCookies,
    sameSite: "strict",
    path: "/",
    maxAge
  });
}

export function createRateLimit(maxRequests: number) {
  let resetAt = 0;
  const counts = new Map<string, number>();
  return (client: string | null) => {
    const now = Date.now();
    if (now >= resetAt) {
      resetAt = now + 60_000;
      counts.clear();
    }
    const key = client && (counts.has(client) || counts.size < 10_000) ? client : "";
    const requests = counts.get(key) ?? 0;
    if (requests >= maxRequests) {
      return dashboardJson({ ok: false, error: "Too many requests. Try again shortly." }, 429, {
        "Retry-After": String(Math.ceil((resetAt - now) / 1000))
      });
    }
    counts.set(key, requests + 1);
    return null;
  };
}
