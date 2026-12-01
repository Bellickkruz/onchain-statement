// GET /api/card?id=<share id> (or ?d=<signed share token>)  ->  1200x630 PNG card
import { cardPng } from "../core/card.mjs";
import { readShare } from "../core/share.mjs";
import { shareToken } from "../core/links.mjs";
import { query, send, siteUrl } from "./_util.js";

export default async function handler(req, res) {
  const q = query(req);
  const card = readShare(await shareToken(q.get("id") ?? q.get("d")).catch(() => null));
  if (!card) return send(res, 400, { error: "This card link is invalid or was edited." });
  const png = await cardPng(card, { site: new URL(siteUrl(req)).host });
  send(res, 200, png, "image/png", { "cache-control": "public, max-age=31536000, immutable" });
}
