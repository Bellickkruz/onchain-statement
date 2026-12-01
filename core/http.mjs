export class UpstreamError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Blockscout's free plan allows 5 requests a second. Space our calls out so we stay under it.
const gates = new Map();
// Helius's free plan allows 2 requests a second on its data APIs.
const gapFor = (host) => (/helius-rpc\.com$/.test(host) ? 550 : host === "api.etherscan.io" ? 360 : host === "api.routescan.io" ? 500 : /(^|\.)blockscout\.com$/.test(host) && !host.startsWith("bens.") ? 250 : 0);
async function pace(host) {
  const gap = gapFor(host);
  if (!gap) return;
  const now = Date.now();
  const slot = Math.max(now, gates.get(host) ?? 0);
  gates.set(host, slot + gap);
  if (slot > now) await sleep(slot - now);
}
// Slow down and retry on rate limits, but not when the daily allowance is simply used up.
const tooMany = (res, body) => {
  const msg = String(body?.message ?? body?.result ?? "");
  if (/out of credits/i.test(msg)) return false;
  return res.status === 429 || /too many requests|max calls per sec/i.test(msg);
};

export async function getJson(url, { timeoutMs = 8000, headers = {} } = {}, tries = 0) {
  const host = new URL(url).host;
  await pace(host);
  let res;
  try {
    res = await fetch(url, { headers: { accept: "application/json", ...headers }, signal: AbortSignal.timeout(timeoutMs), redirect: "error" });
  } catch {
    throw new UpstreamError(`${host} did not answer in time`, 0);
  }
  const body = await res.json().catch(() => null);
  // Told to slow down: back off (1s, 2s, 4s, with jitter) and try again, up to 3 times.
  if (tooMany(res, body) && tries < 3) {
    await sleep(1000 * 2 ** tries + Math.random() * 400);
    return getJson(url, { timeoutMs, headers }, tries + 1);
  }
  if (!res.ok) throw new UpstreamError(body?.message || body?.error || `${host} returned HTTP ${res.status}`, res.status);
  return body;
}

export async function rpc(url, method, params, { timeoutMs = 8000 } = {}) {
  await pace(new URL(url).host);
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    });
  } catch {
    throw new UpstreamError(`${new URL(url).host} did not answer in time`, 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) throw new UpstreamError(body?.error?.message || `${new URL(url).host} RPC error`, res.status);
  return body.result;
}

// Run async jobs with a small concurrency cap so public APIs don't rate-limit us.
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
