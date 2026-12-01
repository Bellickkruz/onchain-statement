// Turns a wallet's history into an account statement.
import { chainInfo, CHAINS, chainsFor, disabledChains, isEvmAddress, isSolAddress, isStable, isWalletAddress, normAddress, SPAM_WORDS } from "./chains.mjs";
import { appName } from "./solana.mjs";
import { emptyChain, fetchChain, fetchHoldings, fetchLabels, fetchNftGallery, fetchPrices, quietOn, safeImage } from "./fetch.mjs";
import { fetchHyperliquid, HL_BRIDGE } from "./hyperliquid.mjs";
import { getJson, UpstreamError } from "./http.mjs";
import { BOTS, protocolForContract } from "./protocols.mjs";
import { fetchFloors, fetchOpenseaNfts, openseaEnabled } from "./opensea.mjs";
import { BADGES, badgesFor, tierFor } from "./tiers.mjs";
import { demoData, DEMO_ADDRESS } from "./demo.mjs";
import { signShare } from "./share.mjs";

const ZERO = "0x0000000000000000000000000000000000000000";
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const cents = (n) => Math.round(n * 100) / 100;
const MAX_ROWS = 400;

export function parseRange(fromStr, toStr, now = Date.now()) {
  const year = new Date(now).getUTCFullYear();
  const from = fromStr ? Date.parse(`${fromStr}T00:00:00Z`) : Date.UTC(year, 0, 1);
  const to = toStr ? Date.parse(`${toStr}T23:59:59Z`) : now;
  if (Number.isNaN(from) || Number.isNaN(to)) throw new UpstreamError("Dates must look like 2026-01-31", 400);
  if (from > to) throw new UpstreamError("The start date is after the end date", 400);
  return { from: Math.floor(from / 1000), to: Math.floor(Math.min(to, now) / 1000) };
}

export const MAX_WALLETS = 5;

async function resolveEns(name) {
  try {
    const d = await getJson(`https://bens.services.blockscout.com/api/v1/1/domains/${encodeURIComponent(name)}`, { timeoutMs: 8000 });
    const a = d?.resolved_address?.hash;
    if (isEvmAddress(a)) return a.toLowerCase();
  } catch {
    /* fall through */
  }
  throw new UpstreamError(`Couldn't find the wallet for ${name}. Check the spelling or paste the 0x… address.`, 400);
}

// "0xabc, 0xdef" / newline / space separated, or an array. Returns unique addresses:
// 0x… and ENS lowercased, Solana kept exactly as typed (its addresses are case-sensitive).
export function parseWallets(input) {
  const parts = (Array.isArray(input) ? input : String(input ?? "").split(/[\s,;]+/)).map((x) => String(x).trim()).filter(Boolean);
  return [...new Set(parts.map((x) => (/^0x/i.test(x) || /\.eth$/i.test(x) || x.toLowerCase() === "demo" ? x.toLowerCase() : x)))];
}

// Several wallets as one account: transfers between them become "to yourself", and a transaction
// both wallets saw is counted once.
function mergeChains(perWallet, set) {
  const byChain = new Map();
  for (const c of perWallet) {
    const m = byChain.get(c.chain) ?? { chain: c.chain, moves: [], gas: [], calls: [], nfts: [], sent: 0, since: null, partial: false, _seenMoves: new Set(), _seenTx: new Set() };
    for (const n of c.nfts ?? []) {
      const key = `n${n.hash}|${n.from}|${n.to}|${n.contract}|${n.tokenId}`;
      if (m._seenTx.has(key)) continue;
      m._seenTx.add(key);
      const dir = set.has(n.from) && set.has(n.to) ? "self" : set.has(n.from) ? "out" : set.has(n.to) ? "in" : null;
      if (dir) m.nfts.push({ ...n, dir });
    }
    for (const mv of c.moves) {
      const key = `${mv.hash}|${mv.from}|${mv.to}|${mv.asset?.id}|${mv.amount}|${mv.kind}`;
      if (m._seenMoves.has(key)) continue;
      m._seenMoves.add(key);
      const dir = set.has(mv.from) && set.has(mv.to) ? "self" : set.has(mv.from) ? "out" : set.has(mv.to) ? "in" : null;
      if (dir) m.moves.push({ ...mv, dir });
    }
    for (const g of c.gas) if (!m._seenTx.has(`g${g.hash}`)) { m._seenTx.add(`g${g.hash}`); m.gas.push(g); }
    for (const x of c.calls ?? []) if (!m._seenTx.has(`c${x.hash}${x.to}`)) { m._seenTx.add(`c${x.hash}${x.to}`); m.calls.push(x); }
    m.sent += c.sent;
    if (c.since) m.since = m.since ? Math.min(m.since, c.since) : c.since;
    m.partial ||= c.partial;
    byChain.set(c.chain, m);
  }
  return [...byChain.values()].map(({ _seenMoves, _seenTx, ...c }) => c);
}

function mergeTrading(list) {
  const t = list.filter((x) => x?.trades);
  if (!t.length) return null;
  const coins = new Map();
  for (const x of t) for (const c of x.topCoins) coins.set(c.coin, (coins.get(c.coin) ?? 0) + c.usd);
  const wins = t.reduce((s, x) => s + (x.wins ?? 0), 0), losses = t.reduce((s, x) => s + (x.losses ?? 0), 0);
  const days = new Set(t.flatMap((x) => x.days ?? []));
  return {
    trades: t.reduce((s, x) => s + x.trades, 0),
    volumeUsd: t.reduce((s, x) => s + x.volumeUsd, 0),
    feesUsd: t.reduce((s, x) => s + x.feesUsd, 0),
    realizedPnlUsd: t.reduce((s, x) => s + x.realizedPnlUsd, 0),
    wins, losses,
    winRate: wins + losses ? wins / (wins + losses) : null,
    tradeDays: days.size || t.reduce((s, x) => s + (x.tradeDays ?? 0), 0),
    topCoins: [...coins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([coin, usd]) => ({ coin, usd })),
    biggestTrade: t.map((x) => x.biggestTrade).filter(Boolean).sort((a, b) => b.usd - a.usd)[0] ?? null,
    partial: t.some((x) => x.partial),
  };
}

async function fetchWallet(address, range) {
  const errors = [];
  const keys = chainsFor(address);
  const sol = isSolAddress(address);
  if (sol && !keys.length) throw new UpstreamError("Solana isn't switched on for this site yet.", 400);
  // Chains this wallet never used: answer "nothing" after one cheap check.
  const quiet = new Set((await Promise.all(keys.map(async (k) => ((await quietOn(k, address).catch(() => false)) ? k : null)))).filter(Boolean));
  const [settled, hl, gallery] = await Promise.all([
    Promise.all(keys.map(async (k) => {
      if (quiet.has(k)) return { hist: emptyChain(k), hold: { holdings: [], ens: null } };
      try {
        const [hist, hold] = await Promise.all([fetchChain(k, address, range), fetchHoldings(k, address)]);
        return { hist, hold };
      } catch (e) {
        errors.push({ chain: CHAINS[k].name, error: e.message });
        return null;
      }
    })),
    sol ? Promise.resolve(null) : fetchHyperliquid(address, range).catch((e) => {
      errors.push({ chain: "Hyperliquid", error: e.message });
      return null;
    }),
    // Pictures of the NFTs held now: OpenSea when a key is set (better images), Blockscout otherwise.
    Promise.all(keys.filter((k) => !CHAINS[k].svm && !quiet.has(k)).map((k) => (openseaEnabled() ? fetchOpenseaNfts(k, address) : Promise.resolve([]))
      .then((list) => (list.length ? list : fetchNftGallery(k, address))).catch(() => []))).then((x) => x.flat()),
  ]);
  const chains = settled.filter(Boolean).map((x) => x.hist);
  const holdings = settled.filter(Boolean).flatMap((x) => x.hold.holdings);
  if (hl?.active) {
    chains.push(hl);
    holdings.push(...hl.holdings);
  }
  return {
    address,
    ok: settled.some(Boolean) || !!hl,
    chains,
    holdings: holdings.map((h) => ({ ...h, wallet: address })),
    nftHeld: settled.filter(Boolean).flatMap((x) => (x.hold.nfts ?? []).map((n) => ({ ...n, wallet: address }))),
    gallery: gallery.map((g) => ({ ...g, wallet: address })),
    ens: settled.find((x) => x?.hold.ens)?.hold.ens ?? null,
    trading: hl?.active ? hl.trading : null,
    errors,
  };
}

export async function buildStatement(input, { from: fromStr, to: toStr, now = Date.now() } = {}) {
  const list = parseWallets(input);
  const demo = list.length === 1 && (list[0] === "demo" || list[0] === DEMO_ADDRESS);
  if (!list.length) throw new UpstreamError("Paste a wallet address (0x…, ENS or Solana).", 400);
  if (list.length > MAX_WALLETS) throw new UpstreamError(`You can combine up to ${MAX_WALLETS} wallets.`, 400);
  if (!demo) {
    // ENS names (bellick.eth) are looked up to their address.
    for (let i = 0; i < list.length; i++) if (/^[a-z0-9-_.]+\.eth$/.test(list[i])) list[i] = await resolveEns(list[i]);
    list.splice(0, list.length, ...new Set(list));
    const bad = list.find((a) => !isWalletAddress(a));
    if (bad) throw new UpstreamError(`"${bad.slice(0, 20)}" isn't a wallet address. Paste a 0x… address, an ENS name or a Solana address.`, 400);
  }
  const addresses = demo ? [DEMO_ADDRESS] : list;
  const address = addresses[0];
  const set = new Set(addresses);
  const range = parseRange(fromStr, toStr, now);
  // Stop fetching older history pages after 35s so very busy wallets still get a (partial) statement.
  if (!demo) range.deadline = Date.now() + 35_000;

  let chains, holdings, ens, priceAt, labels = null, trading = null, wallets, nftHeld = [], gallery = [];
  const errors = [];
  if (demo) {
    ({ chains, holdings, ens, priceAt, labels, trading, nftHeld, gallery } = demoData(range));
    holdings = holdings.map((h) => ({ ...h, wallet: address }));
    wallets = [{ address, ens }];
  } else {
    const per = await Promise.all(addresses.map((a) => fetchWallet(a, range)));
    if (!per.some((w) => w.ok)) throw new UpstreamError("Couldn't reach any chain explorer. Try again in a minute.", 502);
    for (const w of per) for (const e of w.errors) errors.push({ ...e, chain: addresses.length > 1 ? `${e.chain} (${w.ens || short(w.address)})` : e.chain });
    chains = mergeChains(per.flatMap((w) => w.chains), set);
    holdings = per.flatMap((w) => w.holdings);
    nftHeld = per.flatMap((w) => w.nftHeld);
    gallery = per.flatMap((w) => w.gallery);
    ens = per[0].ens;
    trading = mergeTrading(per.map((w) => w.trading));
    wallets = per.map((w) => ({ address: w.address, ens: w.ens, trading: w.trading }));
    priceAt = await fetchPrices([...chains.flatMap((c) => c.moves), ...chains.flatMap((c) => c.gas)]);
  }
  // NFTs held now, valued at their collection's floor (OpenSea key needed; spam skipped first).
  nftHeld = nftHeld.filter((h) => !SPAM_WORDS.test(h.name));
  if (!demo && openseaEnabled()) nftHeld = await fetchFloors(nftHeld).catch(() => nftHeld);
  for (const h of nftHeld) {
    if (h.valueUsd > 0) holdings.push({ chain: h.chain, symbol: h.name, name: h.name, amount: h.count, usd: h.valueUsd, protocol: "NFTs (at floor)", nft: true, wallet: h.wallet ?? address });
  }

  const s = compute(address, range, chains, holdings, priceAt, trading, nftHeld);
  s.nftFloors = demo || openseaEnabled();

  // NFT gallery: the pictures of what's held now, priciest collections first, spam left out.
  const floorOf = new Map(nftHeld.filter((h) => h.floorUsd).map((h) => [`${h.chain}:${h.contract}`, h]));
  const seenNft = new Set();
  s.nftGallery = gallery
    .filter((g) => !SPAM_WORDS.test(`${g.collection} ${g.name}`))
    .filter((g) => !seenNft.has(`${g.chain}:${g.contract}:${g.tokenId}`) && seenNft.add(`${g.chain}:${g.contract}:${g.tokenId}`))
    .map((g) => {
      const f = floorOf.get(`${g.chain}:${g.contract}`);
      const osChain = { ethereum: "ethereum", base: "base", arbitrum: "arbitrum", optimism: "optimism", polygon: "matic" }[g.chain];
      return {
        name: g.name, collection: g.collection, chain: chainInfo(g.chain).name, tokenId: g.tokenId,
        image: g.image?.startsWith("data:") ? safeImage(g.image) : g.image ? safeImage(g.image) : null,
        floorUsd: f?.floorUsd ? cents(f.floorUsd) : null, floor: f?.floor ?? null, floorSymbol: f?.floorSymbol ?? null,
        link: g.opensea || (osChain && /^0x[0-9a-f]{40}$/.test(g.contract) ? `https://opensea.io/assets/${osChain}/${g.contract}/${encodeURIComponent(g.tokenId)}` : null),
      };
    })
    .sort((a, b) => (b.floorUsd ?? 0) - (a.floorUsd ?? 0))
    .slice(0, 24);

  // Name counterparties and the apps the wallet used (ENS names, contract names, explorer tags).
  const callCounts = new Map();
  for (const c of chains) for (const x of c.calls ?? []) {
    const e = callCounts.get(x.to) ?? { chain: x.chain, address: x.to, count: 0 };
    e.count++;
    callCounts.set(x.to, e);
  }
  const topCalls = [...callCounts.values()].sort((a, b) => b.count - a.count).slice(0, 12);
  const topFlows = s._flows.slice(0, 12);
  if (!labels) {
    labels = await fetchLabels([...s.topSenders, ...s.topRecipients, ...topCalls, ...topFlows].filter((x) => x.address !== ZERO && x.address.startsWith("0x")).map((x) => ({ chain: x.chain, address: x.address })));
  }
  // Solana apps come pre-named from Helius ("sol:JUPITER" → Jupiter).
  for (const x of [...s.topSenders, ...s.topRecipients, ...topCalls, ...topFlows, ...callCounts.values(), ...s._flows]) {
    if (x.address?.startsWith("sol:") && !labels[x.address]) labels[x.address] = { name: x.address === "sol:UNKNOWN" ? "Solana program" : appName(x.address), contract: true };
  }
  const protocolOf = (a) => (a === HL_BRIDGE ? "Hyperliquid" : protocolForContract(labels[a]));
  // Friendly names: "Uniswap · UniversalRouter", or just "Aave" when the contract is a generic proxy.
  const nameOf = (a) => {
    if (a === ZERO) return "Minted (new tokens)";
    if (a === HL_BRIDGE) return "Hyperliquid bridge";
    const l = labels[a];
    const proto = protocolOf(a);
    if (proto && l?.contract) {
      if (l.name && l.name.toLowerCase().includes(proto.toLowerCase())) return l.name;
      return l.name && l.name.length <= 24 && !/proxy|upgradeab/i.test(l.name) ? `${proto} · ${l.name}` : proto;
    }
    return l?.name ?? null;
  };
  for (const x of [...s.topSenders, ...s.topRecipients]) {
    x.label = nameOf(x.address);
    x.contract = x.address === ZERO || x.address === HL_BRIDGE || (labels[x.address]?.contract ?? false);
    x.protocol = protocolOf(x.address);
  }
  s.labels = { [HL_BRIDGE]: "Hyperliquid bridge" };
  wallets.forEach((w, i) => { s.labels[w.address] = `Your wallet ${i + 1}${w.ens ? ` (${w.ens})` : ""}`; });
  for (const a of Object.keys(labels)) {
    const n = nameOf(a);
    if (n) s.labels[a] = n;
  }

  // Top protocols: transactions sent to their contracts + money moved with them.
  const protos = new Map();
  const bump = (name, chain, calls, usd) => {
    if (!name) return;
    const p = protos.get(name) ?? { name, interactions: 0, volumeUsd: 0, chains: new Set() };
    p.interactions += calls;
    p.volumeUsd += usd;
    p.chains.add(chainInfo(chain).name);
    protos.set(name, p);
  };
  for (const x of callCounts.values()) bump(protocolOf(x.address), x.chain, x.count, 0);
  for (const f of s._flows) bump(protocolOf(f.address), f.chain, 0, f.usd);
  if (trading?.trades) bump("Hyperliquid", "hypercore", trading.trades, trading.volumeUsd);
  s.protocols = [...protos.values()]
    .map((p) => ({ name: p.name, interactions: p.interactions, volumeUsd: cents(p.volumeUsd), chains: [...p.chains] }))
    .sort((a, b) => b.interactions - a.interactions || b.volumeUsd - a.volumeUsd)
    .slice(0, 10);
  s.topProtocol = s.protocols[0]?.name ?? null;
  s.bots = s.protocols.filter((p) => BOTS.has(p.name)).map((p) => p.name);
  s.badges = badgesFor(s);
  s.badgeList = s.badges.map((key) => ({ key, ...BADGES[key] }));
  delete s._flows;

  // Per-wallet breakdown (only meaningful when wallets are combined).
  s.addresses = addresses;
  s.wallets = wallets.map((w) => {
    const mine = s._priced.filter((m) => m.dir !== "self");
    const inUsd = mine.filter((m) => m.to === w.address).reduce((t, m) => t + m.usd, 0);
    const outUsd = mine.filter((m) => m.from === w.address).reduce((t, m) => t + m.usd, 0);
    const bal = holdings.filter((h) => h.wallet === w.address && h.usd != null).reduce((t, h) => t + h.usd, 0);
    return { address: w.address, name: w.ens || short(w.address), inUsd: cents(inUsd), outUsd: cents(outUsd), tradingUsd: cents(w.trading?.volumeUsd ?? (demo ? trading?.volumeUsd ?? 0 : 0)), balanceUsd: cents(bal) };
  });
  s.selfUsd = cents(s._priced.filter((m) => m.dir === "self").reduce((t, m) => t + m.usd, 0));
  delete s._priced;
  s.displayName = `${ens || short(address)}${addresses.length > 1 ? ` +${addresses.length - 1} wallet${addresses.length > 2 ? "s" : ""}` : ""}`;

  s.ens = ens;
  s.source = demo ? "demo" : "live";
  s.errors = errors;
  s.chainsOff = demo ? [] : disabledChains().map((k) => CHAINS[k].name);
  s.todayPriced = priceAt.todayPriced ?? 0;
  s.share = signShare({
    w: address,
    a: s.displayName,
    n: addresses.length,
    t: s.tier.key,
    v: Math.round(s.tierVolumeUsd),
    x: s.txCount + (trading?.trades ?? 0),
    c: s.topChain?.name ?? "—",
    g: Math.round(s.gasUsd),
    b: s.badges.slice(0, 3),
    p: s.periodLabel,
    ...(addresses.length > 1 ? { ws: addresses } : {}), // all wallets, so the leaderboard can merge entries
    ...(demo ? { demo: 1 } : {}),
    ...(errors.length ? { e: 1 } : {}), // some chains were missing: fine to share, not to rank
  });
  return s;
}

function periodLabel(from, to) {
  const f = new Date(from * 1000), t = new Date(to * 1000);
  const jan1 = f.getUTCMonth() === 0 && f.getUTCDate() === 1;
  if (jan1 && f.getUTCFullYear() === t.getUTCFullYear()) return String(f.getUTCFullYear());
  const fmt = (d) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return `${fmt(f)} – ${fmt(t)}`;
}

const txKey = (m) => `${m.chain}|${m.hash}`;

const MAJORS = new Set(["ETH", "WETH", "BTC", "WBTC", "CBBTC", "TBTC", "STETH", "WSTETH", "RETH", "CBETH", "WEETH", "EZETH", "BNB", "WBNB", "POL", "MATIC", "WPOL", "ARB", "OP", "HYPE", "WHYPE", "SOL", "LINK", "UNI", "AAVE"]);

export function compute(address, range, chains, holdings, priceAt, trading = null, nftHeld = []) {
  const moves = [];
  const pending = [];
  for (const c of chains) {
    for (const m of c.moves) {
      if (m.usd != null) { moves.push(m); continue; }
      const p = priceAt(m.asset.id, m.ts);
      if (p == null) pending.push(m);
      else moves.push({ ...m, usd: m.amount * p });
    }
  }

  // Memecoins and other tokens without a price feed: value them from the trade itself.
  // If you paid 0.5 ETH ($1,600) and got 40M PEPE2 back in the same transaction, those PEPE2 were worth $1,600.
  // Airdropped scam tokens have nothing paid against them, so they stay out.
  const nftTx = new Set(chains.flatMap((c) => (c.nfts ?? []).map(txKey)));
  const pricedByTx = new Map();
  for (const m of moves) {
    if (m.dir === "self") continue;
    const e = pricedByTx.get(txKey(m)) ?? { in: 0, out: 0 };
    e[m.dir] += m.usd;
    pricedByTx.set(txKey(m), e);
  }
  const implied = new Map();
  const resolved = new Set();
  const pendingByTx = new Map();
  for (const m of pending) if (m.dir !== "self" && m.amount > 0) (pendingByTx.get(txKey(m)) ?? pendingByTx.set(txKey(m), []).get(txKey(m))).push(m);
  for (const [k, legs] of pendingByTx) {
    if (nftTx.has(k)) continue;
    const paid = pricedByTx.get(k) ?? { in: 0, out: 0 };
    const uIn = legs.filter((m) => m.dir === "in"), uOut = legs.filter((m) => m.dir === "out");
    let each = 0, side = null;
    if (uIn.length && !uOut.length && paid.out - paid.in > 0) { each = (paid.out - paid.in) / uIn.length; side = uIn; }
    else if (uOut.length && !uIn.length && paid.in - paid.out > 0) { each = (paid.in - paid.out) / uOut.length; side = uOut; }
    if (!side) continue;
    for (const m of side) {
      moves.push({ ...m, usd: each, implied: true });
      resolved.add(m);
      (implied.get(m.asset.id) ?? implied.set(m.asset.id, []).get(m.asset.id)).push({ ts: m.ts, price: each / m.amount });
    }
  }
  let unpriced = 0;
  for (const m of pending) {
    if (resolved.has(m)) continue;
    const known = implied.get(m.asset.id);
    if (!known || m.dir === "self") { unpriced++; continue; }
    const near = known.reduce((b, x) => (Math.abs(x.ts - m.ts) < Math.abs(b.ts - m.ts) ? x : b));
    moves.push({ ...m, usd: m.amount * near.price, implied: true });
  }
  // Unsolicited airdrops: someone sends the wallet a huge bag of a thin token (e.g. memecoins dumped on
  // famous wallets). Price × amount can be millions that could never be sold. A non-major token the wallet
  // only ever received, worth over $250k in one transfer that it didn't pay for, is left out of the totals.
  const sentOut = new Set(moves.filter((m) => m.dir === "out" && m.asset?.id).map((m) => m.asset.id));
  const paidIn = new Set(moves.filter((m) => m.dir === "out").map((m) => `${m.chain}:${m.hash}`)); // txs where the wallet paid: real buys
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i];
    if (m.dir !== "in" || m.kind !== "token" || m.usd <= 250_000 || isStable(m.asset?.symbol) || MAJORS.has(String(m.asset?.symbol).toUpperCase()) || sentOut.has(m.asset?.id) || paidIn.has(`${m.chain}:${m.hash}`)) continue;
    moves.splice(i, 1);
    unpriced++;
  }
  moves.sort((a, b) => b.ts - a.ts);

  const ins = moves.filter((m) => m.dir === "in");
  const outs = moves.filter((m) => m.dir === "out");
  const sum = (arr) => cents(arr.reduce((s, m) => s + cents(m.usd), 0));
  const inUsd = sum(ins), outUsd = sum(outs);

  const group = (arr, key) => {
    const map = new Map();
    for (const m of arr) {
      const k = m[key];
      const e = map.get(k) ?? { address: k, usd: 0, count: 0, chain: m.chain };
      e.usd += m.usd;
      e.count++;
      map.set(k, e);
    }
    return [...map.values()].sort((a, b) => b.usd - a.usd).map((e) => ({ ...e, usd: cents(e.usd) }));
  };
  // Everyone the wallet moved money with, both directions (used for protocol detection).
  const flows = group([...ins.map((m) => ({ ...m, other: m.from })), ...outs.map((m) => ({ ...m, other: m.to }))], "other");

  let gasUsd = 0;
  const perChain = {};
  for (const c of chains) {
    const info = chainInfo(c.chain);
    const pc = (perChain[c.chain] = { key: c.chain, name: info.name, txCount: c.sent, trades: c.chain === "hypercore" ? trading?.trades ?? 0 : 0, moves: 0, inUsd: 0, outUsd: 0, gasUsd: 0, partial: c.partial });
    for (const g of c.gas) {
      const p = priceAt(g.asset.id, g.ts);
      if (p != null) pc.gasUsd += g.amount * p;
    }
    gasUsd += pc.gasUsd;
  }
  for (const m of moves) {
    const pc = perChain[m.chain];
    pc.moves++;
    if (m.dir === "in") pc.inUsd += m.usd;
    if (m.dir === "out") pc.outUsd += m.usd;
  }
  const chainList = Object.values(perChain)
    .map((c) => ({ ...c, inUsd: cents(c.inUsd), outUsd: cents(c.outUsd), gasUsd: cents(c.gasUsd), activity: c.txCount + c.moves + c.trades }))
    .sort((a, b) => b.activity - a.activity);
  const active = chainList.filter((c) => c.activity > 0);

  const tokens = new Map();
  for (const m of moves) {
    if (m.dir === "self") continue;
    const e = tokens.get(m.asset.id) ?? { symbol: m.asset.symbol, usd: 0, count: 0 };
    e.usd += m.usd;
    e.count++;
    tokens.set(m.asset.id, e);
  }
  const tokenList = [...tokens.values()].sort((a, b) => b.usd - a.usd).map((t) => ({ ...t, usd: cents(t.usd) }));
  const stableUsd = moves.filter((m) => m.dir !== "self" && isStable(m.asset.symbol)).reduce((s, m) => s + m.usd, 0);

  // Calendar views.
  const days = new Map();
  const touch = (ts) => {
    const d = new Date(ts * 1000).toISOString().slice(0, 10);
    days.set(d, (days.get(d) ?? 0) + 1);
  };
  moves.forEach((m) => touch(m.ts));
  chains.forEach((c) => c.gas.forEach((g) => touch(g.ts)));
  const busiest = [...days.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  const months = [];
  const start = new Date(range.from * 1000), end = new Date(range.to * 1000);
  for (let y = start.getUTCFullYear(), mo = start.getUTCMonth(); y < end.getUTCFullYear() || (y === end.getUTCFullYear() && mo <= end.getUTCMonth()); mo === 11 ? (y++, mo = 0) : mo++) {
    months.push({ month: `${y}-${String(mo + 1).padStart(2, "0")}`, inUsd: 0, outUsd: 0, count: 0 });
  }
  const byMonth = new Map(months.map((m) => [m.month, m]));
  for (const m of moves) {
    const e = byMonth.get(new Date(m.ts * 1000).toISOString().slice(0, 7));
    if (!e) continue;
    e.count++;
    if (m.dir === "in") e.inUsd += m.usd;
    if (m.dir === "out") e.outUsd += m.usd;
  }
  months.forEach((m) => { m.inUsd = cents(m.inUsd); m.outUsd = cents(m.outUsd); });

  // Where the money is now: by chain, and by protocol (positions we can see but not price are listed too).
  const holdingRows = holdings.map((h) => ({ ...h, chainName: chainInfo(h.chain).name, usd: h.usd == null ? null : cents(h.usd) })).sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1));
  const priced = holdingRows.filter((h) => h.usd != null);
  const holdingsUsd = cents(priced.reduce((s, h) => s + h.usd, 0));
  const holdingChains = Object.values(priced.reduce((acc, h) => {
    (acc[h.chain] ??= { key: h.chain, name: h.chainName, usd: 0 }).usd += h.usd;
    return acc;
  }, {})).map((c) => ({ ...c, usd: cents(c.usd) })).sort((a, b) => b.usd - a.usd);
  const holdingProtocols = Object.values(holdingRows.reduce((acc, h) => {
    const k = h.protocol ?? "In your wallet";
    const e = (acc[k] ??= { name: k, usd: 0, positions: 0, unpriced: 0, chains: new Set() });
    e.positions++;
    e.chains.add(h.chainName);
    if (h.usd == null) e.unpriced++;
    else e.usd += h.usd;
    return acc;
  }, {})).map((p) => ({ ...p, usd: cents(p.usd), chains: [...p.chains] })).sort((a, b) => b.usd - a.usd);

  const biggest = (arr) => {
    const m = arr.reduce((b, x) => (!b || x.usd > b.usd ? x : b), null);
    return m && { usd: cents(m.usd), amount: m.amount, symbol: m.asset.symbol, chain: chainInfo(m.chain).name, ts: m.ts, hash: m.hash, counterparty: m.dir === "in" ? m.from : m.to };
  };

  const txCount = chainList.reduce((s, c) => s + c.txCount, 0);
  const trades = trading?.trades ?? 0;
  const l2Tx = chainList.filter((c) => chainInfo(c.key).l2).reduce((s, c) => s + c.txCount + c.trades, 0);
  const sinceList = chains.map((c) => c.since).filter(Boolean);
  const tradingOut = trading && trading.trades
    ? { ...trading, days: undefined, volumeUsd: cents(trading.volumeUsd), feesUsd: cents(trading.feesUsd), realizedPnlUsd: cents(trading.realizedPnlUsd), topCoins: trading.topCoins.map((c) => ({ ...c, usd: cents(c.usd) })), biggestTrade: trading.biggestTrade && { ...trading.biggestTrade, usd: cents(trading.biggestTrade.usd) } }
    : null;

  // Memecoins & small tokens: everything we priced from trades.
  const memes = new Map();
  for (const m of moves) {
    if (!m.implied || m.dir === "self" || isStable(m.asset.symbol)) continue;
    const e = memes.get(m.asset.id) ?? { symbol: m.asset.symbol, chain: chainInfo(m.chain).name, boughtUsd: 0, soldUsd: 0, buys: 0, sells: 0 };
    if (m.dir === "in") { e.boughtUsd += m.usd; e.buys++; } else { e.soldUsd += m.usd; e.sells++; }
    memes.set(m.asset.id, e);
  }
  const memeList = [...memes.values()].map((e) => ({ ...e, boughtUsd: cents(e.boughtUsd), soldUsd: cents(e.soldUsd), netUsd: cents(e.soldUsd - e.boughtUsd), multiple: e.boughtUsd > 0 && e.sells ? e.soldUsd / e.boughtUsd : null }));
  const closed = memeList.filter((e) => e.sells && e.buys);
  const memecoins = memeList.length ? {
    tokens: memeList.length,
    trades: memeList.reduce((t, e) => t + e.buys + e.sells, 0),
    boughtUsd: cents(memeList.reduce((t, e) => t + e.boughtUsd, 0)),
    soldUsd: cents(memeList.reduce((t, e) => t + e.soldUsd, 0)),
    netUsd: cents(memeList.reduce((t, e) => t + e.netUsd, 0)),
    winners: closed.filter((e) => e.netUsd > 0).length,
    losers: closed.filter((e) => e.netUsd < 0).length,
    best: closed.slice().sort((a, b) => b.netUsd - a.netUsd)[0] ?? null,
    worst: closed.slice().sort((a, b) => a.netUsd - b.netUsd)[0] ?? null,
    bestMultiple: Math.max(0, ...closed.map((e) => e.multiple ?? 0)),
    list: memeList.sort((a, b) => b.boughtUsd + b.soldUsd - (a.boughtUsd + a.soldUsd)).slice(0, 10),
  } : null;

  // NFTs: what each was bought, minted or sold for = the payment in the same transaction.
  const ZERO_ = "0x0000000000000000000000000000000000000000";
  const sentTx = new Set(chains.flatMap((c) => c.gas.map(txKey)));
  const paidByTx = new Map();
  for (const m of moves) {
    if (m.dir === "self") continue;
    const e = paidByTx.get(txKey(m)) ?? { in: 0, out: 0 };
    e[m.dir] += m.usd;
    paidByTx.set(txKey(m), e);
  }
  const nftEvents = chains.flatMap((c) => c.nfts ?? []).filter((n) => n.dir !== "self" && !SPAM_WORDS.test(n.name));
  const qtyByTx = new Map();
  for (const n of nftEvents) {
    const k = `${txKey(n)}|${n.dir}`;
    qtyByTx.set(k, (qtyByTx.get(k) ?? 0) + n.qty);
  }
  const cols = new Map();
  const nft = { bought: 0, spentUsd: 0, sold: 0, earnedUsd: 0, minted: 0, mintUsd: 0, received: 0, sent: 0 };
  for (const n of nftEvents) {
    const pay = paidByTx.get(txKey(n)) ?? { in: 0, out: 0 };
    const share = n.qty / (qtyByTx.get(`${txKey(n)}|${n.dir}`) || 1);
    const c = cols.get(n.contract) ?? { name: n.name, chain: chainInfo(n.chain).name, bought: 0, sold: 0, minted: 0, spentUsd: 0, earnedUsd: 0 };
    if (n.dir === "in") {
      if (n.from === ZERO_ && sentTx.has(txKey(n))) { nft.minted += n.qty; nft.mintUsd += pay.out * share; c.minted += n.qty; c.spentUsd += pay.out * share; }
      else if (pay.out > 0) { nft.bought += n.qty; nft.spentUsd += pay.out * share; c.bought += n.qty; c.spentUsd += pay.out * share; }
      else nft.received += n.qty;
    } else if (pay.in > 0) { nft.sold += n.qty; nft.earnedUsd += pay.in * share; c.sold += n.qty; c.earnedUsd += pay.in * share; }
    else nft.sent += n.qty;
    if (c.bought || c.sold || c.minted) cols.set(n.contract, c);
  }
  const colList = [...cols.values()].map((c) => ({ ...c, spentUsd: cents(c.spentUsd), earnedUsd: cents(c.earnedUsd), netUsd: cents(c.earnedUsd - c.spentUsd) }));
  const held = nftHeld.filter((h) => !SPAM_WORDS.test(h.name));
  const heldCols = Object.values(held.reduce((acc, h) => {
    const e = (acc[`${h.chain}:${h.contract}`] ??= { name: h.name, chain: chainInfo(h.chain).name, count: 0, floor: h.floor ?? null, floorSymbol: h.floorSymbol ?? null, floorUsd: h.floorUsd ?? null, valueUsd: 0 });
    e.count += h.count;
    e.valueUsd += h.valueUsd ?? 0;
    return acc;
  }, {})).map((c) => ({ ...c, floorUsd: c.floorUsd == null ? null : cents(c.floorUsd), valueUsd: cents(c.valueUsd) }))
    .sort((a, b) => b.valueUsd - a.valueUsd || b.count - a.count);
  const nfts = nftEvents.length || heldCols.length ? {
    ...nft,
    spentUsd: cents(nft.spentUsd), earnedUsd: cents(nft.earnedUsd), mintUsd: cents(nft.mintUsd),
    netUsd: cents(nft.earnedUsd - nft.spentUsd - nft.mintUsd),
    collectionsTraded: colList.length,
    collections: colList.sort((a, b) => b.spentUsd + b.earnedUsd - (a.spentUsd + a.earnedUsd)).slice(0, 8),
    bestFlip: colList.filter((c) => c.sold && c.netUsd > 0).sort((a, b) => b.netUsd - a.netUsd)[0] ?? null,
    held: { count: heldCols.reduce((t, c) => t + c.count, 0), collections: heldCols.length, valueUsd: cents(heldCols.reduce((t, c) => t + c.valueUsd, 0)), priced: heldCols.filter((c) => c.floorUsd != null).length, top: heldCols.slice(0, 8) },
  } : null;

  const s = {
    address,
    from: range.from,
    to: range.to,
    periodLabel: periodLabel(range.from, range.to),
    inUsd, outUsd,
    netUsd: cents(inUsd - outUsd),
    volumeUsd: cents(inUsd + outUsd),
    trading: tradingOut,
    // Tier and leaderboard use everything the wallet generated: money moved + Hyperliquid trading volume.
    tierVolumeUsd: cents(inUsd + outUsd + (tradingOut?.volumeUsd ?? 0)),
    gasUsd: cents(gasUsd),
    txCount,
    transfersIn: ins.length,
    transfersOut: outs.length,
    counterparties: new Set([...ins.map((m) => m.from), ...outs.map((m) => m.to)]).size,
    topSenders: group(ins, "from").slice(0, 5),
    topRecipients: group(outs, "to").slice(0, 5),
    chains: chainList,
    chainsActive: active.length,
    topChain: active[0] ? { key: active[0].key, name: active[0].name } : null,
    tokens: tokenList.slice(0, 10),
    tokensTouched: tokenList.length,
    topToken: tokenList[0]?.symbol ?? null,
    stableUsd: cents(stableUsd),
    biggestIn: biggest(ins),
    biggestOut: biggest(outs),
    months,
    activeDays: days.size,
    busiestDay: busiest ? { date: busiest[0], count: busiest[1] } : null,
    onchainSince: sinceList.length ? Math.min(...sinceList) : null,
    holdings: holdingRows.slice(0, 30),
    holdingsUsd,
    holdingChains,
    holdingProtocols,
    l2Share: txCount + trades ? l2Tx / (txCount + trades) : 0,
    unpriced,
    impliedPriced: moves.filter((m) => m.implied).length,
    memecoins,
    nfts,
    partial: chainList.some((c) => c.partial),
    rows: moves.slice(0, MAX_ROWS).map((m) => ({
      ts: m.ts, chain: chainInfo(m.chain).name, hash: m.hash, explorer: chainInfo(m.chain).explorer + m.hash,
      dir: m.dir, symbol: m.asset.symbol, amount: m.amount, usd: cents(m.usd),
      counterparty: m.dir === "in" ? m.from : m.to,
      wallet: m.dir === "in" ? m.to : m.from,
      other: m.dir === "self" ? m.to : null,
    })),
    rowCount: moves.length,
    _flows: flows,
    _priced: moves,
  };
  s.tier = tierFor(s.tierVolumeUsd);
  s.badges = badgesFor(s);
  s.badgeList = s.badges.map((key) => ({ key, ...BADGES[key] }));
  return s;
}
