// Floor prices for NFTs a wallet holds, from OpenSea (needs OPENSEA_API_KEY; free and instant).
//   contract -> collection slug:  GET /api/v2/chain/{chain}/contract/{address}
//   slug -> floor:                GET /api/v2/collections/{slug}/stats   (total.floor_price, total.floor_price_symbol)
import { getJson, pool } from "./http.mjs";

const API = "https://api.opensea.io/api/v2";
// Our chain keys -> OpenSea's chain names.
const OS_CHAIN = { ethereum: "ethereum", base: "base", arbitrum: "arbitrum", optimism: "optimism", polygon: "matic", bnb: "bsc" };
// Floor currencies -> DefiLlama ids, to turn floors into dollars.
const CURRENCY = { ETH: "coingecko:ethereum", WETH: "coingecko:ethereum", POL: "coingecko:polygon-ecosystem-token", MATIC: "coingecko:polygon-ecosystem-token", BNB: "coingecko:binancecoin", WBNB: "coingecko:binancecoin" };

export const openseaEnabled = (env = process.env) => !!env.OPENSEA_API_KEY;

// held: [{ chain, contract, name, count }]  ->  same rows with floor, floorSymbol, floorUsd, valueUsd, slug
export async function fetchFloors(held, { max = 25 } = {}) {
  const key = process.env.OPENSEA_API_KEY;
  if (!key || !held.length) return held;
  const headers = { "x-api-key": key };
  const todo = held.filter((h) => OS_CHAIN[h.chain] && /^0x[0-9a-f]{40}$/.test(h.contract)).sort((a, b) => b.count - a.count).slice(0, max);
  const floors = new Map();
  await pool(todo, 4, async (h) => {
    try {
      const c = await getJson(`${API}/chain/${OS_CHAIN[h.chain]}/contract/${h.contract}`, { headers, timeoutMs: 8000 });
      const slug = c?.collection;
      if (!slug) return;
      const st = await getJson(`${API}/collections/${encodeURIComponent(slug)}/stats`, { headers, timeoutMs: 8000 });
      const floor = Number(st?.total?.floor_price);
      const symbol = String(st?.total?.floor_price_symbol || "ETH").toUpperCase();
      if (floor > 0 && CURRENCY[symbol]) floors.set(`${h.chain}:${h.contract}`, { slug, floor, symbol });
    } catch {
      /* no floor for this one */
    }
  });
  if (!floors.size) return held;
  const ids = [...new Set([...floors.values()].map((f) => CURRENCY[f.symbol]))];
  const prices = await getJson(`https://coins.llama.fi/prices/current/${ids.join(",")}`, { timeoutMs: 8000 }).catch(() => null);
  return held.map((h) => {
    const f = floors.get(`${h.chain}:${h.contract}`);
    const px = f && prices?.coins?.[CURRENCY[f.symbol]]?.price;
    if (!f || !px) return h;
    const floorUsd = f.floor * px;
    return { ...h, slug: f.slug, floor: f.floor, floorSymbol: f.symbol, floorUsd, valueUsd: floorUsd * h.count };
  });
}

// NFTs a wallet holds on one chain, with OpenSea's cached images (more reliable than raw IPFS links).
export async function fetchOpenseaNfts(chain, address) {
  const key = process.env.OPENSEA_API_KEY;
  if (!key || !OS_CHAIN[chain]) return [];
  const body = await getJson(`${API}/chain/${OS_CHAIN[chain]}/account/${address}/nfts?limit=50`, { headers: { "x-api-key": key }, timeoutMs: 10000 }).catch(() => null);
  return (body?.nfts ?? []).filter((n) => !n.is_disabled && !n.is_nsfw).map((n) => ({
    chain,
    contract: String(n.contract ?? "").toLowerCase(),
    tokenId: String(n.identifier ?? ""),
    name: String(n.name || `${n.collection ?? "NFT"} #${n.identifier ?? ""}`).slice(0, 80),
    collection: String(n.collection ?? "").slice(0, 60),
    image: n.display_image_url || n.image_url || null,
    opensea: n.opensea_url || null,
  }));
}
