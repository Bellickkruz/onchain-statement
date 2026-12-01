// GET  /api/stats  ->  usage totals (no addresses).
// POST /api/stats  ->  counts this page visit (once per visitor per day, by a salted hash).
import { createHash } from "node:crypto";
import { countVisit, stats } from "../core/stats.mjs";
import { send } from "./_util.js";

function visitorId(req) {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "").split(",")[0].trim();
  const ua = String(req.headers["user-agent"] ?? "");
  return createHash("sha256").update(`${process.env.SHARE_SECRET || "local"}:${ip}|${ua}`).digest("hex").slice(0, 20);
}

export default async function handler(req, res) {
  try {
    if (req.method === "POST") {
      await countVisit(visitorId(req));
      return send(res, 204, "");
    }
    send(res, 200, await stats(), undefined, { "cache-control": "no-store" });
  } catch (e) {
    send(res, 502, { error: e.message || "Stats unavailable" });
  }
}
