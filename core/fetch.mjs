// Pulls a wallet's raw history, holdings and prices from public APIs:
//   Blockscout for most chains, Etherscan V2 for HyperEVM, Ankr for BNB Chain (and Base when keyed),
//   DefiLlama for current and historical USD prices.
import { CHAINS, SPAM_WORDS, sourceOf } from "./chains.mjs";
import { protocolForToken } from "./protocols.mjs";
import { getJson, pool, UpstreamError } from "./http.mjs";
import { fetchChainSolana, fetchHoldingsSolana, recentSentSolana } from "./solana.mjs";

const PAGE = 1000;
const MAX_PAGES = 8; // up to 8,000 rows per list per chain; more than that is flagged as partial

export function toUnits(raw, decimals) {
  let v;
  try {
    v = BigInt(raw ?? 0);
  } catch {
    return 0;
  }
  const neg = v < 0n;
  if (neg) v = -v;
  const s = v.toString().padStart(decimals + 1, "0");
  const n = Number(`${s.slice(0, s.length - decimals)}.${decimals ? s.slice(-decimals) : "0"}`);
  return neg ? -n : n;
}
const num = (v) => (typeof v === "string" && v.startsWith("0x") ? Number(BigInt(v)) : Number(v ?? 0));
const big = (v) => {
  try {
    return BigInt(v ?? 0);
  } catch {
    return 0n;
  }
};
const nativeAsset = (chain) => ({ id: CHAINS[chain].native.id, symbol: CHAINS[chain].native.symbol, name: CHAINS[chain].native.symbol, contract: null });

// ---------- Etherscan-style APIs (Blockscout, Etherscan V2) ----------
// Blockscout: with BLOCKSCOUT_API_KEY we use its universal API (one host, chain picked by id);
// without it, each chain's own explorer (fine for a few lookups, rate-limited for servers).
const bsKey = () => process.env.BLOCKSCOUT_API_KEY;
// Backups for Blockscout chains, tried in order when Blockscout's daily credits run out:
//   1. Etherscan V2 (free key, ETHERSCAN_API_KEY) for the chains its free plan covers
//   2. Routescan (free, no key) — Ethereum
//   3. Ankr (ANKR_API_KEY; slow on the free plan) — Ethereum, Arbitrum, Optimism
// After an "out of credits", that chain skips Blockscout for 15 minutes; a backup that says it doesn't
// cover a chain is skipped for an hour.
const esKey = () => process.env.ETHERSCAN_API_KEY;
const dryUntil = new Map();
const skipUntil = new Map();
const OUT_OF_CREDITS = /out of credits|credits|too many requests|rate limit|limit (reached|exhausted)/i;
const NOT_COVERED = /not supported|chain not supported|upgrade|invalid api key|missing\/invalid|paid plan|api pro/i;
const isDry = (chain) => (dryUntil.get(chain) ?? 0) > Date.now();
export function backupsFor(chain) {
  const c = CHAINS[chain];
  if (c.source !== "blockscout" || c.paidOnBlockscout) return [];
  const out = [];
  if (esKey() && c.chainId) out.push("etherscan");
  if (c.routescan) out.push("routescan");
  if (c.ankr && process.env.ANKR_API_KEY) out.push("ankr");
  return out.filter((via) => (skipUntil.get(`${via}:${chain}`) ?? 0) <= Date.now());
}
const canBackup = (chain) => backupsFor(chain).some((v) => v !== "ankr");

function accountUrl(chain, action, address, via = null) {
  const c = CHAINS[chain];
  if (via === "routescan") return `https://api.routescan.io/v2/network/mainnet/evm/${c.chainId}/etherscan/api?module=account&action=${action}&address=${address}`;
  if (via === "etherscan" || c.source === "etherscan") return `https://api.etherscan.io/v2/api?chainid=${c.chainId}&apikey=${esKey()}&module=account&action=${action}&address=${address}`;
  if (bsKey() && !c.paidOnBlockscout) return `https://api.blockscout.com/v2/api?chain_id=${c.chainId}&apikey=${bsKey()}&module=account&action=${action}&address=${address}`;
  return `${c.blockscout}/api?module=account&action=${action}&address=${address}`;
}
// Blockscout REST v2, e.g. bsRest("base", `/addresses/${a}/token-balances`)
export function bsRest(chain, path) {
  const c = CHAINS[chain];
  if (bsKey() && !c.paidOnBlockscout) return `https://api.blockscout.com/${c.chainId}/api/v2${path}${path.includes("?") ? "&" : "?"}apikey=${bsKey()}`;
  return `${c.blockscout}/api/v2${path}`;
}

// Newest first, stopping once rows are older than `from`.
// `deadline` (ms timestamp) stops paging early on huge wallets so the server answers in time;
// the chain is then flagged as partial.
async function listAll(chain, action, address, from, deadline = Infinity, via = null) {
  const base = `${accountUrl(chain, action, address, via)}&sort=desc&offset=${PAGE}`;
  const rows = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = await getJson(`${base}&page=${page}`, { timeoutMs: 15000 });
    const batch = Array.isArray(body?.result) ? body.result : [];
    if (!batch.length && body?.status === "0" && body?.message && !/no (transactions|token transfers|internal)/i.test(body.message)) {
      throw new UpstreamError(String(body.result || body.message), 502);
    }
    rows.push(...batch);
    if (batch.length < PAGE) return { rows, partial: false };
    if (Number(batch[batch.length - 1].timeStamp) < from) return { rows, partial: false };
    if (Date.now() > deadline) break;
  }
  return { rows, partial: true };
}

async function firstSeen(chain, address, via = null) {
  try {
    const body = await getJson(`${accountUrl(chain, "txlist", address, via)}&sort=asc&page=1&offset=1`, { timeoutMs: 10000 });
    const t = Array.isArray(body?.result) ? body.result[0] : null;
    return t ? Number(t.timeStamp) : null;
  } catch {
    return null;
  }
}

// Every value movement touching the wallet on one chain, normalised.
// moves: value in/out · gas: fees paid · calls: transactions sent (who the wallet talked to)
export async function fetchChain(chain, address, range) {
  if (CHAINS[chain].svm) return fetchChainSolana(address, range);
  if (sourceOf(CHAINS[chain]) === "ankr") return fetchChainAnkr(chain, address, range);
  const backups = backupsFor(chain);
  const order = isDry(chain) && backups.length ? backups : [null, ...backups];
  let firstErr = null;
  for (const via of order) {
    try {
      return via === "ankr" ? await fetchChainAnkr(chain, address, range) : await fetchChainVia(chain, address, range, via);
    } catch (e) {
      firstErr ??= e;
      if (via === null) {
        if (!backups.length || !OUT_OF_CREDITS.test(e.message)) throw e;
        dryUntil.set(chain, Date.now() + 15 * 60 * 1000);
      } else if (NOT_COVERED.test(e.message)) skipUntil.set(`${via}:${chain}`, Date.now() + 60 * 60 * 1000);
    }
  }
  throw new UpstreamError(`${firstErr?.message ?? "Unavailable"} (backups busy too)`, 502);
}

async function fetchChainVia(chain, address, range, via) {
  const { from, to, deadline } = range;
  const me = address.toLowerCase();
  const c = CHAINS[chain];
  const none = () => ({ rows: [], partial: false });
  const [txs, internals, tokens, nft721, nft1155, since] = await Promise.all([
    listAll(chain, "txlist", me, from, deadline, via),
    listAll(chain, "txlistinternal", me, from, deadline, via).catch(none),
    listAll(chain, "tokentx", me, from, deadline, via),
    listAll(chain, "tokennfttx", me, from, deadline, via).catch(none),
    listAll(chain, "token1155tx", me, from, deadline, via).catch(none),
    firstSeen(chain, me, via),
  ]);
  const inRange = (r) => {
    const ts = Number(r.timeStamp);
    return ts >= from && ts <= to;
  };
  const dir = (f, t) => (f === me && t === me ? "self" : f === me ? "out" : "in");
  const moves = [], gas = [], calls = [];
  let sent = 0;

  for (const t of txs.rows.filter(inRange)) {
    const f = (t.from ?? "").toLowerCase();
    const to_ = (t.to || t.contractAddress || "").toLowerCase();
    if (f === me) {
      sent++;
      if (to_) calls.push({ chain, to: to_, ts: Number(t.timeStamp), hash: t.hash });
      gas.push({ chain, hash: t.hash, ts: Number(t.timeStamp), amount: toUnits(big(t.gasUsed) * big(t.gasPrice), 18), asset: nativeAsset(chain) });
    }
    if (t.isError === "1" || big(t.value) === 0n) continue;
    moves.push({ chain, hash: t.hash, ts: Number(t.timeStamp), from: f, to: to_, dir: dir(f, to_), amount: toUnits(t.value, 18), asset: nativeAsset(chain), kind: "native" });
  }
  for (const t of internals.rows.filter(inRange)) {
    if (t.isError === "1" || big(t.value) === 0n) continue;
    const f = (t.from ?? "").toLowerCase();
    const to_ = (t.to ?? "").toLowerCase();
    if (f !== me && to_ !== me) continue;
    moves.push({ chain, hash: t.hash, ts: Number(t.timeStamp), from: f, to: to_, dir: dir(f, to_), amount: toUnits(t.value, 18), asset: nativeAsset(chain), kind: "internal" });
  }
  for (const t of tokens.rows.filter(inRange)) {
    const f = (t.from ?? "").toLowerCase();
    const to_ = (t.to ?? "").toLowerCase();
    const contract = (t.contractAddress ?? "").toLowerCase();
    moves.push({
      chain, hash: t.hash, ts: Number(t.timeStamp), from: f, to: to_, dir: dir(f, to_),
      amount: toUnits(t.value, Number(t.tokenDecimal || 0)),
      asset: { id: `${c.llama}:${contract}`, symbol: t.tokenSymbol || "?", name: t.tokenName || "Unknown token", contract },
      kind: "token",
    });
  }
  // NFTs (ERC-721 and ERC-1155). Their value comes later, from the payment in the same transaction.
  const nfts = [];
  for (const [rows, std] of [[nft721.rows, "ERC-721"], [nft1155.rows, "ERC-1155"]]) {
    for (const t of rows.filter(inRange)) {
      const f = (t.from ?? "").toLowerCase();
      const to_ = (t.to ?? "").toLowerCase();
      if (f !== me && to_ !== me) continue;
      nfts.push({
        chain, hash: t.hash, ts: Number(t.timeStamp), from: f, to: to_, dir: dir(f, to_),
        contract: (t.contractAddress ?? "").toLowerCase(), name: t.tokenName || t.tokenSymbol || "Unnamed collection",
        tokenId: String(t.tokenID ?? ""), qty: std === "ERC-1155" ? Math.max(1, Number(t.tokenValue || 1)) : 1, std,
      });
    }
  }
  return { chain, moves, gas, calls, nfts, sent, since, partial: txs.partial || tokens.partial || nft721.partial };
}

// ---------- Ankr (BNB Chain, plus Base and Polygon on hosted servers) ----------
// The free plan has a low call rate, so calls go one at a time, spaced out, and wait when told to.
let ankrNext = 0;
async function ankrSlot() {
  const now = Date.now();
  const slot = Math.max(now, ankrNext);
  ankrNext = slot + 700;
  if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
}
async function ankr(method, params, tries = 0) {
  await ankrSlot();
  try {
    return await ankrOnce(method, params);
  } catch (e) {
    const wait = /retry in (\d+)s/i.exec(e.message)?.[1];
    if ((wait || e.status === 429) && tries < 2) {
      const ms = Math.min(Number(wait ?? 5), 12) * 1000;
      ankrNext = Math.max(ankrNext, Date.now() + ms);
      return ankr(method, params, tries + 1);
    }
    throw e;
  }
}
async function ankrOnce(method, params) {
  const res = await fetch(`https://rpc.ankr.com/multichain/${process.env.ANKR_API_KEY}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(20000),
  }).catch(() => {
    throw new UpstreamError("Ankr did not answer in time", 0);
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) throw new UpstreamError(body?.error?.message || `Ankr returned HTTP ${res.status}`, res.status);
  return body.result;
}

async function ankrPages(method, params, key, deadline = Infinity) {
  const out = [];
  let pageToken;
  for (let i = 0; i < MAX_PAGES; i++) {
    const r = await ankr(method, { ...params, pageSize: 1000, descOrder: true, ...(pageToken ? { pageToken } : {}) });
    out.push(...(r?.[key] ?? []));
    pageToken = r?.nextPageToken;
    if (!pageToken) return { rows: out, partial: false };
    if (Date.now() > deadline) break;
  }
  return { rows: out, partial: true };
}

async function fetchChainAnkr(chain, address, { from, to, deadline }) {
  const me = address.toLowerCase();
  const c = CHAINS[chain];
  const base = { blockchain: c.ankr, address: [me], fromTimestamp: from, toTimestamp: to };
  const [txs, tokens] = await Promise.all([
    ankrPages("ankr_getTransactionsByAddress", base, "transactions", deadline),
    ankrPages("ankr_getTokenTransfers", base, "transfers", deadline),
  ]);
  const dir = (f, t) => (f === me && t === me ? "self" : f === me ? "out" : "in");
  const moves = [], gas = [], calls = [];
  let sent = 0;
  for (const t of txs.rows) {
    const ts = num(t.timestamp);
    if (ts < from || ts > to) continue;
    const f = (t.from ?? "").toLowerCase();
    const to_ = (t.to || t.contractAddress || "").toLowerCase();
    if (f === me) {
      sent++;
      if (to_) calls.push({ chain, to: to_, ts, hash: t.hash });
      gas.push({ chain, hash: t.hash, ts, amount: toUnits(big(t.gasUsed ?? t.cumulativeGasUsed) * big(t.gasPrice), 18), asset: nativeAsset(chain) });
    }
    const ok = t.status == null || num(t.status) === 1;
    if (!ok || big(t.value) === 0n) continue;
    moves.push({ chain, hash: t.hash, ts, from: f, to: to_, dir: dir(f, to_), amount: toUnits(big(t.value), 18), asset: nativeAsset(chain), kind: "native" });
  }
  for (const t of tokens.rows) {
    const ts = num(t.timestamp);
    if (ts < from || ts > to) continue;
    const f = (t.fromAddress ?? "").toLowerCase();
    const to_ = (t.toAddress ?? "").toLowerCase();
    const contract = (t.contractAddress ?? "").toLowerCase();
    const amount = t.valueRawInteger != null ? toUnits(t.valueRawInteger, Number(t.tokenDecimals ?? 18)) : Number(t.value ?? 0);
    moves.push({ chain, hash: t.transactionHash, ts, from: f, to: to_, dir: dir(f, to_), amount, asset: { id: `${c.llama}:${contract}`, symbol: t.tokenSymbol || "?", name: t.tokenName || "Unknown token", contract }, kind: "token" });
  }
  const back = await nativeBack(chain, me, txs.rows.filter((t) => { const ts = num(t.timestamp); return ts >= from && ts <= to; }), moves, deadline);
  moves.push(...back.moves);
  const all = [...txs.rows.map((t) => num(t.timestamp))].filter(Boolean);
  return { chain, moves, gas, calls, nfts: [], sent, since: txs.partial || !all.length ? null : Math.min(...all), partial: txs.partial || tokens.partial || back.partial };
}

// Ankr's lists leave out internal transfers, so the coin a swap pays back (a PancakeSwap or four.meme sell
// for BNB, say) is missing and the sell looks like a loss. For each sent transaction where tokens left the
// wallet and nothing visible came back, read the wallet's balance just before and just after that block:
// what's left after the transactions we already know about in that block is the coin that came back.
const BACK_MAX = 200; // sells checked per chain per statement; more than that is flagged as partial
const BACK_BATCH = 25; // sells per batched request (two balance reads each)

async function ankrRpcBatch(chain, calls) {
  await ankrSlot();
  const res = await fetch(`https://rpc.ankr.com/${CHAINS[chain].ankr}/${process.env.ANKR_API_KEY}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(calls.map(([method, params], id) => ({ jsonrpc: "2.0", id, method, params }))),
    signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  const body = res?.ok ? await res.json().catch(() => null) : null;
  if (!Array.isArray(body)) {
    if (res?.status === 429) ankrNext = Math.max(ankrNext, Date.now() + 5000);
    return null;
  }
  const out = new Array(calls.length).fill(null);
  for (const r of body) if (r && !r.error && Number.isInteger(r.id) && r.id < calls.length) out[r.id] = r.result;
  return out;
}

export async function nativeBack(chain, me, txRows, moves, deadline = Infinity) {
  const byHash = new Map();
  for (const m of moves) {
    const k = (m.hash ?? "").toLowerCase();
    const s = byHash.get(k) ?? { out: false, in: false };
    if (m.dir === "in") s.in = true;
    if (m.dir === "out" && m.kind === "token") s.out = true;
    byHash.set(k, s);
  }
  const block = (t) => num(t.blockNumber);
  const ok = (t) => t.status == null || num(t.status) === 1;
  const candidates = [];
  for (const t of txRows) {
    const s = byHash.get((t.hash ?? "").toLowerCase());
    if ((t.from ?? "").toLowerCase() !== me || !ok(t) || !s?.out || s.in || !block(t)) continue;
    candidates.push(t);
  }
  candidates.sort((a, b) => block(b) - block(a));
  const picked = [];
  const seenBlocks = new Set();
  for (const t of candidates) {
    if (seenBlocks.has(block(t))) continue; // one reading per block; it covers every sell in it
    seenBlocks.add(block(t));
    picked.push(t);
  }
  let partial = picked.length > BACK_MAX;
  const todo = picked.slice(0, BACK_MAX);

  // What we already know moved the balance in each block: sent value and fees out, plain value in.
  const known = new Map();
  for (const t of txRows) {
    const n = block(t);
    if (!seenBlocks.has(n)) continue;
    const f = (t.from ?? "").toLowerCase(), to_ = (t.to ?? "").toLowerCase();
    let d = known.get(n) ?? 0n;
    if (f === me) d -= big(t.gasUsed ?? t.cumulativeGasUsed) * big(t.gasPrice) + (ok(t) ? big(t.value) : 0n);
    if (to_ === me && ok(t)) d += big(t.value);
    known.set(n, d);
  }

  const out = [];
  for (let i = 0; i < todo.length; i += BACK_BATCH) {
    if (Date.now() > deadline) { partial = true; break; }
    const group = todo.slice(i, i + BACK_BATCH);
    const calls = group.flatMap((t) => [
      ["eth_getBalance", [me, `0x${(block(t) - 1).toString(16)}`]],
      ["eth_getBalance", [me, `0x${block(t).toString(16)}`]],
    ]);
    const r = await ankrRpcBatch(chain, calls);
    if (!r) { partial = true; continue; }
    group.forEach((t, j) => {
      const before = r[2 * j], after = r[2 * j + 1];
      if (before == null || after == null) { partial = true; return; }
      const came = big(after) - big(before) - (known.get(block(t)) ?? 0n);
      if (came <= 0n) return;
      out.push({ chain, hash: t.hash, ts: num(t.timestamp), from: (t.to ?? "").toLowerCase(), to: me, dir: "in", amount: toUnits(came, 18), asset: nativeAsset(chain), kind: "internal" });
    });
  }
  return { moves: out, partial };
}

// ---------- Holdings ----------
// What the wallet holds right now on one chain: priced tokens, plus protocol positions even when unpriced.
export async function fetchHoldings(chain, address) {
  if (CHAINS[chain].svm) return fetchHoldingsSolana(address);
  const c = CHAINS[chain];
  if (sourceOf(c) === "ankr") {
    const r = await ankr("ankr_getAccountBalance", { blockchain: [c.ankr], walletAddress: address, onlyWhitelisted: true });
    const out = [];
    for (const a of r?.assets ?? []) {
      if (SPAM_WORDS.test(`${a.tokenName} ${a.tokenSymbol}`)) continue;
      const usd = Number(a.balanceUsd ?? 0);
      if (usd >= 0.01) out.push({ chain, symbol: a.tokenSymbol ?? "?", name: a.tokenName ?? "", amount: Number(a.balance ?? 0), usd, protocol: protocolForToken(a.tokenSymbol, a.tokenName) });
    }
    return { holdings: out, ens: null };
  }
  if (c.source === "etherscan" || (canBackup(chain) && isDry(chain))) {
    const via = c.source === "etherscan" ? "etherscan" : backupsFor(chain).find((v) => v !== "ankr");
    const body = await getJson(`${accountUrl(chain, "balance", address, via)}&tag=latest`, { timeoutMs: 10000 }).catch(() => null);
    const amount = toUnits(body?.result ?? 0, 18);
    if (!(amount > 0)) return { holdings: [], ens: null };
    const p = await getJson(`https://coins.llama.fi/prices/current/${c.native.id}`, { timeoutMs: 8000 }).catch(() => null);
    const price = p?.coins?.[c.native.id]?.price;
    return { holdings: price ? [{ chain, symbol: c.native.symbol, name: c.native.symbol, amount, usd: amount * price, protocol: null }] : [], ens: null };
  }
  const [addr, balances] = await Promise.all([
    getJson(bsRest(chain, `/addresses/${address}`), { timeoutMs: 12000 }).catch(() => null),
    getJson(bsRest(chain, `/addresses/${address}/token-balances`), { timeoutMs: 12000 }).catch(() => []),
  ]);
  const out = [];
  const nftHeld = new Map();
  if (addr?.coin_balance && addr.exchange_rate) {
    const amount = toUnits(addr.coin_balance, 18);
    if (amount > 0) out.push({ chain, symbol: c.native.symbol, name: c.native.symbol, amount, usd: amount * Number(addr.exchange_rate), protocol: null });
  }
  for (const r of Array.isArray(balances) ? balances : balances?.items ?? []) {
    const tok = r.token ?? {};
    if (SPAM_WORDS.test(`${tok.name} ${tok.symbol}`) || (tok.reputation && tok.reputation !== "ok")) continue;
    const protocol = protocolForToken(tok.symbol, tok.name);
    if (tok.type === "ERC-20") {
      const amount = toUnits(r.value, Number(tok.decimals ?? 18));
      if (tok.exchange_rate != null) {
        const usd = amount * Number(tok.exchange_rate);
        if (usd >= 0.01) out.push({ chain, symbol: tok.symbol ?? "?", name: tok.name ?? "", amount, usd, protocol });
      } else if (protocol && amount > 0) {
        out.push({ chain, symbol: tok.symbol ?? "?", name: tok.name ?? "", amount, usd: null, protocol });
      }
    } else if (tok.type === "ERC-721" || tok.type === "ERC-1155") {
      const count = Number(r.value ?? 1) || 1;
      // LP positions held as NFTs (e.g. Uniswap v3): we can see them, not value them.
      if (protocol) out.push({ chain, symbol: tok.symbol ?? "NFT", name: tok.name ?? "", amount: count, usd: null, protocol, nft: true });
      else {
        const k = (tok.address_hash ?? tok.address ?? "").toLowerCase();
        const e = nftHeld.get(k) ?? { chain, contract: k, name: tok.name || tok.symbol || "Unnamed collection", count: 0 };
        e.count += count;
        nftHeld.set(k, e);
      }
    }
  }
  return { holdings: out, nfts: [...nftHeld.values()], ens: addr?.ens_domain_name ?? null };
}

// ---------- Labels ----------
// ENS name, contract name, proxy implementation names and explorer tags (Blockscout chains only).
export async function fetchLabels(pairs) {
  const labels = {};
  const seen = new Set();
  const todo = pairs.filter(({ chain, address }) => CHAINS[chain]?.blockscout && !seen.has(address) && seen.add(address));
  await pool(todo, 8, async ({ chain, address }) => {
    try {
      const a = await getJson(bsRest(chain, `/addresses/${address}`), { timeoutMs: 8000 });
      const implementations = [...(a?.implementations ?? []).map((i) => i?.name), a?.implementation_name].filter(Boolean);
      const tags = [...(a?.metadata?.tags ?? []).map((t) => t?.name), ...(a?.public_tags ?? []).map((t) => t?.display_name ?? t?.label)].filter(Boolean);
      labels[address] = { name: a?.ens_domain_name || a?.name || null, contract: !!a?.is_contract, implementations, tags };
    } catch {
      /* unlabeled is fine */
    }
  });
  return labels;
}

// ---------- Prices ----------
const DAY = 86400;
const dayKey = (ts) => Math.floor(ts / DAY);

// USD price of every asset on the day it moved. Assets with no current price (dead or scam tokens) are dropped.
// Tokens DefiLlama doesn't know (e.g. tokenized stocks on Robinhood Chain) fall back to the explorer's
// current price, flagged as `today` pricing.
export async function fetchPrices(moves) {
  const assets = new Map();
  for (const m of moves) if (m.asset?.id && m.usd == null) assets.set(m.asset.id, { ...m.asset, chain: m.chain });
  const ids = [...assets.keys()].filter((id) => !SPAM_WORDS.test(`${assets.get(id).name} ${assets.get(id).symbol}`));
  const live = new Set();
  for (let i = 0; i < ids.length; i += 60) {
    const chunk = ids.slice(i, i + 60);
    try {
      const body = await getJson(`https://coins.llama.fi/prices/current/${chunk.join(",")}`, { timeoutMs: 12000 });
      for (const [id, p] of Object.entries(body?.coins ?? {})) if (p?.price > 0 && (p.confidence ?? 1) >= 0.8) live.add(id);
    } catch (e) {
      throw new UpstreamError(`Price service unavailable: ${e.message}`, 502);
    }
  }
  // Explorer fallback for tokens DefiLlama doesn't price.
  const flat = {};
  const missing = ids.filter((id) => !live.has(id) && assets.get(id).contract && CHAINS[assets.get(id).chain]?.blockscout).slice(0, 12);
  await pool(missing, 6, async (id) => {
    const a = assets.get(id);
    try {
      const t = await getJson(bsRest(a.chain, `/tokens/${a.contract}`), { timeoutMs: 8000 });
      const p = Number(t?.exchange_rate);
      if (p > 0 && (t?.reputation == null || t.reputation === "ok")) flat[id] = p;
    } catch {
      /* stays unpriced */
    }
  });

  const now = Math.floor(Date.now() / 1000) - 900;
  const wanted = {};
  for (const m of moves) {
    if (!m.asset?.id || !live.has(m.asset.id)) continue;
    (wanted[m.asset.id] ??= new Set()).add(Math.min(dayKey(m.ts) * DAY + DAY / 2, now));
  }
  const jobs = [];
  let cur = {}, n = 0;
  for (const [id, set] of Object.entries(wanted)) {
    for (const ts of set) {
      (cur[id] ??= []).push(ts);
      if (++n >= 120) { jobs.push(cur); cur = {}; n = 0; }
    }
  }
  if (n) jobs.push(cur);
  const prices = {};
  await pool(jobs, 3, async (job) => {
    try {
      const body = await getJson(`https://coins.llama.fi/batchHistorical?coins=${encodeURIComponent(JSON.stringify(job))}&searchWidth=12h`, { timeoutMs: 20000 });
      for (const [id, c] of Object.entries(body?.coins ?? {})) {
        for (const p of c.prices ?? []) if (p.price > 0) (prices[id] ??= {})[dayKey(p.timestamp)] = p.price;
      }
    } catch {
      /* missing days fall back to the nearest known price below */
    }
  });
  const priceAt = (id, ts) => {
    const days = prices[id];
    if (days) {
      const d = dayKey(ts);
      if (days[d] != null) return days[d];
      let best = null, gap = Infinity;
      for (const k of Object.keys(days)) {
        const g = Math.abs(Number(k) - d);
        if (g < gap && g <= 3) { gap = g; best = days[k]; }
      }
      if (best != null) return best;
    }
    return flat[id] ?? null;
  };
  priceAt.todayPriced = Object.keys(flat).length;
  return priceAt;
}

// ---------- NFT gallery ----------
// Turn NFT image links into something a browser can show safely: https, IPFS/Arweave via gateways,
// or an inline image (many onchain NFTs are stored as data:image/svg). Anything else is dropped.
export function safeImage(url) {
  if (typeof url !== "string") return null;
  const u = url.trim();
  if (u.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${u.slice(7).replace(/^ipfs\//, "")}`;
  if (u.startsWith("ar://")) return `https://arweave.net/${u.slice(5)}`;
  if (/^https:\/\//i.test(u)) return u;
  if (/^data:image\/(png|jpeg|gif|webp|svg\+xml)[;,]/i.test(u) && u.length < 300000) return u;
  return null;
}

// NFTs the wallet holds right now, with their images (Blockscout, free).
export async function fetchNftGallery(chain, address) {
  const c = CHAINS[chain];
  if (c.source !== "blockscout") return [];
  const body = await getJson(bsRest(chain, `/addresses/${address}/nft?type=ERC-721,ERC-1155`), { timeoutMs: 12000 }).catch(() => null);
  const out = [];
  for (const it of body?.items ?? []) {
    const tok = it.token ?? {};
    const collection = tok.name || tok.symbol || "Unnamed collection";
    const name = it.metadata?.name || `${collection} #${String(it.id ?? "").slice(0, 10)}`;
    if (SPAM_WORDS.test(`${collection} ${name}`) || (tok.reputation && tok.reputation !== "ok")) continue;
    out.push({
      chain,
      contract: String(tok.address_hash ?? tok.address ?? "").toLowerCase(),
      tokenId: String(it.id ?? ""),
      name: String(name).slice(0, 80),
      collection: String(collection).slice(0, 60),
      image: safeImage(it.image_url) ?? safeImage(it.metadata?.image) ?? safeImage(it.metadata?.image_url),
    });
  }
  return out;
}

// ---------- Ownership check ----------
// The latest plain transactions a wallet sent, newest first: { hash, from, to, value (wei, BigInt), ts }.
export async function recentSent(chain, address, since = 0) {
  if (CHAINS[chain].svm) return recentSentSolana(address, since);
  const me = address.toLowerCase();
  if (sourceOf(CHAINS[chain]) === "ankr") {
    const r = await ankr("ankr_getTransactionsByAddress", { blockchain: CHAINS[chain].ankr, address: [me], pageSize: 25, descOrder: true });
    return (r?.transactions ?? []).map((t) => ({ hash: t.hash, from: String(t.from ?? "").toLowerCase(), to: String(t.to ?? "").toLowerCase(), value: big(t.value), ts: num(t.timestamp), ok: t.status == null || num(t.status) === 1 }));
  }
  const body = await getJson(`${accountUrl(chain, "txlist", me)}&sort=desc&page=1&offset=25`, { timeoutMs: 12000 });
  const rows = Array.isArray(body?.result) ? body.result : [];
  return rows.map((t) => ({ hash: t.hash, from: String(t.from ?? "").toLowerCase(), to: String(t.to ?? "").toLowerCase(), value: big(t.value), ts: Number(t.timeStamp), ok: t.isError !== "1" && t.txreceipt_status !== "0" }));
}

// ---------- Quick check before the full read (saves Blockscout credits) ----------
// One cheap call: has this wallet ever had a transaction or token transfer on this chain?
// If not, the 7 other calls for that chain are skipped. Unknown or busy: do the full read.
export async function quietOn(chain, address) {
  const c = CHAINS[chain];
  if (c.source !== "blockscout" || sourceOf(c) !== "blockscout" || isDry(chain) || !bsKey()) return false;
  try {
    const r = await getJson(bsRest(chain, `/addresses/${address.toLowerCase()}/counters`), { timeoutMs: 8000 });
    return Number(r?.transactions_count ?? 1) === 0 && Number(r?.token_transfers_count ?? 1) === 0;
  } catch (e) {
    if (OUT_OF_CREDITS.test(e.message) && backupsFor(chain).length) dryUntil.set(chain, Date.now() + 15 * 60 * 1000); // go straight to backups
    return e.status === 404 || /not found/i.test(e.message); // Blockscout has never seen this address
  }
}
export const emptyChain = (chain) => ({ chain, moves: [], gas: [], calls: [], nfts: [], sent: 0, since: null, partial: false });

