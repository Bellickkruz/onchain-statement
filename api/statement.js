// GET /api/statement?address=0x…&from=2026-01-01&to=2026-12-31&ref=0x…  (address "demo" for the sample wallet)
import { createHash } from "node:crypto";
import { buildStatement } from "../core/statement.mjs";
import { recordReferral, referralCount } from "../core/board.mjs";
import { query, send } from "./_util.js";

// An anonymous visitor fingerprint (hashed, never stored raw) used only to stop referral farming.
function visitor(req) {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "").split(",")[0].trim();
  const ua = String(req.headers["user-agent"] ?? "");
  const salt = process.env.SHARE_SECRET || "local";
  const h = (s) => createHash("sha256").update(`${salt}:${s}`).digest("hex").slice(0, 20);
  return { id: h(`${ip}|${ua}`), net: h(ip) };
}

export default async function handler(req, res) {
  const q = query(req);
  try {
    const s = await buildStatement(q.get("address"), { from: q.get("from") || undefined, to: q.get("to") || undefined });
    try {
      if (q.get("ref")) s.referred = await recordReferral(s, q.get("ref"), visitor(req));
      s.referrals = s.source === "live" ? await referralCount(s.address) : 0;
    } catch {
      s.referrals = null; // the statement still works if the leaderboard store is down
    }
    send(res, 200, s, undefined, { "cache-control": "no-store" });
  } catch (e) {
    const status = e.status >= 400 && e.status < 600 ? e.status : 502;
    send(res, status, { error: e.message || "Something went wrong" }, undefined, { "cache-control": "no-store" });
  }
}
