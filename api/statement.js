// GET /api/statement?address=0x…&from=2026-01-01&to=2026-12-31&ref=<referral code>  (address "demo" for the sample wallet)
import { createHash } from "node:crypto";
import { buildStatement } from "../core/statement.mjs";
import { recordReferral, referralCount } from "../core/board.mjs";
import { refOwner, saveRefCode, saveShare } from "../core/links.mjs";
import { noteStatement, profileOfWallet } from "../core/profiles.mjs";
import { countStatement } from "../core/stats.mjs";
import * as store from "../core/store.mjs";
import { readShare, signShare } from "../core/share.mjs";
import { query, send } from "./_util.js";

// An anonymous visitor fingerprint (hashed, never stored raw) used only to stop referral farming.
function visitor(req) {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "").split(",")[0].trim();
  const ua = String(req.headers["user-agent"] ?? "");
  const salt = process.env.SHARE_SECRET || "local";
  const h = (s) => createHash("sha256").update(`${salt}:${s}`).digest("hex").slice(0, 20);
  return { id: h(`${ip}|${ua}`), net: h(ip) };
}

// Statements are cached for 10 minutes so repeat views and shares don't re-hit the explorers.
const cache = new Map();
const TTL = 10 * 60 * 1000;
// Shared cache: the same wallets and dates are served from the store for 6 hours, across every server
// instance, so repeat views, shares and tab switches don't spend explorer credits.
const SHARED_TTL = 6 * 60 * 60;
async function cachedStatement(address, opts) {
  const key = `${String(address)}|${opts.from ?? ""}|${opts.to ?? ""}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return structuredClone(hit.s);
  const skey = `stmt:${createHash("sha256").update(key).digest("hex").slice(0, 32)}`;
  try {
    const stored = await store.get(skey);
    if (stored) {
      const s = typeof stored === "string" ? JSON.parse(stored) : stored;
      cache.set(key, { at: Date.now(), s: structuredClone(s) });
      return s;
    }
  } catch { /* store down: build it */ }
  const s = await buildStatement(address, opts);
  if (!s.errors?.length) {
    if (cache.size > 200) cache.delete(cache.keys().next().value);
    cache.set(key, { at: Date.now(), s: structuredClone(s) });
    if (s.source === "live") store.setEx(skey, JSON.stringify(s), SHARED_TTL).catch(() => {});
  }
  return s;
}

export default async function handler(req, res) {
  const q = query(req);
  try {
    const s = await cachedStatement(q.get("address"), { from: q.get("from") || undefined, to: q.get("to") || undefined });
    try {
      const referrer = q.get("ref") ? await refOwner(q.get("ref")) : null;
      if (referrer) s.referred = await recordReferral(s, referrer, visitor(req));
      s.referrals = s.source === "live" ? await referralCount(s.address) : 0;
      // A profile name replaces the ENS/address on the card.
      if (s.source === "live") {
        const p = await profileOfWallet(s.address);
        if (p?.name) {
          s.profileName = p.name;
          s.profile = { name: p.name, x: p.x, avatar: p.avatar, best: p.best };
          const card = readShare(s.share);
          if (card) s.share = signShare({ ...card, a: p.name });
          await noteStatement(s.address, s.share);
        }
      }
      // Short codes for public links, so they never show wallet addresses.
      s.shareId = await saveShare(s.share);
      if (s.source === "live") {
        s.refCode = await saveRefCode(s.address);
        await countStatement();
      }
    } catch {
      s.referrals = null; // the statement still works if the leaderboard store is down
    }
    send(res, 200, s, undefined, { "cache-control": "no-store" });
  } catch (e) {
    const status = e.status >= 400 && e.status < 600 ? e.status : 502;
    send(res, status, { error: e.message || "Something went wrong" }, undefined, { "cache-control": "no-store" });
  }
}
