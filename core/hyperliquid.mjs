// Hyperliquid's order book (HyperCore): trading volume, fees, PnL, deposits/withdrawals and balances.
// Public info API, no key: https://api.hyperliquid.xyz/info
import { UpstreamError } from "./http.mjs";

const API = "https://api.hyperliquid.xyz/info";
const BRIDGE = "hyperliquid:bridge";
const STABLE = /^(USDC|USDH|USDT0|USDE|USD1)$/i;

async function info(body) {
  let res;
  try {
    res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  } catch {
    throw new UpstreamError("Hyperliquid did not answer in time", 0);
  }
  if (!res.ok) throw new UpstreamError(`Hyperliquid returned HTTP ${res.status}`, res.status);
  return res.json();
}

const coinName = (c) => (/^@\d+$/.test(c) ? "Spot pair" : String(c).replace(/^[a-z]+:/, ""));

export async function fetchHyperliquid(address, { from, to }) {
  const me = address.toLowerCase();
  const startTime = from * 1000, endTime = to * 1000;

  // Fills come 2,000 at a time, oldest first.
  const fills = [];
  let partial = false;
  let cursor = startTime;
  for (let i = 0; i < 5; i++) {
    const batch = await info({ type: "userFillsByTime", user: me, startTime: cursor, endTime, aggregateByTime: true });
    if (!Array.isArray(batch) || !batch.length) break;
    fills.push(...batch);
    if (batch.length < 2000) break;
    cursor = Math.max(...batch.map((f) => f.time)) + 1;
    if (i === 4) partial = true;
  }

  const [ledger, perp, spot, mids] = await Promise.all([
    info({ type: "userNonFundingLedgerUpdates", user: me, startTime, endTime }).catch(() => []),
    info({ type: "clearinghouseState", user: me }).catch(() => null),
    info({ type: "spotClearinghouseState", user: me }).catch(() => null),
    info({ type: "allMids" }).catch(() => ({})),
  ]);

  // Trading summary.
  let volumeUsd = 0, fees = 0, pnl = 0, wins = 0, losses = 0, biggest = null;
  const coins = new Map();
  for (const f of fills) {
    const notional = Number(f.px) * Number(f.sz);
    if (!Number.isFinite(notional)) continue;
    volumeUsd += notional;
    fees += Number(f.fee ?? 0);
    const cp = Number(f.closedPnl ?? 0);
    pnl += cp;
    if (cp > 0) wins++;
    else if (cp < 0) losses++;
    const name = coinName(f.coin);
    coins.set(name, (coins.get(name) ?? 0) + notional);
    if (!biggest || notional > biggest.usd) biggest = { usd: notional, coin: name, side: f.side === "B" ? "Buy" : "Sell", ts: Math.floor(f.time / 1000) };
  }
  const tradeDays = new Set(fills.map((f) => new Date(f.time).toISOString().slice(0, 10)));

  // Deposits, withdrawals and transfers as statement moves (already in USD).
  const moves = [];
  const add = (ts, hash, dir, counterparty, usd, symbol, amount) => {
    if (!(usd > 0)) return;
    moves.push({ chain: "hypercore", hash, ts: Math.floor(ts / 1000), from: dir === "in" ? counterparty : me, to: dir === "in" ? me : counterparty, dir, amount: amount ?? usd, usd, asset: { id: `hl:${symbol}`, symbol, name: symbol }, kind: "hypercore" });
  };
  for (const u of Array.isArray(ledger) ? ledger : []) {
    const d = u.delta ?? {};
    const usdc = Number(d.usdc ?? 0);
    switch (d.type) {
      case "deposit": add(u.time, u.hash, "in", BRIDGE, usdc, "USDC"); break;
      case "withdraw": add(u.time, u.hash, "out", BRIDGE, usdc, "USDC"); break;
      case "internalTransfer": {
        const incoming = String(d.destination ?? "").toLowerCase() === me;
        add(u.time, u.hash, incoming ? "in" : "out", String(incoming ? d.user : d.destination).toLowerCase(), usdc, "USDC");
        break;
      }
      case "spotTransfer":
      case "send": {
        const incoming = String(d.destination ?? "").toLowerCase() === me;
        const other = String(incoming ? d.user : d.destination).toLowerCase();
        if (other === me) break;
        add(u.time, u.hash, incoming ? "in" : "out", other, Number(d.usdcValue ?? 0), d.token ?? "USDC", Number(d.amount ?? 0));
        break;
      }
      case "vaultDeposit": add(u.time, u.hash, "out", String(d.vault ?? "vault").toLowerCase(), usdc, "USDC"); break;
      case "vaultWithdraw": add(u.time, u.hash, "in", String(d.vault ?? "vault").toLowerCase(), Number(d.netWithdrawnUsd ?? d.requestedUsd ?? usdc), "USDC"); break;
      default: break; // moves between your own perp/spot/sub-accounts aren't money in or out
    }
  }

  // Balances right now.
  const holdings = [];
  const acct = Number(perp?.marginSummary?.accountValue ?? 0);
  if (acct >= 0.01) holdings.push({ chain: "hypercore", symbol: "USDC", name: "Perps account", amount: acct, usd: acct, protocol: "Hyperliquid" });
  for (const b of spot?.balances ?? []) {
    const amount = Number(b.total ?? 0);
    if (!(amount > 0)) continue;
    const price = STABLE.test(b.coin) ? 1 : Number(mids?.[b.coin] ?? mids?.[String(b.coin).replace(/^U(?=[A-Z]{3,})/, "")] ?? NaN);
    if (!Number.isFinite(price)) continue;
    const usd = amount * price;
    if (usd >= 0.01) holdings.push({ chain: "hypercore", symbol: b.coin, name: b.coin, amount, usd, protocol: "Hyperliquid" });
  }

  const active = fills.length > 0 || moves.length > 0 || holdings.length > 0;
  return {
    chain: "hypercore",
    active,
    moves,
    gas: [],
    calls: [],
    sent: 0,
    since: null,
    partial,
    holdings,
    trading: {
      trades: fills.length,
      volumeUsd,
      feesUsd: fees,
      realizedPnlUsd: pnl,
      winRate: wins + losses ? wins / (wins + losses) : null,
      wins,
      losses,
      tradeDays: tradeDays.size,
      days: [...tradeDays],
      topCoins: [...coins.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([coin, usd]) => ({ coin, usd })),
      biggestTrade: biggest,
      partial,
    },
  };
}

export const HL_BRIDGE = BRIDGE;
