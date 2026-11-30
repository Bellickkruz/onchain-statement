// Shared helpers for the API routes. Plain Node req/res, so they run on Vercel and in the local server alike.
export function send(res, status, body, type = "application/json; charset=utf-8", extra = {}) {
  res.statusCode = status;
  res.setHeader("content-type", type);
  res.setHeader("x-content-type-options", "nosniff");
  for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

export const query = (req) => new URL(req.url, "http://localhost").searchParams;

// The public address of the site, for links inside tweets and cards.
export function siteUrl(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  const host = req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost:3000";
  const proto = req.headers["x-forwarded-proto"] ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
