// Chains covered. One 0x address works on all of them.
//   source: "blockscout" (Blockscout's universal API with BLOCKSCOUT_API_KEY; without a key, the per-chain
//           explorers, which only work for light local use), "etherscan" (needs ETHERSCAN_API_KEY), "ankr" (needs ANKR_API_KEY)
//   llama: DefiLlama price prefix for tokens; native: the gas coin's DefiLlama id.
// Hyperliquid's trading side (HyperCore) isn't an EVM chain; it lives in hyperliquid.mjs.
export const CHAINS = {
  ethereum: { key: "ethereum", chainId: 1, name: "Ethereum", source: "blockscout", blockscout: "https://eth.blockscout.com", llama: "ethereum", native: { symbol: "ETH", id: "coingecko:ethereum" }, explorer: "https://etherscan.io/tx/", l2: false, routescan: true, ankr: "eth" },
  base: { key: "base", chainId: 8453, name: "Base", source: "blockscout", blockscout: "https://base.blockscout.com", ankr: "base", paidOnBlockscout: true, llama: "base", native: { symbol: "ETH", id: "coingecko:ethereum" }, explorer: "https://basescan.org/tx/", l2: true },
  arbitrum: { key: "arbitrum", chainId: 42161, name: "Arbitrum", source: "blockscout", blockscout: "https://arbitrum.blockscout.com", llama: "arbitrum", native: { symbol: "ETH", id: "coingecko:ethereum" }, explorer: "https://arbiscan.io/tx/", l2: true, ankr: "arbitrum" },
  optimism: { key: "optimism", chainId: 10, name: "Optimism", source: "blockscout", blockscout: "https://optimism.blockscout.com", llama: "optimism", native: { symbol: "ETH", id: "coingecko:ethereum" }, explorer: "https://optimistic.etherscan.io/tx/", l2: true, ankr: "optimism" },
  polygon: { key: "polygon", chainId: 137, name: "Polygon", source: "blockscout", blockscout: "https://polygon.blockscout.com", ankr: "polygon", paidOnBlockscout: true, llama: "polygon", native: { symbol: "POL", id: "coingecko:polygon-ecosystem-token" }, explorer: "https://polygonscan.com/tx/", l2: true },
  robinhood: { key: "robinhood", chainId: 4663, name: "Robinhood Chain", source: "blockscout", blockscout: "https://robinhoodchain.blockscout.com", llama: "robinhood", native: { symbol: "ETH", id: "coingecko:ethereum" }, explorer: "https://robinhoodchain.blockscout.com/tx/", l2: true },
  bnb: { key: "bnb", chainId: 56, name: "BNB Chain", source: "ankr", ankr: "bsc", llama: "bsc", native: { symbol: "BNB", id: "coingecko:binancecoin" }, explorer: "https://bscscan.com/tx/", l2: true },
  solana: { key: "solana", name: "Solana", source: "helius", svm: true, llama: "solana", native: { symbol: "SOL", id: "coingecko:solana" }, explorer: "https://solscan.io/tx/", l2: true },
  hyperevm: { key: "hyperevm", name: "HyperEVM", source: "etherscan", chainId: 999, llama: "hyperliquid", native: { symbol: "HYPE", id: "coingecko:hyperliquid" }, explorer: "https://hyperevmscan.io/tx/", l2: true },
};

// Pseudo-chain for Hyperliquid's order book (perps + spot), so it can sit in the same tables.
export const HYPERCORE = { key: "hypercore", name: "Hyperliquid", explorer: "https://app.hyperliquid.xyz/explorer/tx/", l2: true };

export const chainInfo = (key) => CHAINS[key] ?? (key === "hypercore" ? HYPERCORE : { key, name: key, explorer: "", l2: true });

// Base and Polygon are "featured" chains on Blockscout's universal API (paid plans only), and their own
// explorers refuse servers, so on a hosted server with BLOCKSCOUT_API_KEY they are read from Ankr
// (off until ANKR_API_KEY is set). Locally, with no Blockscout key, their explorers still work.
export function sourceOf(c, env = process.env) {
  if (c.paidOnBlockscout && (env.ANKR_API_KEY || env.BLOCKSCOUT_API_KEY)) return "ankr";
  return c.source;
}

// A chain is on when its data source is available (keys are optional and switch chains on).
export function enabledChains(env = process.env) {
  return Object.values(CHAINS).filter((c) => { const s = sourceOf(c, env); return s === "blockscout" || (s === "ankr" && env.ANKR_API_KEY) || (s === "etherscan" && env.ETHERSCAN_API_KEY && (c.key !== "hyperevm" || env.ETHERSCAN_PAID)) || (s === "helius" && env.HELIUS_API_KEY); }).map((c) => c.key);
}
export const disabledChains = (env = process.env) => Object.keys(CHAINS).filter((k) => !enabledChains(env).includes(k));

export const isEvmAddress = (s) => typeof s === "string" && /^0x[0-9a-fA-F]{40}$/.test(s);
// Solana addresses are base58 and case-sensitive: never lowercase them.
export const isSolAddress = (s) => typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
export const isWalletAddress = (s) => isEvmAddress(s) || isSolAddress(s);
// The form we store and compare: EVM lowercased, Solana exactly as given.
export const normAddress = (s) => (isEvmAddress(String(s)) ? String(s).toLowerCase() : String(s ?? "").trim());
// Which chains an address can live on.
export const chainsFor = (address, env = process.env) => enabledChains(env).filter((k) => (isSolAddress(address) ? CHAINS[k].svm : !CHAINS[k].svm));

const STABLES = new Set(["USDC", "USDT", "DAI", "USDC.E", "USDBC", "USDE", "PYUSD", "FDUSD", "GHO", "USDS", "CRVUSD", "LUSD", "FRAX", "TUSD", "EURC", "USDT0", "USD₮0", "BUSD", "USDH", "USD1"]);
export const isStable = (symbol) => STABLES.has(String(symbol ?? "").toUpperCase());

// Scam airdrop tokens put links and bait in their names. Never count them.
export const SPAM_WORDS = /(https?:|www\.|\.com|\.io|\.xyz|\.org|\.net|t\.me|claim|airdrop|visit|reward|voucher|bonus|\$\s?\d)/i;
