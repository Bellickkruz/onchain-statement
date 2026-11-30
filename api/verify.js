// POST /api/verify  { "address": "0x…", "chain": "base" }  ->  a challenge: send exactly this amount to yourself
// POST /api/verify  { "token": "<challenge>" }              ->  { ok: true, proof } once the self-send is onchain
import { checkChallenge, startChallenge } from "../core/verify.mjs";
import { send } from "./_util.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4000) return send(res, 413, { error: "Too large" });
  }
  try {
    const q = JSON.parse(body || "{}");
    const out = q.token ? await checkChallenge(q.token) : startChallenge(q.address, q.chain);
    send(res, 200, out, undefined, { "cache-control": "no-store" });
  } catch (e) {
    send(res, e.status >= 400 && e.status < 500 ? e.status : 502, { error: e.message || "Couldn't check right now" });
  }
}
