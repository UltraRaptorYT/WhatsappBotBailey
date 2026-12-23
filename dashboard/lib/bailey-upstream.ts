export function baileyOrigin() {
  try {
    const url = new URL(process.env.BAILEY_API_ORIGIN || "");
    const localHttp = process.env.NODE_ENV !== "production" && url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((!localHttp && url.protocol !== "https:") || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function fetchBailey(target: URL, adminToken: string, method: string, payload?: unknown) {
  return fetch(target, {
    method,
    headers: {
      Authorization: `Bearer ${adminToken}`,
      ...(method === "POST" ? { "Content-Type": "application/json" } : {})
    },
    body: method === "POST" ? JSON.stringify(payload ?? {}) : undefined,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(target.pathname === "/send/group" || target.pathname === "/groups" ? 60_000 : 30_000)
  });
}
