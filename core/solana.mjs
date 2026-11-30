// Solana via Helius (free plan): parsed history, holdings and token names.
// Every amount is worked out from the wallet's own balance changes in each transaction, so wrapping SOL,
// rent and fees don't get double-counted. Wrapped SOL counts as SOL.
import { protocolForToken } from "./protocols.mjs";
import { getJson, rpc, UpstreamError } from "./http.mjs";
import { SPAM_WORDS } from "./chains.mjs";

const key = () => process.env.HELIUS_API_KEY;
const API = "https://api-mainnet.helius-rpc.com";
const RPC = () => `https://mainnet.helius-rpc.com/?api-key=${key()}`;
export const WSOL = "So11111111111111111111111111111111111111112";
const SOL = { id: "coingecko:solana", symbol: "SOL", name: "SOL", contract: null };
const PAGE = 100;
const MAX_PAGES = 20; // up to 2,000 transactions per wallet (100 Helius credits a page)
const RENT = 0.0025; // creating/closing a token account moves ~0.002 SOL; ignore that noise next to a token move

// Helius "source" → app name. Plain transfers have no app.
export const SOL_APPS = {
  JUPITER: "Jupiter", RAYDIUM: "Raydium", ORCA: "Orca", METEORA: "Meteora", PUMP_FUN: "Pump.fun", PUMP_AMM: "PumpSwap",
  MOONSHOT: "Moonshot", LIFINITY: "Lifinity", PHOENIX: "Phoenix", OPENBOOK: "OpenBook", OKX_DEX_ROUTER: "OKX DEX",
  MAGIC_EDEN: "Magic Eden", TENSOR: "Tensor", MARINADE: "Marinade", JITO: "Jito", KAMINO: "Kamino", DRIFT: "Drift",
  MARGINFI: "marginfi", SANCTUM: "Sanctum", SOLEND: "Solend", MANGO: "Mango", WORMHOLE: "Wormhole", DEBRIDGE: "deBridge",
  ALLBRIDGE: "Allbridge", MAYAN: "Mayan", PHANTOM: "Phantom", BONKSWAP: "BonkSwap", BOOP: "Boop", BELIEVE: "Believe",
  LETSBONK: "LetsBonk",
};
const PLAIN = new Set(["SYSTEM_PROGRAM", "SOLANA_PROGRAM_LIBRARY", "UNKNOWN", "", undefined, null]);
export const appKey = (source) => (PLAIN.has(source) ? null : `sol:${source}`);
export const appName = (k) => {
  const src = k.slice(4);
  return SOL_APPS[src] ?? src.toLowerCase().replace(/(^|_)(\w)/g, (_, s, c) => `${s ? " " : ""}${c.toUpperCase()}`);
};

async function page(address, before) {
  const url = `${API}/v0/addresses/${address}/transactions?api-key=${key()}&limit=${PAGE}${before ? `&before=${before}` : ""}`;
  const body = await getJson(url, { timeoutMs: 20000 });
  if (!Array.isArray(body)) throw new UpstreamError(body?.error || "Helius returned no history", 502);
  return body;
}

// Newest first, stopping once older than `from` (or out of time/pages).
async function history(address, from, deadline = Infinity) {
  const rows = [];
  let before = null;
  for (let p = 0; p < MAX_PAGES; p++) {
    const batch = await page(address, before);
    rows.push(...batch);
    if (batch.length < PAGE) return { rows, partial: false, complete: true };
    if (batch[batch.length - 1].timestamp < from) return { rows, partial: false, complete: false };
    before = batch[batch.length - 1].signature;
    if (Date.now() > deadline) break;
  }
  return { rows, partial: true, complete: false };
}

// Token names and symbols for mints (Helius DAS), in batches of 1,000.
async function tokenInfo(mints) {
  const out = {};
  for (let i = 0; i < mints.length; i += 1000) {
    const items = await rpc(RPC(), "getAssetBatch", { ids: mints.slice(i, i + 1000) }, { timeoutMs: 15000 }).catch(() => []);
    for (const a of items ?? []) {
      if (!a?.id) continue;
      out[a.id] = {
        symbol: a.token_info?.symbol || a.content?.metadata?.symbol || "?",
        name: a.content?.metadata?.name || a.token_info?.symbol || "Unknown token",
        nft: /NonFungible|NFT/i.test(a.interface ?? ""),
      };
    }
  }
  return out;
}

const NFT_STD = /NonFungible/i;

export async function fetchChainSolana(address, { from, to, deadline }) {
  const me = address;
  const { rows, partial, complete } = await history(me, from, deadline);
  const raw = [], gas = [], calls = [];
  let sent = 0;
  const mints = new Set();
  for (const t of rows) {
    const ts = t.timestamp;
    if (ts < from || ts > to) continue;
    const payer = t.feePayer === me;
    if (payer) {
      sent++;
      gas.push({ chain: "solana", hash: t.signature, ts, amount: (t.fee ?? 0) / 1e9, asset: SOL });
      const app = appKey(t.source);
      if (app) calls.push({ chain: "solana", to: app, ts, hash: t.signature });
    }
    if (t.transactionError) continue;
    const nftMints = new Set((t.tokenTransfers ?? []).filter((x) => NFT_STD.test(x.tokenStandard ?? "")).map((x) => x.mint));
    // Net change for this wallet, per asset.
    const acct = (t.accountData ?? []).find((a) => a.account === me);
    let sol = ((acct?.nativeBalanceChange ?? 0) + (payer ? t.fee ?? 0 : 0)) / 1e9;
    const net = new Map();
    for (const a of t.accountData ?? []) {
      const mine = (a.tokenBalanceChanges ?? []).filter((b) => b.userAccount === me);
      // Rent parked in (or returned from) the wallet's own token accounts is still the wallet's SOL.
      // Wrapped-SOL accounts are skipped here: their token change below already is the SOL that moved.
      if (a.account !== me && mine.length && !mine.some((b) => b.mint === WSOL)) sol += (a.nativeBalanceChange ?? 0) / 1e9;
    }
    for (const a of t.accountData ?? []) for (const b of a.tokenBalanceChanges ?? []) {
      if (b.userAccount !== me || nftMints.has(b.mint)) continue;
      const r = b.rawTokenAmount ?? {};
      const amt = Number(r.tokenAmount ?? 0) / 10 ** Number(r.decimals ?? 0);
      if (!amt) continue;
      if (b.mint === WSOL) sol += amt;
      else net.set(b.mint, (net.get(b.mint) ?? 0) + amt);
    }
    if (net.size && Math.abs(sol) <= RENT) sol = 0;
    const app = appKey(t.source);
    const swapLike = /SWAP|BUY|SELL/i.test(t.type ?? "") || (app && t.type !== "TRANSFER");
    // Who was on the other side: the app for swaps, otherwise the wallet that sent or received.
    const other = (mint, dir) => {
      if (swapLike && app) return app;
      const list = mint
        ? (t.tokenTransfers ?? []).filter((x) => x.mint === mint)
        : [...(t.nativeTransfers ?? []).map((x) => ({ fromUserAccount: x.fromUserAccount, toUserAccount: x.toUserAccount, n: x.amount })), ...(t.tokenTransfers ?? []).filter((x) => x.mint === WSOL)];
      const hit = list.filter((x) => (dir === "in" ? x.toUserAccount === me && x.fromUserAccount && x.fromUserAccount !== me : x.fromUserAccount === me && x.toUserAccount && x.toUserAccount !== me))
        .sort((a, b) => (b.n ?? b.tokenAmount ?? 0) - (a.n ?? a.tokenAmount ?? 0))[0];
      return (dir === "in" ? hit?.fromUserAccount : hit?.toUserAccount) ?? app ?? "sol:UNKNOWN";
    };
    const push = (asset, amt, kind, mint) => {
      if (Math.abs(amt) < 1e-12) return;
      const dir = amt > 0 ? "in" : "out";
      const cp = other(mint, dir);
      raw.push({ chain: "solana", hash: t.signature, ts, from: dir === "in" ? cp : me, to: dir === "in" ? me : cp, dir, amount: Math.abs(amt), asset, kind });
    };
    if (sol) push(SOL, sol, "native", null);
    for (const [mint, amt] of net) {
      mints.add(mint);
      push({ id: `solana:${mint}`, symbol: "?", name: "", contract: mint }, amt, "token", mint);
    }
  }
  const info = mints.size ? await tokenInfo([...mints]) : {};
  const moves = [];
  for (const m of raw) {
    if (m.kind !== "token") { moves.push(m); continue; }
    const i = info[m.asset.contract];
    if (i?.nft) continue;
    moves.push({ ...m, asset: { ...m.asset, symbol: i?.symbol ?? `${m.asset.contract.slice(0, 4)}…`, name: i?.name ?? "Unknown token" } });
  }
  const times = rows.map((t) => t.timestamp).filter(Boolean);
  return { chain: "solana", moves, gas, calls, nfts: [], sent, since: complete && times.length ? Math.min(...times) : null, partial };
}

// What the wallet holds now, priced by Helius (SOL and tokens with a price feed).
export async function fetchHoldingsSolana(address) {
  const r = await rpc(RPC(), "getAssetsByOwner", { ownerAddress: address, page: 1, limit: 1000, displayOptions: { showFungible: true, showNativeBalance: true } }, { timeoutMs: 15000 });
  const out = [];
  const nb = r?.nativeBalance;
  if (nb?.lamports > 0) out.push({ chain: "solana", symbol: "SOL", name: "SOL", amount: nb.lamports / 1e9, usd: nb.total_price ?? null, protocol: null });
  for (const a of r?.items ?? []) {
    if (!/Fungible/i.test(a.interface ?? "") || /NonFungible/i.test(a.interface ?? "")) continue;
    const ti = a.token_info ?? {};
    const symbol = ti.symbol || a.content?.metadata?.symbol || "?";
    const name = a.content?.metadata?.name || symbol;
    if (SPAM_WORDS.test(`${symbol} ${name}`)) continue;
    const usd = ti.price_info?.total_price;
    if (!(usd > 0.5)) continue; // unpriced dust and airdrop junk stay out
    out.push({ chain: "solana", symbol, name, amount: Number(ti.balance ?? 0) / 10 ** Number(ti.decimals ?? 0), usd, protocol: protocolForToken(symbol, name) });
  }
  return { holdings: out, ens: null };
}

// The wallet's recent plain SOL transfers (system program), for the ownership check.
// Reads the raw instructions, so a transfer to yourself shows up even though your balance barely moves.
export async function recentSentSolana(address, since = 0) {
  const sigs = await rpc(RPC(), "getSignaturesForAddress", [address, { limit: 15 }], { timeoutMs: 12000 });
  const fresh = (sigs ?? []).filter((x) => !x.err && (x.blockTime ?? 0) >= since).slice(0, 8);
  const out = [];
  for (const x of fresh) {
    const tx = await rpc(RPC(), "getTransaction", [x.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }], { timeoutMs: 12000 }).catch(() => null);
    const ins = [...(tx?.transaction?.message?.instructions ?? []), ...(tx?.meta?.innerInstructions ?? []).flatMap((i) => i.instructions ?? [])];
    for (const i of ins) {
      if (i.program !== "system" || i.parsed?.type !== "transfer") continue;
      const info = i.parsed.info ?? {};
      out.push({ hash: x.signature, from: info.source, to: info.destination, value: BigInt(info.lamports ?? 0), ts: x.blockTime ?? 0, ok: !tx?.meta?.err });
    }
  }
  return out;
}
