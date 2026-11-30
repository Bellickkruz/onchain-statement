// Ocean tiers by total volume (money in + money out, in USD) over the statement period.
// The deeper the tier, the deeper the water on the card.
export const TIERS = [
  { key: "plankton", name: "Plankton", min: 0, line: "Just here for the vibes." },
  { key: "shrimp", name: "Shrimp", min: 100, line: "Small, but always in the water." },
  { key: "crab", name: "Crab", min: 1_000, line: "Moving sideways. Never leaving." },
  { key: "octopus", name: "Octopus", min: 10_000, line: "A tentacle in every pool." },
  { key: "fish", name: "Fish", min: 50_000, line: "Swimming with purpose." },
  { key: "dolphin", name: "Dolphin", min: 100_000, line: "Smart money. Playful moves." },
  { key: "shark", name: "Shark", min: 500_000, line: "Smells liquidity from miles away." },
  { key: "whale", name: "Whale", min: 1_000_000, line: "When you move, charts move." },
  { key: "humpback", name: "Humpback", min: 10_000_000, line: "The ocean is your order book." },
];

export function tierFor(volumeUsd) {
  let t = TIERS[0];
  for (const x of TIERS) if (volumeUsd >= x.min) t = x;
  const i = TIERS.indexOf(t);
  const next = TIERS[i + 1] ?? null;
  return { ...t, level: i + 1, of: TIERS.length, next: next ? { name: next.name, needUsd: next.min - volumeUsd } : null };
}

export const tierByKey = (key) => TIERS.find((t) => t.key === key) ?? TIERS[0];

// Fun badges earned from the statement. Order = priority; the card shows the first three.
export const BADGES = {
  og: { name: "OG", line: "Onchain before 2021" },
  diamond: { name: "Diamond Hands", line: "Kept over 80% of what came in" },
  hopper: { name: "Chain Hopper", line: "Active on 4+ chains" },
  stacker: { name: "Stablecoin Stacker", line: "Over half your volume in stables" },
  degen: { name: "Degen", line: "Touched 30+ different tokens" },
  guzzler: { name: "Gas Guzzler", line: "Burned over $250 on gas" },
  spender: { name: "Big Spender", line: "Sent out more than came in" },
  l2: { name: "L2 Native", line: "90%+ of transactions off mainnet" },
  grinder: { name: "Daily Grinder", line: "Active on 100+ days" },
  fresh: { name: "Fresh Wallet", line: "First transaction this period" },
  perps: { name: "Perp Degen", line: "100+ trades on Hyperliquid" },
  printer: { name: "Profit Printer", line: "Over $1K realized trading profit" },
  stocks: { name: "Stock Hodler", line: "Active on Robinhood Chain" },
  meme: { name: "Memecoin Degen", line: "Traded 10+ memecoins" },
  tenx: { name: "10x Hunter", line: "Sold a memecoin for 10x+ what you paid" },
  bags: { name: "Bag Holder", line: "Sold under 20% of the memecoins you bought" },
  bot: { name: "Bot Trader", line: "Traded through a Telegram bot" },
  collector: { name: "Collector", line: "Bought or minted 10+ NFTs" },
  flipper: { name: "Flipper", line: "Sold 5+ NFTs at a profit overall" },
  minter: { name: "Minter", line: "Minted 10+ NFTs" },
  jpeg: { name: "Diamond JPEG Hands", line: "Collected NFTs and sold none" },
};

export function badgesFor(s) {
  const out = [];
  const year = (ts) => new Date(ts * 1000).getUTCFullYear();
  if (s.onchainSince && year(s.onchainSince) < 2021) out.push("og");
  const mc = s.memecoins, n = s.nfts;
  if (mc?.bestMultiple >= 10 && mc.best?.boughtUsd >= 20) out.push("tenx");
  if (s.trading?.realizedPnlUsd > 1000) out.push("printer");
  if (n && n.sold >= 5 && n.netUsd > 0) out.push("flipper");
  if (mc?.tokens >= 10) out.push("meme");
  if (s.bots?.length) out.push("bot");
  if (n && n.bought + n.minted >= 10) out.push("collector");
  if (n && n.minted >= 10) out.push("minter");
  if (n && n.bought + n.minted >= 5 && n.sold === 0) out.push("jpeg");
  if (mc && mc.boughtUsd >= 200 && mc.soldUsd < mc.boughtUsd * 0.2) out.push("bags");
  if (s.trading?.trades >= 100) out.push("perps");
  if (s.inUsd >= 100 && s.outUsd <= s.inUsd * 0.2) out.push("diamond");
  if (s.chainsActive >= 4) out.push("hopper");
  if (s.volumeUsd >= 100 && s.stableUsd / s.volumeUsd > 0.5) out.push("stacker");
  if (s.tokensTouched >= 30) out.push("degen");
  if (s.gasUsd > 250) out.push("guzzler");
  if (s.outUsd > s.inUsd * 1.1 && s.outUsd >= 100) out.push("spender");
  if (s.txCount >= 20 && s.l2Share >= 0.9) out.push("l2");
  if (s.chains?.some((c) => c.key === "robinhood" && c.activity > 0)) out.push("stocks");
  if (s.activeDays >= 100) out.push("grinder");
  if (s.onchainSince && s.onchainSince >= s.from) out.push("fresh");
  return out;
}
