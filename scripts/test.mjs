// Offline tests: Blockscout, Hyperliquid, Ankr and DefiLlama are faked, so these run without internet.
process.env.STORE_FILE = ":memory:";
import { test } from "node:test";
import assert from "node:assert/strict";
import { toUnits } from "../core/fetch.mjs";
import { tierFor, TIERS } from "../core/tiers.mjs";
import { signShare, readShare } from "../core/share.mjs";
import { buildStatement, compute } from "../core/statement.mjs";
import { cardPng, money } from "../core/card.mjs";
import { recordReferral, joinBoard, leaderboard, referralCount } from "../core/board.mjs";
import { protocolForToken, protocolForContract } from "../core/protocols.mjs";
import { startChallenge, checkChallenge } from "../core/verify.mjs";
// A valid ownership proof, as /api/verify hands out after a matching self-send.
const own = (...as) => Object.fromEntries(as.map((a) => [a, signShare({ k: "owner", a, at: Math.floor(Date.now() / 1000) })]));
import { trendingCoins, TRENDING_2026 } from "../core/trending.mjs";

const ME = "0x1111111111111111111111111111111111111111";
const ALICE = "0xa11ce00000000000000000000000000000000001";
const ROUTER = "0xc0ffee0000000000000000000000000000000003";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const SCAM = "0x5ca0000000000000000000000000000000000bad";
const T = Date.UTC(2026, 2, 10, 12) / 1000; // 10 Mar 2026
const OLD = Date.UTC(2025, 5, 1) / 1000; // outside the 2026 range

let HL_FILLS = [];
let MULTI = false;
const ME2 = "0x2222222222222222222222222222222222222222";
function fakeFetch(url, init) {
  const u = new URL(url);
  if (u.host === "api.hyperliquid.xyz") {
    const b = JSON.parse(init.body);
    const out = { userFillsByTime: HL_FILLS, userNonFundingLedgerUpdates: HL_FILLS.length ? [{ time: T * 1000, hash: "0xh", delta: { type: "deposit", usdc: "500" } }] : [], clearinghouseState: { marginSummary: { accountValue: HL_FILLS.length ? "250" : "0" } }, spotClearinghouseState: { balances: [] }, allMids: { HYPE: "30" } }[b.type];
    return Promise.resolve(new Response(JSON.stringify(out ?? null), { status: 200 }));
  }
  if (u.host === "api.opensea.io") {
    if ((init?.headers?.["x-api-key"]) !== "os-test") return Promise.resolve(new Response("{}", { status: 401 }));
    if (u.pathname.includes("/contract/")) return Promise.resolve(new Response(JSON.stringify({ collection: "pudgypenguins" }), { status: 200 }));
    if (u.pathname.endsWith("/pudgypenguins/stats")) return Promise.resolve(new Response(JSON.stringify({ total: { floor_price: 10, floor_price_symbol: "ETH" } }), { status: 200 }));
  }
  if (u.host === "bens.services.blockscout.com") {
    return u.pathname.endsWith("/tester.eth") ? Promise.resolve(new Response(JSON.stringify({ resolved_address: { hash: ME } }), { status: 200 })) : Promise.resolve(new Response("{}", { status: 404 }));
  }
  if (u.host === "rpc.ankr.com") {
    const b = JSON.parse(init.body);
    const result = {
      ankr_getTransactionsByAddress: { transactions: [{ hash: "0xbnb1", timestamp: `0x${(T + 500).toString(16)}`, from: ALICE, to: ME, value: "0xde0b6b3a7640000", gasPrice: "0x0", gasUsed: "0x0", status: "0x1" }] },
      ankr_getTokenTransfers: { transfers: [] },
      ankr_getAccountBalance: { assets: [{ tokenName: "BNB", tokenSymbol: "BNB", balance: "0.5", balanceUsd: "300", tokenType: "NATIVE" }] },
    }[b.method];
    return Promise.resolve(new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200 }));
  }
  const json = (body) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
  const base = u.host === "base.blockscout.com";
  if (u.host.endsWith("blockscout.com") && u.pathname === "/api") {
    const action = u.searchParams.get("action");
    if (!base) return json({ status: "0", message: "No transactions found", result: [] });
    if (action === "txlist" && u.searchParams.get("sort") === "asc") return json({ status: "1", result: [{ timeStamp: String(OLD) }] });
    const who = (u.searchParams.get("address") ?? "").toLowerCase();
    const between = { hash: "0xab", timeStamp: String(T + 900), from: ME2, to: ME, value: "500000000000000000", gasUsed: "21000", gasPrice: "1000000000", isError: "0" };
    if (who === ME2) {
      if (action === "txlist") return json({ status: "1", result: [between, { hash: "0xac", timeStamp: String(T + 950), from: ALICE, to: ME2, value: "1000000000000000000", gasUsed: "21000", gasPrice: "1", isError: "0" }] });
      return json({ status: "0", message: "No transactions found", result: [] });
    }
    if (action === "txlist") {
      return json({ status: "1", result: [
        ...(MULTI ? [between] : []),
        // 1 ETH in from Alice
        { hash: "0xa1", timeStamp: String(T), from: ALICE, to: ME, value: "1000000000000000000", gasUsed: "21000", gasPrice: "1000000000", isError: "0" },
        // 0.5 ETH out to Alice; we pay gas 21000 * 2 gwei
        { hash: "0xa2", timeStamp: String(T + 60), from: ME, to: ALICE, value: "500000000000000000", gasUsed: "21000", gasPrice: "2000000000", isError: "0" },
        // failed tx: no value moves, gas still paid
        { hash: "0xa3", timeStamp: String(T + 120), from: ME, to: ROUTER, value: "100000000000000000", gasUsed: "50000", gasPrice: "2000000000", isError: "1" },
        // last year: excluded
        { hash: "0xa0", timeStamp: String(OLD), from: ALICE, to: ME, value: "9000000000000000000", gasUsed: "21000", gasPrice: "1", isError: "0" },
      ] });
    }
    if (action === "txlistinternal") return json({ status: "1", result: [{ hash: "0xa4", timeStamp: String(T + 200), from: ROUTER, to: ME, value: "200000000000000000", isError: "0" }] });
    if (action === "tokentx") {
      return json({ status: "1", result: [
        { hash: "0xb1", timeStamp: String(T + 300), from: ME, to: ROUTER, value: "250000000", contractAddress: USDC, tokenSymbol: "USDC", tokenName: "USD Coin", tokenDecimal: "6" },
        { hash: "0xb2", timeStamp: String(T + 400), from: SCAM, to: ME, value: "1000000000000000000000000", contractAddress: SCAM, tokenSymbol: "CLAIM", tokenName: "Visit claim-rewards.xyz", tokenDecimal: "18" },
      ] });
    }
  }
  if (u.host.endsWith("blockscout.com") && u.pathname.endsWith("/nft")) {
    return json(base && u.pathname.includes(ME) ? { items: [
      { id: "42", image_url: "ipfs://QmPudgy42", metadata: { name: "Pudgy #42" }, token: { address_hash: "0xbd3531da5cf5857e7cfaa92426877b022e612cf8", name: "PudgyPenguins" } },
      { id: "7", image_url: "javascript:alert(1)", metadata: { name: "Bad link" }, token: { address_hash: "0x1234567890123456789012345678901234567890", name: "Weird" } },
      { id: "1", image_url: "https://x.test/a.png", metadata: { name: "Free gift" }, token: { address_hash: SCAM, name: "Visit claim-rewards.xyz" } },
    ] } : { items: [] });
  }
  if (u.host.endsWith("blockscout.com") && u.pathname.endsWith("/token-balances")) {
    return json(base ? [{ value: "100000000", token: { type: "ERC-20", address_hash: USDC, symbol: "USDC", name: "USD Coin", decimals: "6", exchange_rate: "1" } },
      { value: "5", token: { type: "ERC-20", address_hash: SCAM, symbol: "CLAIM", name: "Visit claim-rewards.xyz", decimals: "0", exchange_rate: "100" } },
      { value: "2", token: { type: "ERC-721", address_hash: "0xbd3531da5cf5857e7cfaa92426877b022e612cf8", symbol: "PPG", name: "PudgyPenguins" } },
      { value: "1", token: { type: "ERC-1155", address_hash: SCAM, symbol: "GIFT", name: "Visit claim-rewards.xyz" } }] : []);
  }
  if (u.host.endsWith("blockscout.com") && u.pathname.startsWith("/api/v2/addresses/")) {
    const a = u.pathname.split("/")[4];
    if (a === ME) return json(base ? { coin_balance: "300000000000000000", exchange_rate: "3000", ens_domain_name: "tester.eth" } : { coin_balance: "0", exchange_rate: "3000" });
    if (a === ALICE) return json({ ens_domain_name: "alice.eth", is_contract: false });
    if (a === ROUTER) return json({ name: "Uniswap: Router", is_contract: true });
    return json({});
  }
  if (u.host === "coins.llama.fi" && u.pathname.startsWith("/prices/current/")) {
    const ids = decodeURIComponent(u.pathname.split("/prices/current/")[1]).split(",");
    const coins = {};
    for (const id of ids) if (id === "coingecko:ethereum" || id === "coingecko:binancecoin" || id === `base:${USDC}`) coins[id] = { price: id.includes("ethereum") ? 3000 : id.includes("binance") ? 600 : 1, confidence: 0.99 };
    return json({ coins });
  }
  if (u.host === "coins.llama.fi" && u.pathname === "/batchHistorical") {
    const want = JSON.parse(u.searchParams.get("coins"));
    const coins = {};
    for (const [id, tss] of Object.entries(want)) coins[id] = { prices: tss.map((ts) => ({ timestamp: ts, price: id.includes("ethereum") ? 2000 : id.includes("binance") ? 600 : 1 })) };
    return json({ coins });
  }
  return Promise.resolve(new Response("not mocked", { status: 404 }));
}

test("toUnits handles decimals and big numbers", () => {
  assert.equal(toUnits("1500000", 6), 1.5);
  assert.equal(toUnits("1000000000000000000", 18), 1);
  assert.equal(toUnits("0", 18), 0);
  assert.equal(toUnits("not a number", 18), 0);
});

test("tiers follow the volume thresholds", () => {
  assert.equal(tierFor(0).key, "plankton");
  assert.equal(tierFor(99.99).key, "plankton");
  assert.equal(tierFor(100).key, "shrimp");
  assert.equal(tierFor(195125).key, "dolphin");
  assert.equal(tierFor(5e7).key, "humpback");
  assert.equal(tierFor(5e7).next, null);
  assert.equal(tierFor(150).next.name, "Crab");
  assert.equal(TIERS.length, 9);
});

test("share tokens can't be edited", () => {
  const tok = signShare({ a: "x.eth", t: "whale", v: 1 });
  assert.deepEqual(readShare(tok), { a: "x.eth", t: "whale", v: 1 });
  const [data, sig] = tok.split(".");
  const forged = Buffer.from(JSON.stringify({ a: "x.eth", t: "humpback", v: 1e9 })).toString("base64url");
  assert.equal(readShare(`${forged}.${sig}`), null);
  assert.equal(readShare(`${data}.AAAA`), null);
  assert.equal(readShare("garbage"), null);
});

test("live statement: totals, gas, spam and date range are right", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    const s = await buildStatement(ME, { from: "2026-01-01", to: "2026-12-31", now: Date.UTC(2026, 10, 30) });
    // In: 1 ETH + 0.2 ETH internal at $2000 = $2400. Out: 0.5 ETH ($1000) + 250 USDC ($250) = $1250.
    assert.equal(s.inUsd, 2400);
    assert.equal(s.outUsd, 1250);
    assert.equal(s.netUsd, 1150);
    assert.equal(s.volumeUsd, 3650);
    // Gas: (21000*2 + 50000*2) gwei = 0.000142 ETH at $2000 = $0.284
    assert.equal(s.gasUsd, 0.28);
    assert.equal(s.txCount, 2, "two transactions sent in range (incl. the failed one)");
    assert.equal(s.unpriced, 1, "the scam airdrop is left out");
    assert.equal(s.rows.some((r) => r.symbol === "CLAIM"), false);
    assert.equal(s.rows.some((r) => r.hash === "0xa0"), false, "last year's transfer is outside the range");
    assert.equal(s.topSenders[0].label, "alice.eth");
    assert.equal(s.topRecipients[0].address, ALICE);
    assert.equal(s.topRecipients[1].label, "Uniswap: Router");
    assert.equal(s.topRecipients[1].contract, true);
    assert.equal(s.topChain.name, "Base");
    assert.equal(s.ens, "tester.eth");
    // Holdings: 0.3 ETH * 3000 + 100 USDC, scam token excluded.
    assert.equal(s.holdingsUsd, 1000);
    assert.equal(s.holdings.length, 2);
    assert.equal(s.tier.key, "crab");
    assert.equal(s.onchainSince, OLD);
    assert.ok(readShare(s.share));
    assert.equal(readShare(s.share).t, "crab");
  } finally {
    globalThis.fetch = real;
  }
});

test("bad addresses are refused with a clear message", async () => {
  await assert.rejects(buildStatement("hello"), /isn.t a wallet address/);
  await assert.rejects(buildStatement(ME, { from: "2026-05-01", to: "2026-01-01" }), /start date is after/);
});

test("demo statement works offline", async () => {
  const s = await buildStatement("demo", { now: Date.UTC(2026, 10, 30) });
  assert.equal(s.source, "demo");
  assert.ok(s.volumeUsd > 0);
  assert.equal(s.months.length, 11);
});

test("card renders to a 1200x630 PNG and escapes names", async () => {
  const png = await cardPng({ a: "<script>&\"x\"", t: "shark", v: 780000, x: 902, c: "Ethereum", g: 1900, b: ["og"], p: "2026" }, { site: "example.com" });
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  assert.equal(money(195125), "$195K");
  assert.equal(money(3_400_000), "$3.4M");
  assert.equal(money(4200), "$4,200");
});

test("Hyperliquid trading counts toward the tier, deposits count as money in", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  HL_FILLS = [
    { coin: "BTC", px: "100000", sz: "1", side: "B", time: T * 1000, closedPnl: "0", fee: "20" },
    { coin: "BTC", px: "101000", sz: "1", side: "A", time: T * 1000 + 1000, closedPnl: "1000", fee: "20" },
  ];
  try {
    const s = await buildStatement(ME, { from: "2026-01-01", to: "2026-12-31", now: Date.UTC(2026, 10, 30) });
    assert.equal(s.trading.trades, 2);
    assert.equal(s.trading.volumeUsd, 201000);
    assert.equal(s.trading.realizedPnlUsd, 1000);
    assert.equal(s.inUsd, 2900, "2400 onchain + 500 Hyperliquid deposit");
    assert.equal(s.tierVolumeUsd, 2900 + 1250 + 201000);
    assert.equal(s.tier.key, "dolphin");
    assert.equal(s.protocols[0].name, "Hyperliquid");
    assert.ok(s.holdingProtocols.some((p) => p.name === "Hyperliquid" && p.usd === 250));
  } finally {
    HL_FILLS = [];
    globalThis.fetch = real;
  }
});

test("BNB Chain via Ankr when a key is set", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  process.env.ANKR_API_KEY = "test";
  try {
    const s = await buildStatement(ME, { from: "2026-01-01", to: "2026-12-31", now: Date.UTC(2026, 10, 30) });
    const bnb = s.chains.find((c) => c.key === "bnb");
    assert.equal(bnb.inUsd, 600, "1 BNB in at $600");
    assert.ok(s.holdings.some((h) => h.chain === "bnb" && h.usd === 300));
    assert.equal(s.chainsOff.includes("BNB Chain"), false);
  } finally {
    delete process.env.ANKR_API_KEY;
    globalThis.fetch = real;
  }
});

test("protocols are recognised from tokens and contracts", () => {
  assert.equal(protocolForToken("aBasUSDC", "Aave Base USDC"), "Aave");
  assert.equal(protocolForToken("wstETH", "Wrapped liquid staked Ether 2.0"), "Lido");
  assert.equal(protocolForToken("PT-sUSDE-27MAR2026", ""), "Pendle");
  assert.equal(protocolForToken("MOONCAT", "Moon Cat"), null);
  assert.equal(protocolForToken("USDC", "USD Coin"), null);
  assert.equal(protocolForContract({ name: "UniversalRouter" }), "Uniswap");
  assert.equal(protocolForContract({ name: "InitializableImmutableAdminUpgradeabilityProxy", implementations: ["PoolInstance"] }), "Aave");
  assert.equal(protocolForContract({ name: "SpokePool" }), "Across");
  assert.equal(protocolForContract({ name: "Gnosis Safe Proxy" }), "Safe");
  assert.equal(protocolForContract({ name: "MyToken" }), null);
});

test("referrals: real wallets only, once each, never yourself", async () => {
  const base = { source: "live", tierVolumeUsd: 500, txCount: 5 };
  const R = "0x9999999999999999999999999999999999999999";
  assert.equal(await recordReferral({ ...base, address: "0x0000000000000000000000000000000000000a01" }, R, { id: "v1", net: "n1" }), true);
  assert.equal(await recordReferral({ ...base, address: "0x0000000000000000000000000000000000000a01" }, R, { id: "v2", net: "n1" }), false, "same wallet twice");
  assert.equal(await recordReferral({ ...base, address: "0x0000000000000000000000000000000000000a02" }, R, { id: "v1", net: "n1" }), false, "same visitor twice");
  assert.equal(await recordReferral({ ...base, address: R }, R, { id: "v3", net: "n1" }), false, "self-referral");
  assert.equal(await recordReferral({ ...base, tierVolumeUsd: 5, address: "0x0000000000000000000000000000000000000a03" }, R, { id: "v4", net: "n1" }), false, "empty wallet");
  assert.equal(await recordReferral({ ...base, source: "demo", address: "0x0000000000000000000000000000000000000a04" }, R, { id: "v5", net: "n1" }), false, "demo");
  assert.equal(await referralCount(R), 1);
});

test("leaderboard: join with a signed statement, ranked by volume", async () => {
  const y = String(new Date().getUTCFullYear());
  const a = signShare({ w: "0x00000000000000000000000000000000000000b1", a: "small.eth", t: "crab", v: 4000, x: 10, c: "Base", g: 1, b: [], p: y });
  const b = signShare({ w: "0x00000000000000000000000000000000000000b2", a: "big.eth", t: "whale", v: 2_000_000, x: 900, c: "Ethereum", g: 1, b: [], p: y });
  await assert.rejects(joinBoard(a), /Prove you own/);
  await joinBoard(a, own("0x00000000000000000000000000000000000000b1"));
  const r = await joinBoard(b, own("0x00000000000000000000000000000000000000b2"));
  assert.equal(r.rank, 1);
  const lb = await leaderboard();
  assert.deepEqual(lb.volume.slice(0, 2).map((x) => x.name), ["big.eth", "small.eth"]);
  await assert.rejects(joinBoard(`${a}x`), /invalid/);
  await assert.rejects(joinBoard(signShare({ w: "0x00000000000000000000000000000000000000b3", t: "crab", v: 1, p: "2025" })), /full-year/);
  await assert.rejects(joinBoard(signShare({ w: "0x00000000000000000000000000000000000000b4", t: "crab", v: 1, p: y, demo: 1 })), /demo/);
});

test("combined wallets: own transfers aren't money in/out, shared txs count once", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  MULTI = true;
  try {
    const s = await buildStatement(`${ME}, ${ME2}`, { from: "2026-01-01", to: "2026-12-31", now: Date.UTC(2026, 10, 30) });
    // ME's 2400 in + Alice's 1 ETH to ME2 ($2000). The 0.5 ETH from ME2 to ME is a self transfer.
    assert.equal(s.inUsd, 4400);
    assert.equal(s.outUsd, 1250);
    assert.equal(s.selfUsd, 1000);
    assert.equal(s.rows.filter((r) => r.hash === "0xab").length, 1, "seen by both wallets, counted once");
    assert.equal(s.addresses.length, 2);
    assert.equal(s.wallets.find((w) => w.address === ME2).inUsd, 2000);
    assert.match(s.displayName, /\+1 wallet$/);
    assert.equal(readShare(s.share).n, 2);
    await assert.rejects(buildStatement(`${ME}, nope`), /isn't a wallet address/);
    const viaEns = await buildStatement(`tester.eth, ${ME2}`, { from: "2026-01-01", to: "2026-12-31", now: Date.UTC(2026, 10, 30) });
    assert.equal(viaEns.address, ME, "ENS name resolved to its address");
    await assert.rejects(buildStatement("nobody-here.eth"), /Couldn't find the wallet/);
    await assert.rejects(buildStatement(Array.from({ length: 6 }, (_, i) => `0x${String(i).repeat(40)}`)), /up to 5/);
  } finally {
    MULTI = false;
    globalThis.fetch = real;
  }
});

test("memecoins are valued from the trade; scam airdrops stay out", () => {
  const W = "0x1111111111111111111111111111111111111111", R = "0xb0b0000000000000000000000000000000000009";
  const ETH = { id: "coingecko:ethereum", symbol: "ETH" }, MEME = { id: "base:0xmeme", symbol: "MEME" }, SCAM = { id: "base:0xscam", symbol: "FREE" };
  const t = Date.UTC(2026, 3, 1) / 1000;
  const moves = [
    { chain: "base", hash: "0x1", ts: t, from: W, to: R, dir: "out", amount: 0.5, asset: ETH },        // buy: pay 0.5 ETH
    { chain: "base", hash: "0x1", ts: t, from: R, to: W, dir: "in", amount: 1_000_000, asset: MEME },  // get 1M MEME
    { chain: "base", hash: "0x2", ts: t + 86400, from: W, to: R, dir: "out", amount: 500_000, asset: MEME }, // sell half
    { chain: "base", hash: "0x2", ts: t + 86400, from: R, to: W, dir: "in", amount: 2, asset: ETH },        // for 2 ETH
    { chain: "base", hash: "0x3", ts: t + 99, from: W, to: "0xfeed000000000000000000000000000000000001", dir: "out", amount: 100_000, asset: MEME }, // gift: no trade, uses the trade price
    { chain: "base", hash: "0x4", ts: t, from: "0x5ca0000000000000000000000000000000000001", to: W, dir: "in", amount: 9e9, asset: SCAM }, // airdrop
  ];
  const chains = [{ chain: "base", moves, gas: [], calls: [], nfts: [], sent: 2, since: null, partial: false }];
  const s = compute(W, { from: t - 10, to: t + 9e5 }, chains, [], (id) => (id === ETH.id ? 2000 : null));
  assert.equal(s.unpriced, 1, "only the airdrop is unpriced");
  assert.equal(s.memecoins.tokens, 1);
  assert.equal(s.memecoins.boughtUsd, 1000);
  assert.equal(s.memecoins.soldUsd, 4000 + 100, "sale ($4,000) + gift valued at the buy price ($100)");
  assert.equal(s.memecoins.best.symbol, "MEME");
  assert.equal(s.inUsd, 4000 + 1000, "2 ETH + the MEME received");
});

test("NFTs: buys, sales and mints take their value from the payment in the same tx", () => {
  const W = "0x1111111111111111111111111111111111111111", SEA = "0x5ea9000000000000000000000000000000000001", Z = "0x0000000000000000000000000000000000000000";
  const ETH = { id: "coingecko:ethereum", symbol: "ETH" };
  const t = Date.UTC(2026, 3, 1) / 1000;
  const nft = (hash, from, to, dir, id, name = "Pudgy Penguins") => ({ chain: "ethereum", hash, ts: t, from, to, dir, contract: `0x${name.length}`, name, tokenId: id, qty: 1, std: "ERC-721" });
  const chains = [{
    chain: "ethereum",
    moves: [
      { chain: "ethereum", hash: "0xa", ts: t, from: W, to: SEA, dir: "out", amount: 10, asset: ETH },
      { chain: "ethereum", hash: "0xb", ts: t, from: SEA, to: W, dir: "in", amount: 12, asset: ETH },
      { chain: "ethereum", hash: "0xc", ts: t, from: W, to: "0xmint", dir: "out", amount: 0.1, asset: ETH },
    ],
    gas: [{ chain: "ethereum", hash: "0xa", ts: t, amount: 0, asset: ETH }, { chain: "ethereum", hash: "0xc", ts: t, amount: 0, asset: ETH }],
    calls: [],
    nfts: [
      nft("0xa", "0xseller", W, "in", "1"), nft("0xb", W, "0xbuyer", "out", "1"),
      nft("0xc", Z, W, "in", "7", "Mint Club"), nft("0xc", Z, W, "in", "8", "Mint Club"),
      nft("0xd", Z, W, "in", "9", "Visit claim-rewards.xyz"), nft("0xe", Z, W, "in", "5", "Free Gift"),
    ],
    sent: 2, since: null, partial: false,
  }];
  const s = compute(W, { from: t - 10, to: t + 10 }, chains, [], () => 3000);
  assert.equal(s.nfts.bought, 1);
  assert.equal(s.nfts.spentUsd, 30000);
  assert.equal(s.nfts.sold, 1);
  assert.equal(s.nfts.earnedUsd, 36000);
  assert.equal(s.nfts.minted, 2, "two mints in one tx you sent");
  assert.equal(s.nfts.mintUsd, 300);
  assert.equal(s.nfts.received, 1, "free NFT you didn't mint yourself; the scam one is ignored");
  assert.equal(s.nfts.bestFlip.name, "Pudgy Penguins");
  assert.equal(s.nfts.bestFlip.netUsd, 6000);
});

test("OpenSea key values held NFTs at floor; without it they stay unvalued", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  const opts = { from: "2026-01-01", to: "2026-12-31", now: Date.UTC(2026, 10, 30) };
  try {
    const plain = await buildStatement(ME, opts);
    assert.equal(plain.nfts.held.count, 2, "2 Pudgies held, spam NFT skipped");
    assert.equal(plain.nfts.held.valueUsd, 0);
    assert.equal(plain.nftFloors, false);
    process.env.OPENSEA_API_KEY = "os-test";
    const s = await buildStatement(ME, opts);
    // 2 x 10 ETH floor x $3,000 (today's ETH price in the fake price feed)
    assert.equal(s.nfts.held.valueUsd, 60000);
    assert.equal(s.holdingsUsd, plain.holdingsUsd + 60000, "held NFTs count toward the current balance");
    assert.ok(s.holdingProtocols.some((p) => p.name === "NFTs (at floor)" && p.usd === 60000));
  } finally {
    delete process.env.OPENSEA_API_KEY;
    globalThis.fetch = real;
  }
});

test("trending coins get official CoinGecko icons, biggest token per ticker, safe URLs only", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (url) => {
    const u = new URL(url);
    assert.equal(u.host, "api.coingecko.com");
    return Promise.resolve(new Response(JSON.stringify([
      { symbol: "pengu", name: "Pudgy Penguins", image: "https://coin-images.coingecko.com/coins/images/1/large/pengu.png", market_cap: 500 },
      { symbol: "pengu", name: "Fake Pengu", image: "https://coin-images.coingecko.com/coins/images/2/large/fake.png", market_cap: 1 },
      { symbol: "btc", name: "Bitcoin", image: "javascript:alert(1)", market_cap: 9 },
    ]), { status: 200 }));
  };
  try {
    const list = await trendingCoins();
    assert.equal(list.length, TRENDING_2026.length);
    const pengu = list.find((c) => c.symbol === "PENGU");
    assert.equal(pengu.name, "Pudgy Penguins");
    assert.match(pengu.image, /pengu\.png$/);
    assert.equal(list.find((c) => c.symbol === "BTC").image, null, "unsafe icon URL dropped");
    assert.equal(list.find((c) => c.symbol === "TAO").image, null, "missing icon falls back to the ticker");
  } finally {
    globalThis.fetch = real;
  }
});

test("NFT gallery: images made safe, spam hidden, floors attached", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  process.env.OPENSEA_API_KEY = "os-test";
  try {
    const s = await buildStatement(ME, { from: "2026-01-01", to: "2026-12-31", now: Date.UTC(2026, 10, 30) });
    // OpenSea's account endpoint isn't faked, so it falls back to Blockscout's list.
    const names = s.nftGallery.map((g) => g.name);
    assert.deepEqual(names.sort(), ["Bad link", "Pudgy #42"]);
    const pudgy = s.nftGallery.find((g) => g.name === "Pudgy #42");
    assert.equal(pudgy.image, "https://ipfs.io/ipfs/QmPudgy42");
    assert.equal(pudgy.floorUsd, 30000);
    assert.match(pudgy.link, /^https:\/\/opensea\.io\/assets\/base\//);
    assert.equal(s.nftGallery.find((g) => g.name === "Bad link").image, null, "javascript: link dropped");
  } finally {
    delete process.env.OPENSEA_API_KEY;
    globalThis.fetch = real;
  }
});

test("giant unsolicited airdrops of thin tokens don't count as volume", () => {
  const W = "0x1111111111111111111111111111111111111111", X = "0x5ca0000000000000000000000000000000000002";
  const DUMP = { id: "base:0xdump", symbol: "XRGE" }, USDC = { id: "base:0xusdc", symbol: "USDC" };
  const t = Date.UTC(2026, 4, 1) / 1000;
  const moves = [
    { chain: "base", hash: "0xa", ts: t, from: X, to: W, dir: "in", amount: 1e12, asset: DUMP, kind: "token" },     // "worth" $100M
    { chain: "base", hash: "0xb", ts: t, from: X, to: W, dir: "in", amount: 500_000, asset: USDC, kind: "token" },  // real $500k
  ];
  const chains = [{ chain: "base", moves, gas: [], calls: [], nfts: [], sent: 0, since: null, partial: false }];
  const s = compute(W, { from: t - 10, to: t + 10 }, chains, [], (id) => (id === DUMP.id ? 0.0001 : 1));
  assert.equal(s.inUsd, 500_000, "the stablecoin counts, the dumped token doesn't");
  assert.equal(s.unpriced, 1);
});

test("a big memecoin buy that's still held is not mistaken for an airdrop", () => {
  const W = "0x1111111111111111111111111111111111111111", R = "0xb0b0000000000000000000000000000000000009";
  const ETH = { id: "coingecko:ethereum", symbol: "ETH" }, PEPE = { id: "base:0xpepe", symbol: "PEPE" };
  const t = Date.UTC(2026, 5, 1) / 1000;
  const moves = [
    { chain: "base", hash: "0x1", ts: t, from: W, to: R, dir: "out", amount: 200, asset: ETH, kind: "native" },
    { chain: "base", hash: "0x1", ts: t, from: R, to: W, dir: "in", amount: 1e10, asset: PEPE, kind: "token" },
  ];
  const chains = [{ chain: "base", moves, gas: [], calls: [], nfts: [], sent: 1, since: null, partial: false }];
  const s = compute(W, { from: t - 10, to: t + 10 }, chains, [], (id) => (id === ETH.id ? 2000 : null));
  assert.equal(s.memecoins.boughtUsd, 400_000);
  assert.equal(s.inUsd, 400_000, "the $400k of PEPE bought counts");
});

test("leaderboard: adding wallets later replaces your entry, never double-counts or shrinks it", async () => {
  const y = String(new Date().getUTCFullYear());
  const A = "0x00000000000000000000000000000000000000c1", B = "0x00000000000000000000000000000000000000c2";
  const { refCodeFor } = await import("../core/links.mjs");
  const mine = async () => (await leaderboard(100)).volume.filter((x) => [A, B].map(refCodeFor).includes(x.id));
  await joinBoard(signShare({ w: A, a: "solo", t: "crab", v: 5000, x: 5, c: "Base", p: y }), own(A));
  assert.equal((await mine()).length, 1);
  // Later: B first, then A. Still one entry, now with the combined volume.
  const combo = signShare({ w: B, a: "combo", t: "dolphin", v: 90_000, x: 50, c: "Base", p: y, n: 2, ws: [B, A] });
  await assert.rejects(joinBoard(combo, own(B)), /Prove you own/, "every wallet in a combined statement needs a proof");
  await joinBoard(combo, own(A, B));
  let rows = await mine();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].volumeUsd, 90_000);
  // Checking A alone again doesn't replace the bigger combined entry.
  const r = await joinBoard(signShare({ w: A, a: "solo", t: "crab", v: 6000, x: 6, c: "Base", p: y }), own(A));
  assert.equal(r.combined, true);
  rows = await mine();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].volumeUsd, 90_000);
});

test("ownership: a self-send of the exact amount after the challenge proves the wallet", async () => {
  const W = "0x00000000000000000000000000000000000000d1";
  const ch = startChallenge(W, "arbitrum");
  assert.match(ch.amount, /^0\.0000\d{4}$/);
  assert.equal(ch.link, `ethereum:${W}@42161?value=${ch.wei}`, "the pre-filled send goes to the wallet itself");
  assert.ok(ch.metamask.includes(`/send/${W}@42161?value=${ch.wei}`));
  const wei = (BigInt(ch.amount.slice(6)) * 10n ** 10n).toString();
  const now = Math.floor(Date.now() / 1000);
  let txs = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => ({ ok: true, status: 200, json: async () => ({ status: "1", message: "OK", result: txs }) });
  try {
    txs = [{ hash: "0xold", from: W, to: W, value: wei, timeStamp: String(now - 7200), isError: "0" }]; // before the challenge
    assert.equal((await checkChallenge(ch.token)).ok, false);
    txs = [{ hash: "0xother", from: W, to: "0x00000000000000000000000000000000000000ee", value: wei, timeStamp: String(now), isError: "0" }]; // not to itself
    assert.equal((await checkChallenge(ch.token)).ok, false);
    txs = [{ hash: "0xgood", from: W, to: W, value: wei, timeStamp: String(now), isError: "0" }];
    const r = await checkChallenge(ch.token);
    assert.equal(r.ok, true);
    assert.equal(readShare(r.proof).a, W);
    await assert.rejects(checkChallenge(`${ch.token}x`), /expired/);
  } finally {
    globalThis.fetch = real;
  }
});

test("Solana: swaps, transfers, memecoins, holdings and the ownership check (Helius faked)", async () => {
  const W = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", FRIEND = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
  const MEME = "WifHat1111111111111111111111111111111111111";
  const T = Date.UTC(2026, 6, 1) / 1000;
  const txs = [
    { signature: "S4", timestamp: T + 300, feePayer: W, fee: 5000, source: "RAYDIUM", type: "SWAP",
      accountData: [{ account: W, nativeBalanceChange: 3e9 - 5000, tokenBalanceChanges: [] }, { account: "ATA1", nativeBalanceChange: 0, tokenBalanceChanges: [{ userAccount: W, tokenAccount: "ATA1", mint: MEME, rawTokenAmount: { tokenAmount: "-500000000000", decimals: 6 } }] }],
      nativeTransfers: [{ fromUserAccount: "POOL2", toUserAccount: W, amount: 3e9 }], tokenTransfers: [{ fromUserAccount: W, toUserAccount: "POOL2", mint: MEME, tokenAmount: 500000, tokenStandard: "Fungible" }] },
    { signature: "S3", timestamp: T + 200, feePayer: W, fee: 5000, source: "JUPITER", type: "SWAP", transactionError: { InstructionError: [0, "Custom"] },
      accountData: [{ account: W, nativeBalanceChange: -5000, tokenBalanceChanges: [] }], nativeTransfers: [], tokenTransfers: [] },
    { signature: "S2", timestamp: T + 100, feePayer: FRIEND, fee: 5000, source: "SYSTEM_PROGRAM", type: "TRANSFER",
      accountData: [{ account: W, nativeBalanceChange: 5e8, tokenBalanceChanges: [] }], nativeTransfers: [{ fromUserAccount: FRIEND, toUserAccount: W, amount: 5e8 }], tokenTransfers: [] },
    { signature: "S1", timestamp: T, feePayer: W, fee: 5000, source: "PUMP_FUN", type: "SWAP",
      accountData: [{ account: W, nativeBalanceChange: -(1e9 + 5000 + 2039280), tokenBalanceChanges: [] }, { account: "ATA1", nativeBalanceChange: 2039280, tokenBalanceChanges: [{ userAccount: W, tokenAccount: "ATA1", mint: MEME, rawTokenAmount: { tokenAmount: "1000000000000", decimals: 6 } }] }],
      nativeTransfers: [{ fromUserAccount: W, toUserAccount: "POOL", amount: 1e9 }], tokenTransfers: [{ fromUserAccount: "POOL", toUserAccount: W, mint: MEME, tokenAmount: 1000000, tokenStandard: "Fungible" }] },
  ];
  let selfLamports = 0, challengeAt = 0;
  const json = (b) => ({ ok: true, status: 200, json: async () => b });
  const real = globalThis.fetch, oldKey = process.env.HELIUS_API_KEY;
  process.env.HELIUS_API_KEY = "test";
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes("/v0/addresses/")) return json(u.includes(W) ? txs : []);
    if (u.includes("helius-rpc.com/?api-key")) {
      const { method, params } = JSON.parse(opts.body);
      if (method === "getAssetBatch") return json({ result: params.ids.map((id) => ({ id, interface: "FungibleToken", token_info: { symbol: "WIFHAT" }, content: { metadata: { name: "Wif Hat" } } })) });
      if (method === "getAssetsByOwner") return json({ result: { nativeBalance: { lamports: 2e9, total_price: 400 }, items: [{ interface: "FungibleToken", token_info: { symbol: "WIFHAT", balance: "500000000000", decimals: 6, price_info: { total_price: 50 } }, content: { metadata: { name: "Wif Hat" } } }, { interface: "FungibleToken", token_info: { symbol: "FREE", balance: "1", decimals: 0, price_info: { total_price: 9999 } }, content: { metadata: { name: "Visit claim-rewards.xyz" } } }] } });
      if (method === "getSignaturesForAddress") return json({ result: [{ signature: "P1", blockTime: challengeAt + 30, err: null }] });
      if (method === "getTransaction") return json({ result: { meta: { err: null, innerInstructions: [] }, transaction: { message: { instructions: [{ program: "system", parsed: { type: "transfer", info: { source: W, destination: W, lamports: selfLamports } } }] } } } });
    }
    if (u.includes("coins.llama.fi/prices/current")) return json({ coins: { "coingecko:solana": { price: 200, confidence: 0.99 } } });
    if (u.includes("coins.llama.fi/batchHistorical")) return json({ coins: { "coingecko:solana": { prices: [{ timestamp: T, price: 200 }] } } });
    return json({});
  };
  try {
    const s = await buildStatement(W, { from: "2026-01-01", to: "2026-12-31", now: Date.UTC(2026, 10, 30) });
    assert.equal(s.address, W, "Solana addresses keep their case");
    // In: 0.5 SOL from a friend ($100) + 3 SOL from the sale ($600) + the memecoin bought ($200, valued from the 1 SOL paid).
    assert.equal(s.inUsd, 900);
    // Out: 1 SOL paid ($200; token-account rent isn't spending) + the memecoins sold ($600, valued from the SOL received).
    assert.equal(s.outUsd, 800);
    assert.equal(s.txCount, 3, "three transactions paid by the wallet, incl. the failed one");
    assert.equal(s.memecoins.best.symbol, "WIFHAT");
    assert.equal(s.memecoins.netUsd, 400);
    assert.deepEqual(s.protocols.map((p) => p.name).sort(), ["Jupiter", "Pump.fun", "Raydium"]);
    assert.equal(s.topSenders.find((x) => x.address === FRIEND)?.usd, 100);
    assert.equal(s.holdingsUsd, 450, "SOL + priced token; the scam token is left out");
    assert.equal(s.topChain.name, "Solana");

    const ch = startChallenge(W, "solana");
    assert.ok(ch.link.startsWith(`solana:${W}?amount=${ch.amount}`), "the pre-filled send goes to the wallet itself");
    assert.throws(() => startChallenge(W, "base"), /Solana wallets prove on Solana/);
    challengeAt = readShare(ch.token).at;
    selfLamports = Number(ch.wei) + 10; // wrong amount
    assert.equal((await checkChallenge(ch.token)).ok, false);
    selfLamports = Number(ch.wei);
    const r = await checkChallenge(ch.token);
    assert.equal(r.ok, true);
    assert.equal(readShare(r.proof).a, W);
  } finally {
    globalThis.fetch = real;
    if (oldKey === undefined) delete process.env.HELIUS_API_KEY; else process.env.HELIUS_API_KEY = oldKey;
  }
});

test("public links carry short codes, never wallet addresses", async () => {
  const { saveRefCode, refOwner, saveShare, shareToken, refCodeFor } = await import("../core/links.mjs");
  const { default: share } = await import("../api/share.js");
  const W = "0x00000000000000000000000000000000000000e1", SOLW = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
  const code = await saveRefCode(W);
  assert.match(code, /^[0-9a-z]{8}$/);
  assert.equal(code, refCodeFor(W), "same wallet, same code");
  assert.equal(await refOwner(code), W);
  assert.equal(await refOwner(await saveRefCode(SOLW)), SOLW, "Solana addresses keep their case");
  assert.equal(await refOwner("zzzzzzzz"), null, "unknown codes don't resolve");
  assert.equal(await refOwner(W), W, "old ?ref=0x… links still work");

  const token = signShare({ w: W, ws: [W, "0x00000000000000000000000000000000000000e2"], a: "me.eth", t: "crab", v: 5000, x: 5, c: "Base", p: "2026" });
  const id = await saveShare(token);
  assert.match(id, /^[0-9a-z]{10}$/);
  assert.equal(await shareToken(id), token);
  // The share page for that id: no address anywhere, referral link is the code.
  let html = "";
  await share({ url: `/api/share?d=${id}&r=${code}`, headers: { host: "example.com" } }, { setHeader() {}, end(b) { html = String(b); }, writeHead() {}, set statusCode(v) {} });
  assert.ok(!/0x0{30}/i.test(html), "no wallet address in the page");
  assert.ok(html.includes(`?r=${code}`));
  assert.ok(html.includes(`/api/card?id=${id}`));
});

test("soft profiles: proven wallets pick a unique name; the board shows it, never the address", async () => {
  const { saveProfile, checkName, profileOfWallet } = await import("../core/profiles.mjs");
  const { refCodeFor } = await import("../core/links.mjs");
  const y = String(new Date().getUTCFullYear());
  const A = "0x00000000000000000000000000000000000000f1", B = "0x00000000000000000000000000000000000000f2", C = "0x00000000000000000000000000000000000000f3";
  assert.ok(checkName("ab"), "too short");
  assert.ok(checkName("coinbase_support"), "impersonation is reserved");
  assert.ok(checkName("0xdeadbeef"), "looks like an address");
  assert.equal(checkName("reef.runner"), null);
  await assert.rejects(saveProfile({ wallets: [A], proofs: {}, name: "reefrunner" }), /Prove you own/);
  const r = await saveProfile({ wallets: [A], proofs: own(A), name: "ReefRunner" });
  assert.equal(r.name, "ReefRunner");
  await assert.rejects(saveProfile({ wallets: [B], proofs: own(B), name: "reefrunner" }), /taken/, "names are unique, any case");
  // Adding a wallet later keeps the same profile; renaming frees the old name.
  await saveProfile({ wallets: [A, C], proofs: own(A, C), name: "DeepReef" });
  assert.equal((await profileOfWallet(C)).name, "DeepReef");
  assert.equal((await profileOfWallet(A)).wallets.length, 2);
  await saveProfile({ wallets: [B], proofs: own(B), name: "ReefRunner" });
  assert.equal((await profileOfWallet(B)).name, "ReefRunner");
  // Board rows: profile name, an id instead of the address.
  await joinBoard(signShare({ w: A, a: "0x0000…00f1", t: "crab", v: 7777, x: 7, c: "Base", p: y }), own(A));
  const row = (await leaderboard(100)).volume.find((x) => x.id === refCodeFor(A));
  assert.equal(row.name, "DeepReef");
  assert.equal(row.profile, true);
  assert.equal("address" in row, false);
});

test("profiles v2: X handle, avatar you've reached, and a public page", async () => {
  const { saveProfile, profileByName } = await import("../core/profiles.mjs");
  const { default: userPage } = await import("../api/user.js");
  const y = String(new Date().getUTCFullYear());
  const W = "0x00000000000000000000000000000000000000a7";
  const stmt = signShare({ w: W, a: "0x0000…00a7", t: "dolphin", v: 150000, x: 40, c: "Base", p: y });
  await assert.rejects(saveProfile({ wallets: [W], proofs: own(W), name: "tidepool", x: "not a handle!" }), /X handle/);
  await assert.rejects(saveProfile({ wallets: [W], proofs: own(W), name: "tidepool", avatar: "whale", share: stmt }), /reached/, "can't pick a creature above your tier");
  const r = await saveProfile({ wallets: [W], proofs: own(W), name: "tidepool", x: "@tide_pool", avatar: "shark".replace("shark", "octopus"), share: stmt });
  assert.equal(r.x, "tide_pool");
  assert.equal(r.avatar, "octopus");
  assert.equal(r.best, "dolphin");
  const p = await profileByName("TIDEPOOL");
  assert.equal(p.v, 2);
  assert.ok(p.share, "the card is remembered for the page");
  await joinBoard(stmt, own(W));
  const render = async (url) => { let out = { code: 0, body: "" }; await userPage({ url, headers: { host: "example.com" } }, { setHeader() {}, writeHead(c) { out.code = c; }, set statusCode(c) { out.code = c; }, end(b) { out.body = String(b); } }); return out; };
  const page = await render("/api/user?n=tidepool");
  assert.ok(page.body.includes("tidepool") && page.body.includes("@tide_pool") && page.body.includes("not verified"));
  assert.ok(page.body.includes("/creatures/octopus.svg"));
  assert.ok(page.body.includes(`/api/card?id=${p.share}`));
  assert.ok(!page.body.includes(W), "no wallet address on the page");
  assert.ok(/Referrals<\/span><b>\d+<\/b>/.test(page.body), "referrals shown on the page");
  const { publicProfile } = await import("../core/profiles.mjs");
  const pub = await publicProfile("tidepool");
  assert.equal(pub.referrals, 0);
  assert.equal(JSON.stringify(pub).includes(W), false, "the public profile has no addresses");
  const missing = await render("/api/user?n=%3Cscript%3E");
  assert.ok(!missing.body.includes("<script>"), "names are escaped");
});

test("stats: totals only, no addresses", async () => {
  const { stats, countVisit, countStatement } = await import("../core/stats.mjs");
  await countVisit("v1"); await countVisit("v1"); await countVisit("v2");
  await countStatement();
  const s = await stats();
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(s.visitorsByDay[today], 2, "a visitor counts once a day");
  assert.ok(s.statementsByDay[today] >= 1);
  assert.ok(s.walletsChecked >= 1 && s.onLeaderboard >= 1);
  assert.equal(/0x[0-9a-f]{40}/i.test(JSON.stringify(s)), false);
});

test("an incomplete statement (some chains busy) never lowers an existing board entry", async () => {
  const W = "0x00000000000000000000000000000000000000b9", y = String(new Date().getUTCFullYear());
  await joinBoard(signShare({ w: W, a: "x", t: "crab", v: 9000, x: 9, c: "Base", p: y }), own(W));
  const r = await joinBoard(signShare({ w: W, a: "x", t: "crab", v: 100, x: 1, c: "Base", p: y, e: 1 }), own(W));
  assert.equal(r.kept, true);
  const { refCodeFor } = await import("../core/links.mjs");
  assert.equal((await leaderboard(100)).volume.find((x) => x.id === refCodeFor(W)).volumeUsd, 9000);
});

test("Blockscout out of credits: Ethereum falls back to Routescan (no key needed)", async () => {
  const { fetchChain } = await import("../core/fetch.mjs");
  const W = "0x00000000000000000000000000000000000000c7", T = Date.UTC(2026, 3, 1) / 1000;
  const hits = [];
  const real = globalThis.fetch, oldBs = process.env.BLOCKSCOUT_API_KEY, oldEs = process.env.ETHERSCAN_API_KEY;
  process.env.BLOCKSCOUT_API_KEY = "x"; delete process.env.ETHERSCAN_API_KEY;
  globalThis.fetch = async (url) => {
    const u = String(url);
    const json = (b) => ({ ok: true, status: 200, json: async () => b });
    if (u.includes("api.blockscout.com")) { hits.push("blockscout"); return json({ status: "0", message: "NOTOK", result: "Out of credits" }); }
    if (u.includes("api.routescan.io")) {
      hits.push("routescan");
      if (u.includes("action=txlist&") && !u.includes("sort=asc")) return json({ status: "1", message: "OK", result: [{ hash: "0x1", from: "0xaa", to: W, value: "1000000000000000000", timeStamp: String(T), isError: "0", gasUsed: "21000", gasPrice: "1" }] });
      return json({ status: "0", message: "No transactions found", result: [] });
    }
    return json({});
  };
  try {
    const c = await fetchChain("ethereum", W, { from: T - 10, to: T + 10, deadline: Infinity });
    assert.equal(c.moves.length, 1, "the transfer came from the backup");
    assert.ok(hits.includes("blockscout") && hits.includes("routescan"));
  } finally {
    globalThis.fetch = real;
    if (oldBs === undefined) delete process.env.BLOCKSCOUT_API_KEY; else process.env.BLOCKSCOUT_API_KEY = oldBs;
    if (oldEs !== undefined) process.env.ETHERSCAN_API_KEY = oldEs;
  }
});

test("quick check: a chain the wallet never used costs one call, not eight", async () => {
  const { quietOn } = await import("../core/fetch.mjs");
  const W = "0x00000000000000000000000000000000000000d4";
  const real = globalThis.fetch, old = process.env.BLOCKSCOUT_API_KEY;
  process.env.BLOCKSCOUT_API_KEY = "x";
  const json = (b, status = 200) => ({ ok: status < 400, status, json: async () => b });
  try {
    globalThis.fetch = async () => json({ transactions_count: "0", token_transfers_count: "0" });
    assert.equal(await quietOn("arbitrum", W), true);
    globalThis.fetch = async () => json({ transactions_count: "3", token_transfers_count: "0" });
    assert.equal(await quietOn("arbitrum", W), false);
    globalThis.fetch = async () => json({ message: "Not found" }, 404);
    assert.equal(await quietOn("optimism", W), true, "never-seen address");
    globalThis.fetch = async () => json({ message: "Too many requests" }, 500);
    assert.equal(await quietOn("optimism", W), false, "busy: do the full read");
    assert.equal(await quietOn("bnb", W), false, "only Blockscout chains are checked this way");
  } finally {
    globalThis.fetch = real;
    if (old === undefined) delete process.env.BLOCKSCOUT_API_KEY; else process.env.BLOCKSCOUT_API_KEY = old;
  }
});

test("BNB sells: the BNB a swap pays back is counted (Ankr lists leave it out)", async () => {
  const { nativeBack } = await import("../core/fetch.mjs");
  const W = "0x00000000000000000000000000000000000000b5";
  const ROUTER = "0x10ed43c718714eb63d5aa57b78b54704e256024e";
  const real = globalThis.fetch;
  const wei = (bnb) => `0x${(BigInt(Math.round(bnb * 1e6)) * 10n ** 12n).toString(16)}`;
  const balances = { 0x63: wei(1), 0x64: `0x${(BigInt(wei(1.5)) - 21000n * 10n ** 9n).toString(16)}`, 0x95: wei(2), 0x96: wei(2) };
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    assert.ok(String(url).startsWith("https://rpc.ankr.com/bsc/"));
    const body = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => body.map((c) => ({ jsonrpc: "2.0", id: c.id, result: balances[Number(c.params[1])] })) };
  };
  try {
    const txRows = [
      { hash: "0xsell", blockNumber: "0x64", timestamp: "0x10", from: W, to: ROUTER, value: "0x0", gasUsed: "0x5208", gasPrice: "0x3b9aca00", status: "0x1" },
      { hash: "0xgift", blockNumber: "0x96", timestamp: "0x20", from: W, to: ROUTER, value: "0x0", gasUsed: "0x0", gasPrice: "0x0", status: "0x1" },
      { hash: "0xbuy", blockNumber: "0x70", timestamp: "0x18", from: W, to: ROUTER, value: wei(1), gasUsed: "0x0", gasPrice: "0x0", status: "0x1" },
    ];
    const moves = [
      { hash: "0xsell", dir: "out", kind: "token" },
      { hash: "0xgift", dir: "out", kind: "token" },
      { hash: "0xbuy", dir: "out", kind: "native" }, { hash: "0xbuy", dir: "in", kind: "token" },
    ];
    const r = await nativeBack("bnb", W, txRows, moves);
    assert.equal(r.partial, false);
    assert.equal(r.moves.length, 1, "only the sell paid BNB back; the plain token send and the buy add nothing");
    assert.equal(r.moves[0].hash, "0xsell");
    assert.equal(r.moves[0].dir, "in");
    assert.equal(r.moves[0].asset.symbol, "BNB");
    assert.ok(Math.abs(r.moves[0].amount - 0.5) < 1e-12, `got ${r.moves[0].amount}`);
    assert.equal(calls, 1, "all balance reads go in one batched request");
  } finally {
    globalThis.fetch = real;
  }
});

test("daily: 90 questions, 30 per level, each with 4 options and a valid answer", async () => {
  const { ALL_QUESTIONS, BANK } = await import("../core/questions.mjs");
  const { questionFor, LAUNCH } = await import("../core/daily.mjs");
  assert.equal(ALL_QUESTIONS.length, 90);
  for (const l of ["beginner", "intermediate", "expert"]) assert.equal(BANK[l].length, 30);
  for (const q of ALL_QUESTIONS) { assert.equal(q.options.length, 4, q.id); assert.ok(q.a >= 0 && q.a < 4, q.id); assert.equal(new Set(q.options).size, 4, q.id); assert.ok(q.why, q.id); }
  const ids = new Set(Array.from({ length: 90 }, (_, d) => questionFor(LAUNCH + d).id));
  assert.equal(ids.size, 90, "every question once in 90 days");
  assert.deepEqual([0, 1, 2].map((d) => questionFor(LAUNCH + d).level), ["beginner", "intermediate", "expert"]);
});

test("daily: streak XP climbs 1..7 (+5 on day 7), restarts the cycle, and breaks after a missed day", async () => {
  const { claim, DAY_MS, dailyState } = await import("../core/daily.mjs");
  const vid = "v_00000000000000a1";
  const t0 = Date.UTC(2026, 11, 3, 9);
  const gains = [];
  for (let d = 0; d < 9; d++) gains.push((await claim(vid, t0 + d * DAY_MS)).gained);
  assert.deepEqual(gains, [1, 2, 3, 4, 5, 6, 12, 1, 2]);
  const again = await claim(vid, t0 + 8 * DAY_MS + 3600e3);
  assert.equal(again.gained, 0, "one claim a day");
  const s = await dailyState(vid, t0 + 8 * DAY_MS);
  assert.equal(s.streak, 9); assert.equal(s.xp, 36); assert.equal(s.weekDone, 2);
  const broken = await dailyState(vid, t0 + 10 * DAY_MS);
  assert.equal(broken.streak, 0, "missed a day");
  assert.equal((await claim(vid, t0 + 10 * DAY_MS)).streak, 1);
});

test("daily: the question is timed on the server, one try, answer hidden until you answer", async () => {
  const { startQuestion, answerQuestion, DAY_MS } = await import("../core/daily.mjs");
  const t = Date.UTC(2026, 11, 2, 10); // launch day: a beginner question (15 s)
  const vid = "v_00000000000000b2";
  const s1 = await startQuestion(vid, null, t);
  assert.ok(s1.live && !("correct" in s1.live) && !("a" in s1.live), "no answer in the question");
  const again = await startQuestion(vid, null, t + 10_000);
  assert.ok(again.live.remainingMs <= 5000, "reloading doesn't restart the timer");
  const store = await import("../core/store.mjs");
  const rec = JSON.parse(await store.get(`dq:s:${vid}:${Math.floor(t / DAY_MS)}`));
  const r = await answerQuestion(vid, rec.correct, t + 12_000);
  assert.equal(r.correct, true); assert.equal(r.gained, 2);
  const twice = await answerQuestion(vid, rec.correct, t + 13_000);
  assert.equal(twice.already, true); assert.equal(twice.state.xp, 2, "no double XP");
  const late = "v_00000000000000b3";
  await startQuestion(late, null, t);
  const rec2 = JSON.parse(await store.get(`dq:s:${late}:${Math.floor(t / DAY_MS)}`));
  const lr = await answerQuestion(late, rec2.correct, t + 40_000);
  assert.equal(lr.late, true); assert.equal(lr.correct, false); assert.equal(lr.gained, 0);
});

test("daily: 'about you' questions come from the signed statement card", async () => {
  const { personalQuestion, LAUNCH } = await import("../core/daily.mjs");
  const card = { w: ME, n: 1, t: "shark", v: 784200, x: 1284, c: "Base", g: 214, p: "2026" };
  const day = LAUNCH + 4; // first personal day: chain
  const q = personalQuestion(card, day);
  assert.equal(q.options[q.a], "Base"); assert.equal(new Set(q.options).size, 4);
  const v = personalQuestion(card, day + 5);
  assert.equal(v.options[v.a], "$100K – $1M");
  const x = personalQuestion(card, day + 10);
  assert.equal(x.options[x.a], "1,000 – 5,000");
  const g = personalQuestion(card, day + 15);
  assert.equal(g.options[g.a], "$100 – $1,000");
  assert.equal(personalQuestion({ ...card, demo: 1 }, day), null);
});

test("daily: a browser's streak moves onto the profile, which shows it publicly", async () => {
  const { claim, linkProfile, DAY_MS } = await import("../core/daily.mjs");
  const { saveProfile, publicProfile } = await import("../core/profiles.mjs");
  const W = "0x00000000000000000000000000000000000000d7";
  const vid = "v_00000000000000c4";
  const now = Date.now();
  await claim(vid, now - DAY_MS);
  await claim(vid, now);
  await saveProfile({ wallets: [W], proofs: own(W), name: "streaker" });
  await assert.rejects(linkProfile(vid, [W], {}), /Prove/);
  const s = await linkProfile(vid, [W], own(W));
  assert.equal(s.linked, true); assert.equal(s.streak, 2); assert.equal(s.xp, 3);
  assert.equal((await claim(vid, now)).gained, 0, "today's claim carried over");
  const pub = await publicProfile("streaker");
  assert.equal(pub.streak, 2); assert.equal(pub.xp, 3);
});
