// GET /api/coins  ->  this year's trending coins with their official icons (for the background scene)
import { trendingCoins } from "../core/trending.mjs";
import { send } from "./_util.js";

export default async function handler(req, res) {
  send(res, 200, await trendingCoins(), undefined, { "cache-control": "public, s-maxage=43200" });
}
