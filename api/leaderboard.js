// GET /api/leaderboard  ->  { volume: [...], referrers: [...] } for the current year
import { leaderboard } from "../core/board.mjs";
import { send } from "./_util.js";

export default async function handler(req, res) {
  try {
    send(res, 200, await leaderboard(50), undefined, { "cache-control": "public, s-maxage=60" });
  } catch (e) {
    send(res, 502, { error: "The leaderboard is unavailable right now." });
  }
}
