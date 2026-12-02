// GET /u/<name>  ->  a public profile page: avatar, name, X handle (not verified), tier, rank and latest card.
import * as store from "../core/store.mjs";
import { profileByName, publicProfile } from "../core/profiles.mjs";
import { rankOf } from "../core/board.mjs";
import { refCodeFor } from "../core/links.mjs";
import { tierByKey } from "../core/tiers.mjs";
import { money } from "../core/card.mjs";
import { query, send, siteUrl } from "./_util.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export default async function handler(req, res) {
  const q = query(req);
  const name = decodeURIComponent(q.get("n") ?? new URL(req.url, "http://x").pathname.split("/u/")[1] ?? "");
  const site = siteUrl(req);
  const p = await profileByName(name).catch(() => null);
  if (!p) return send(res, 404, `<!doctype html><meta charset="utf-8"><title>Not found</title><body style="font-family:system-ui;background:#061334;color:#fff;display:grid;place-items:center;min-height:100vh"><p>No profile called “${esc(name)}”. <a style="color:#d4ff3a" href="${esc(site)}/">Get your statement →</a></p>`, "text/html; charset=utf-8");

  // Where they stand on this year's board (whichever of their wallets holds the entry).
  const y = new Date().getUTCFullYear();
  let entry = null;
  for (const w of p.wallets) if ((await store.zscore(`lb:vol:${y}`, w)) != null) { entry = w; break; }
  const volume = entry ? await store.zscore(`lb:vol:${y}`, entry) : null;
  const rank = entry ? await rankOf(entry) : null;
  let stats = null;
  try { stats = entry ? JSON.parse((await store.get(`prof:${entry}`)) ?? "null") : null; } catch { stats = null; }
  const tier = tierByKey(stats?.tier ?? p.best);
  const pub = await publicProfile(p.name).catch(() => null);
  const referrals = pub?.referrals ?? 0;
  const avatar = p.avatar ?? tier.key;
  const ref = p.wallets[0] ? refCodeFor(p.wallets[0]) : "";
  const img = p.share ? `${site}/api/card?id=${p.share}` : null;
  const title = `${p.name} on Onchain Statement: ${tier.name}${rank ? `, #${rank} Biggest Fish ${y}` : ""}`;
  const desc = volume ? `${money(volume)} volume this year${stats?.x ? ` · ${Number(stats.x).toLocaleString("en-US")} transactions` : ""}. What sea creature are you?` : "What sea creature are you? Get your wallet's account statement.";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta property="og:type" content="profile"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
${img ? `<meta property="og:image" content="${esc(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${esc(img)}">` : `<meta name="twitter:card" content="summary">`}
<meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}">
<style>
@font-face{font-family:"Archivo Black";src:url("/fonts/ArchivoBlack-Regular.ttf");font-display:swap}@font-face{font-family:Poppins;src:url("/fonts/Poppins-Regular.ttf");font-display:swap}
body{margin:0;min-height:100vh;background:radial-gradient(ellipse 120% 90% at 50% 0%,#1b4bb0 0%,#0b2a6b 35%,#04081f 100%);color:#fff;font-family:Poppins,system-ui,sans-serif}
.wrap{max-width:900px;margin:0 auto;padding:40px 20px 60px;text-align:center}
.av{width:220px;height:187px;margin:10px auto 0;display:block}
h1{font-family:"Archivo Black",sans-serif;font-size:clamp(40px,8vw,72px);margin:10px 0 0;word-break:break-word}
.x{opacity:.85;margin-top:6px}.x small{opacity:.7}
.stats{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin:26px 0}
.stat{background:#ffffff14;border:1px solid #ffffff25;border-radius:16px;padding:14px 20px;min-width:150px}
.stat b{display:block;font-family:"Archivo Black",sans-serif;font-size:28px;color:#d4ff3a}.stat span{font-size:13px;opacity:.75;letter-spacing:1px;text-transform:uppercase}
.card{width:100%;max-width:820px;border-radius:20px;box-shadow:0 20px 60px #0008;margin-top:10px}
.cta{display:inline-block;margin-top:30px;background:#d4ff3a;color:#0b1020;font-weight:800;padding:14px 26px;border-radius:999px;text-decoration:none}
.home{display:block;margin-top:16px;color:#fff;opacity:.7}
</style><script>window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };</script><script defer src="/_vercel/insights/script.js"></script></head><body><main class="wrap">
<img class="av" src="/creatures/${esc(avatar)}.svg" alt="${esc(tierByKey(avatar).name)}">
<h1>${esc(p.name)}</h1>
${p.x ? `<p class="x"><a style="color:#d4ff3a" href="https://x.com/${esc(p.x)}" rel="nofollow noopener" target="_blank">@${esc(p.x)}</a> <small>(not verified)</small></p>` : ""}
<div class="stats">
  <div class="stat"><span>Tier</span><b>${esc(tier.name)}</b></div>
  ${rank ? `<div class="stat"><span>Biggest Fish ${y}</span><b>#${rank}</b></div>` : ""}
  ${volume ? `<div class="stat"><span>Volume</span><b>${esc(money(volume))}</b></div>` : ""}
  ${stats?.c ? `<div class="stat"><span>Top chain</span><b>${esc(stats.c)}</b></div>` : ""}
  <div class="stat"><span>Referrals</span><b>${referrals}</b></div>
  <div class="stat"><span>Daily streak</span><b>🔥 ${pub?.streak ?? 0}</b></div>
  <div class="stat"><span>XP</span><b>${(pub?.xp ?? 0).toLocaleString("en-US")}</b></div>
</div>
${img ? `<img class="card" src="${esc(img)}" alt="${esc(p.name)}'s Onchain Wrapped card">` : ""}
<a class="cta" href="${esc(site)}/${ref ? `?r=${esc(ref)}` : ""}">What sea creature are you? →</a>
<a class="home" href="${esc(site)}/#leaderboard">See the leaderboard</a>
</main></body></html>`;
  send(res, 200, html, "text/html; charset=utf-8", { "cache-control": "public, max-age=120" });
}
