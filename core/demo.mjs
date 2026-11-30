// A made-up wallet so the app works offline and anyone can try it: type "demo".
export const DEMO_ADDRESS = "0xd3e0000000000000000000000000000000000d3e";

function rng(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const ASSETS = {
  ETH: { id: "coingecko:ethereum", symbol: "ETH", name: "ETH", price: 3200 },
  USDC: { id: "base:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", symbol: "USDC", name: "USD Coin", price: 1 },
  DEGEN: { id: "base:0x4ed4e862860bed51a9570b96d89af5e1b0efefed", symbol: "DEGEN", name: "Degen", price: 0.006 },
  ARB: { id: "arbitrum:0x912ce59144191c1204e64559fe8253a0e49e6548", symbol: "ARB", name: "Arbitrum", price: 0.55 },
  OP: { id: "optimism:0x4200000000000000000000000000000000000042", symbol: "OP", name: "Optimism", price: 0.9 },
  POL: { id: "coingecko:polygon-ecosystem-token", symbol: "POL", name: "POL", price: 0.25 },
  BNB: { id: "coingecko:binancecoin", symbol: "BNB", name: "BNB", price: 690 },
  TSLA: { id: "robinhood:0x7e51a0000000000000000000000000000000751a", symbol: "TSLA", name: "Tesla (tokenized)", price: 410 },
};

// [address, name, is contract, implementation names]
const PEOPLE = [
  ["0xa11ce00000000000000000000000000000000001", "alicebuilds.eth", false, []],
  ["0xb0b0000000000000000000000000000000000002", "bobthedegen.eth", false, []],
  ["0xc0ffee0000000000000000000000000000000003", "UniversalRouter", true, []],
  ["0xcb00000000000000000000000000000000000004", "Coinbase: Hot Wallet", true, []],
  ["0xdada000000000000000000000000000000000005", null, false, []],
  ["0xfeed000000000000000000000000000000000006", "InitializableImmutableAdminUpgradeabilityProxy", true, ["PoolInstance"]],
  ["0x5a1a000000000000000000000000000000000007", "payroll.eth", false, []],
  ["0xacc0000000000000000000000000000000000008", "SpokePool", true, []],
  ["0x11f1000000000000000000000000000000000009", "LiFiDiamond", true, []],
  ["0xba7a000000000000000000000000000000000010", "BananaGunRouter", true, []],
  ["0x5ea9000000000000000000000000000000000011", "Seaport", true, []],
];
const BOT = "0xba7a000000000000000000000000000000000010";
const SEAPORT = "0x5ea9000000000000000000000000000000000011";
const SELLER = "0xa11ce00000000000000000000000000000000001";

export function demoData(range) {
  const r = rng(42);
  const me = DEMO_ADDRESS;
  const plan = [
    ["base", 0.42, ["USDC", "ETH", "DEGEN"]],
    ["arbitrum", 0.2, ["ETH", "USDC", "ARB"]],
    ["ethereum", 0.1, ["ETH", "USDC"]],
    ["optimism", 0.1, ["ETH", "OP"]],
    ["polygon", 0.06, ["POL", "USDC"]],
    ["bnb", 0.06, ["BNB", "USDC"]],
    ["robinhood", 0.06, ["TSLA", "ETH"]],
  ];
  const span = range.to - range.from;
  const chains = plan.map(([chain, share, assets]) => {
    const moves = [], gas = [], calls = [];
    let sent = 0;
    const n = Math.round(330 * share);
    for (let i = 0; i < n; i++) {
      const ts = range.from + Math.floor(r() * span);
      const asset = ASSETS[assets[Math.floor(r() * assets.length)]];
      const who = PEOPLE[Math.floor(r() * PEOPLE.length)][0];
      const usd = Math.exp(2 + r() * 6.2);
      const dir = r() < 0.55 ? "in" : "out";
      const hash = `0x${Math.floor(r() * 1e16).toString(16).padStart(14, "0")}${i.toString(16).padStart(6, "0")}`.padEnd(66, "0");
      moves.push({ chain, hash, ts, from: dir === "in" ? who : me, to: dir === "in" ? me : who, dir, amount: usd / asset.price, asset, kind: "token" });
      if (dir === "out") {
        sent++;
        calls.push({ chain, to: who, ts, hash });
        const native = chain === "polygon" ? ASSETS.POL : chain === "bnb" ? ASSETS.BNB : ASSETS.ETH;
        const fee = chain === "ethereum" ? 2 + r() * 6 : 0.01 + r() * 0.05;
        gas.push({ chain, hash, ts, amount: fee / native.price, asset: { id: native.id } });
      }
    }
    // A few extra app interactions (approvals, claims) with no money moving.
    for (let i = 0; i < 6; i++) calls.push({ chain, to: PEOPLE[2 + Math.floor(r() * 7)][0], ts: range.from + Math.floor(r() * span), hash: "0x" });
    return { chain, moves, gas, calls, sent: sent + 6, since: Date.UTC(2021, 4, 12) / 1000, partial: false };
  });

  // Memecoin trades through a Telegram bot on Base: ETH out, memecoin in (and back). No price feed for these.
  const base = chains.find((c) => c.chain === "base");
  const memes = [["BRETTO", 0.31, 2.4], ["TOSHI2", 0.2, 0.35], ["FROGGY", 0.12, 14.5], ["MOONDOG", 0.4, 0.05], ["BASEDCAT", 0.15, 1.1], ["WAGMI2", 0.08, 0]];
  memes.forEach(([sym, ethIn, mult], i) => {
    const asset = { id: `base:0x${(0xa000 + i).toString(16)}${"0".repeat(36)}`, symbol: sym, name: sym, contract: null };
    const tBuy = range.from + Math.floor(span * (0.1 + i * 0.12));
    const buyHash = `0xb${i}`.padEnd(66, "1");
    const tokens = 1e6 * (i + 3);
    base.moves.push({ chain: "base", hash: buyHash, ts: tBuy, from: me, to: BOT, dir: "out", amount: ethIn, asset: ASSETS.ETH, kind: "native" });
    base.moves.push({ chain: "base", hash: buyHash, ts: tBuy + 1, from: BOT, to: me, dir: "in", amount: tokens, asset, kind: "token" });
    base.gas.push({ chain: "base", hash: buyHash, ts: tBuy, amount: 0.00001, asset: { id: ASSETS.ETH.id } });
    base.calls.push({ chain: "base", to: BOT, ts: tBuy, hash: buyHash });
    base.sent++;
    if (mult > 0) {
      const sellHash = `0xc${i}`.padEnd(66, "2");
      const tSell = tBuy + 86400 * (3 + i);
      base.moves.push({ chain: "base", hash: sellHash, ts: tSell, from: me, to: BOT, dir: "out", amount: tokens, asset, kind: "token" });
      base.moves.push({ chain: "base", hash: sellHash, ts: tSell + 1, from: BOT, to: me, dir: "in", amount: ethIn * mult, asset: ASSETS.ETH, kind: "internal" });
      base.gas.push({ chain: "base", hash: sellHash, ts: tSell, amount: 0.00001, asset: { id: ASSETS.ETH.id } });
      base.calls.push({ chain: "base", to: BOT, ts: tSell, hash: sellHash });
      base.sent++;
    }
  });

  // NFTs on Ethereum and Base: buys on Seaport, a couple of sales, some mints, and an airdrop.
  const eth = chains.find((c) => c.chain === "ethereum");
  const nftPlan = [
    ["ethereum", "Pudgy Penguins", "buy", 9.1], ["ethereum", "Pudgy Penguins", "sell", 11.4], ["ethereum", "Milady Maker", "buy", 3.2],
    ["base", "Based Punks", "mint", 0.004], ["base", "Based Punks", "mint", 0.004], ["base", "Based Punks", "sell", 0.03], ["base", "Onchain Summer Pass", "mint", 0],
    ["ethereum", "Chromie Squiggle", "buy", 2.1], ["base", "Visit claim-rewards.xyz", "airdrop", 0],
  ];
  nftPlan.forEach(([chain, name, kind, ethAmt], i) => {
    const c = chain === "ethereum" ? eth : base;
    c.nfts ??= [];
    const hash = `0xd${i}`.padEnd(66, "3");
    const ts = range.from + Math.floor(span * (0.05 + i * 0.1));
    const contract = `0x${(0xe000 + name.length).toString(16)}${"0".repeat(36)}`;
    if (kind === "buy" || kind === "mint") {
      if (ethAmt) c.moves.push({ chain, hash, ts, from: me, to: SEAPORT, dir: "out", amount: ethAmt, asset: ASSETS.ETH, kind: "native" });
      c.gas.push({ chain, hash, ts, amount: 0.0001, asset: { id: ASSETS.ETH.id } });
      c.calls.push({ chain, to: kind === "buy" ? SEAPORT : contract, ts, hash });
      c.nfts.push({ chain, hash, ts, from: kind === "mint" ? "0x0000000000000000000000000000000000000000" : SELLER, to: me, dir: "in", contract, name, tokenId: String(100 + i), qty: 1, std: "ERC-721" });
    } else if (kind === "sell") {
      c.moves.push({ chain, hash, ts, from: SEAPORT, to: me, dir: "in", amount: ethAmt, asset: ASSETS.ETH, kind: "internal" });
      c.nfts.push({ chain, hash, ts, from: me, to: SELLER, dir: "out", contract, name, tokenId: String(90 + i), qty: 1, std: "ERC-721" });
    } else {
      c.nfts.push({ chain, hash, ts, from: "0x0000000000000000000000000000000000000000", to: me, dir: "in", contract, name, tokenId: String(i), qty: 1, std: "ERC-1155" });
    }
  });
  // Held NFTs with made-up floor prices (a live site gets these from OpenSea).
  const floor = (eth) => ({ floor: eth, floorSymbol: "ETH", floorUsd: eth * 3200, valueUsd: eth * 3200 });
  const nftHeld = [
    { chain: "ethereum", contract: "0xe00e", name: "Milady Maker", count: 1, ...floor(2.9) },
    { chain: "ethereum", contract: "0xe010", name: "Chromie Squiggle", count: 1, ...floor(1.75) },
    { chain: "base", contract: "0xe00b", name: "Based Punks", count: 1, ...floor(0.012) },
    { chain: "base", contract: "0xe013", name: "Onchain Summer Pass", count: 1 },
    { chain: "base", contract: "0xe099", name: "Visit claim-rewards.xyz", count: 3 },
  ];

  // Hyperliquid: deposits in from the bridge, and a trading summary.
  const hlMoves = [];
  for (let i = 0; i < 6; i++) {
    const ts = range.from + Math.floor(r() * span);
    const usd = 500 + Math.round(r() * 4000);
    const dir = i % 3 === 2 ? "out" : "in";
    hlMoves.push({ chain: "hypercore", hash: `0xh1${i}`.padEnd(66, "0"), ts, from: dir === "in" ? "hyperliquid:bridge" : me, to: dir === "in" ? me : "hyperliquid:bridge", dir, amount: usd, usd, asset: { id: "hl:USDC", symbol: "USDC", name: "USDC" }, kind: "hypercore" });
  }
  chains.push({ chain: "hypercore", moves: hlMoves, gas: [], calls: [], sent: 0, since: null, partial: false });
  const trading = {
    trades: 412, volumeUsd: 1_284_500, feesUsd: 402.7, realizedPnlUsd: 3820.55, winRate: 0.56, tradeDays: 74,
    topCoins: [{ coin: "HYPE", usd: 512_000 }, { coin: "BTC", usd: 388_000 }, { coin: "ETH", usd: 241_000 }, { coin: "SOL", usd: 98_500 }, { coin: "Spot pair", usd: 45_000 }],
    biggestTrade: { usd: 48_200, coin: "BTC", side: "Buy", ts: range.from + Math.floor(span * 0.6) }, partial: false,
  };

  const price = Object.fromEntries(Object.values(ASSETS).map((a) => [a.id, a.price]));
  const holdings = [
    { chain: "base", symbol: "USDC", name: "USD Coin", amount: 4210.55, usd: 4210.55, protocol: null },
    { chain: "base", symbol: "aBasUSDC", name: "Aave Base USDC", amount: 6000, usd: 6000, protocol: "Aave" },
    { chain: "ethereum", symbol: "wstETH", name: "Wrapped liquid staked Ether 2.0", amount: 1.2, usd: 4512, protocol: "Lido" },
    { chain: "base", symbol: "steakUSDC", name: "Steakhouse USDC", amount: 2500, usd: 2512, protocol: "Morpho" },
    { chain: "base", symbol: "vAMM-WETH/USDC", name: "VolatileV2 AMM - WETH/USDC", amount: 0.004, usd: null, protocol: "Aerodrome" },
    { chain: "base", symbol: "ETH", name: "ETH", amount: 0.84, usd: 0.84 * 3200, protocol: null },
    { chain: "arbitrum", symbol: "ETH", name: "ETH", amount: 0.41, usd: 0.41 * 3200, protocol: null },
    { chain: "hypercore", symbol: "USDC", name: "Perps account", amount: 3150, usd: 3150, protocol: "Hyperliquid" },
    { chain: "hypercore", symbol: "HYPE", name: "HYPE", amount: 40, usd: 1200, protocol: "Hyperliquid" },
    { chain: "robinhood", symbol: "TSLA", name: "Tesla (tokenized)", amount: 3, usd: 1230, protocol: null },
    { chain: "bnb", symbol: "BNB", name: "BNB", amount: 0.5, usd: 345, protocol: null },
    { chain: "polygon", symbol: "POL", name: "POL", amount: 900, usd: 225, protocol: null },
  ];
  const labels = Object.fromEntries(PEOPLE.map(([a, name, contract, implementations]) => [a, { name, contract, implementations, tags: [] }]));
  // Gallery without real artwork: the page draws original pixel art when an NFT has no image.
  const gallery = [
    { chain: "ethereum", contract: "0xe00e", tokenId: "4821", name: "Demo Maker #4821", collection: "Milady Maker", image: null },
    { chain: "ethereum", contract: "0xe010", tokenId: "77", name: "Squiggle #77", collection: "Chromie Squiggle", image: null },
    { chain: "base", contract: "0xe00b", tokenId: "1204", name: "Based Punk #1204", collection: "Based Punks", image: null },
    { chain: "base", contract: "0xe013", tokenId: "9", name: "Summer Pass #9", collection: "Onchain Summer Pass", image: null },
    { chain: "base", contract: "0xe099", tokenId: "1", name: "Claim your reward", collection: "Visit claim-rewards.xyz", image: null },
  ];
  return { chains, holdings, ens: "demo.statement.eth", priceAt: (id) => price[id] ?? null, labels, trading, nftHeld, gallery };
}
