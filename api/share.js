// GET /s/<token>  ->  a small page whose preview on X is the statement card.
import { readShare } from "../core/share.mjs";
import { isCode, refCodeFor, shareToken } from "../core/links.mjs";
import { tierByKey } from "../core/tiers.mjs";
import { money } from "../core/card.mjs";
import { query, send, siteUrl } from "./_util.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export default async function handler(req, res) {
  const q = query(req);
  const param = q.get("d") ?? new URL(req.url, "http://x").pathname.split("/s/")[1] ?? "";
  const token = await shareToken(param).catch(() => null);
  const card = readShare(token);
  // Referral code only, never an address (old ?ref=0x… links fall back to the card owner's code).
  const ref = isCode(q.get("r")) ? q.get("r") : card?.w && !card.demo ? refCodeFor(card.w) : "";
  const site = siteUrl(req);
  if (!card) return send(res, 404, `<!doctype html><meta http-equiv="refresh" content="0;url=${esc(site)}/">`, "text/html; charset=utf-8");
  const tier = tierByKey(card.t);
  const title = `Onchain Wrapped ${card.p}: ${card.a} is a ${tier.name}`;
  const desc = `${money(card.v)} volume · ${Number(card.x).toLocaleString("en-US")} transactions · top chain ${card.c}. Get your wallet's statement.`;
  const img = isCode(param) ? `${site}/api/card?id=${param}` : `${site}/api/card?d=${encodeURIComponent(token)}`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(img)}">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#061334;font-family:system-ui,sans-serif;color:#fff;text-align:center}img{width:min(92vw,900px);border-radius:20px;box-shadow:0 20px 60px #0008}a{display:inline-block;margin-top:24px;background:#d4ff3a;color:#0b1020;font-weight:800;padding:14px 26px;border-radius:999px;text-decoration:none}</style>
</head><body><main><img src="${esc(img)}" alt="${esc(title)}"><br><a href="${esc(site)}/${ref ? `?r=${esc(ref)}` : ""}">Get your own statement →</a></main></body></html>`;
  send(res, 200, html, "text/html; charset=utf-8", { "cache-control": "public, max-age=3600" });
}
