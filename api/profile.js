// POST /api/profile  { "wallets": ["0x…"], "proofs": { "0x…": "<ownership proof>" }, "name": "bellick" }
// Sets the display name shown on the leaderboard and on shared cards. Needs a proof for every wallet.
import { saveProfile } from "../core/profiles.mjs";
import { send } from "./_util.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 8000) return send(res, 413, { error: "Too large" });
  }
  try {
    const q = JSON.parse(body || "{}");
    send(res, 200, await saveProfile({ wallets: q.wallets, proofs: q.proofs, name: q.name, x: q.x, avatar: q.avatar, share: q.share }), undefined, { "cache-control": "no-store" });
  } catch (e) {
    send(res, e.status >= 400 && e.status < 500 ? e.status : 502, { error: e.message || "Couldn't save that right now", ...(e.unproven ? { unproven: e.unproven } : {}) });
  }
}
