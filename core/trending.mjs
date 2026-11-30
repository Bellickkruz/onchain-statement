// The coins floating in the background: what people traded and talked about most in 2026
// (CoinMarketCap/CoinGecko trading and search data, news coverage). Update this list each year.
// Icons are the coins' official images, loaded from CoinGecko's public market data; we never redraw them.
import { getJson } from "./http.mjs";

export const TRENDING_2026 = [
  { symbol: "BTC", why: "Most traded coin of 2026" },
  { symbol: "ETH", why: "Top traded" },
  { symbol: "SOL", why: "Home of the 2026 memecoin rally" },
  { symbol: "HYPE", why: "Hyperliquid, trending all year" },
  { symbol: "XRP", why: "Top 6 by 2026 trading volume" },
  { symbol: "BNB", why: "Top traded" },
  { symbol: "PENGU", why: "Pudgy Penguins, CoinGecko's most searched" },
  { symbol: "PUMP", why: "Pump.fun passed $1B revenue" },
  { symbol: "PENGUIN", why: "January's viral Pump.fun meme" },
  { symbol: "MUMU", why: "Best ROI of 2026" },
  { symbol: "BONK", why: "Solana meme leader" },
  { symbol: "WIF", why: "Solana meme leader" },
  { symbol: "PEPE", why: "Top 3 meme by market cap" },
  { symbol: "DOGE", why: "Biggest meme by market cap" },
  { symbol: "TRUMP", why: "Top Solana meme" },
  { symbol: "FARTCOIN", why: "Top Solana meme" },
  { symbol: "SPX", why: "Top 10 meme" },
  { symbol: "PIPPIN", why: "2026's AI meme" },
  { symbol: "TAO", why: "Most searched in March" },
];

let cache = null;
let cachedAt = 0;

// [{ symbol, name, image, why }] — image is null if CoinGecko couldn't be reached (the page then shows the ticker).
export async function trendingCoins() {
  if (cache && Date.now() - cachedAt < 12 * 3600e3) return cache;
  const symbols = TRENDING_2026.map((c) => c.symbol.toLowerCase()).join(",");
  const headers = process.env.COINGECKO_API_KEY ? { "x-cg-demo-api-key": process.env.COINGECKO_API_KEY } : {};
  let rows = [];
  try {
    rows = await getJson(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&symbols=${symbols}&include_tokens=top&per_page=100`, { headers, timeoutMs: 8000 });
  } catch {
    rows = [];
  }
  // Several tokens can share a ticker; keep the biggest one.
  const best = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const k = String(r.symbol ?? "").toUpperCase();
    if (!best.has(k) || (r.market_cap ?? 0) > (best.get(k).market_cap ?? 0)) best.set(k, r);
  }
  const out = TRENDING_2026.map((c) => {
    const r = best.get(c.symbol);
    const image = typeof r?.image === "string" && /^https:\/\/(assets|coin-images)\.coingecko\.com\//.test(r.image) ? r.image : null;
    return { symbol: c.symbol, name: r?.name ?? c.symbol, image, why: c.why };
  });
  if (out.some((c) => c.image)) {
    cache = out;
    cachedAt = Date.now();
  }
  return out;
}
