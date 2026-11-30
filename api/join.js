// POST /api/join  { "share": "<signed share token>", "proofs": { "0x…": "<ownership proof>" } }  ->  puts that wallet on the Biggest Fish board
import { joinBoard } from "../core/board.mjs";
import { send } from "./_util.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4000) return send(res, 413, { error: "Too large" });
  }
  try {
    const { share, proofs } = JSON.parse(body || "{}");
    send(res, 200, await joinBoard(share, proofs && typeof proofs === "object" ? proofs : {}));
  } catch (e) {
    send(res, e.status ?? 400, { error: e.message || "Couldn't join the leaderboard", ...(e.unproven ? { unproven: e.unproven } : {}) });
  }
}
