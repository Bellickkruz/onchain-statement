// Tiny key-value store for the leaderboard and referrals.
// Online: Upstash Redis over its REST API (free tier; one click from Vercel's Marketplace).
// Locally: a JSON file in .data/, so it works with no setup.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const URL_ = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

export const storeKind = () => (URL_ && TOKEN ? "redis" : "file");

async function redis(cmd) {
  const res = await fetch(URL_, { method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(cmd), signal: AbortSignal.timeout(6000) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(body.error || `Store error ${res.status}`);
  return body.result;
}

// ---- local file fallback (single process, good enough for development) ----
const FILE = process.env.STORE_FILE || fileURLToPath(new URL("../.data/store.json", import.meta.url));
let mem;
const load = () => {
  if (mem) return mem;
  try {
    mem = JSON.parse(readFileSync(FILE, "utf8"));
  } catch {
    mem = { kv: {}, z: {} };
  }
  return mem;
};
const save = () => {
  if (process.env.STORE_FILE === ":memory:") return;
  try {
    mkdirSync(new URL("../.data/", import.meta.url), { recursive: true });
    writeFileSync(FILE, JSON.stringify(mem));
  } catch {
    /* read-only disk: keep it in memory */
  }
};

export async function setIfNew(key, value) {
  if (storeKind() === "redis") return (await redis(["SET", key, value, "NX"])) === "OK";
  const m = load();
  if (key in m.kv) return false;
  m.kv[key] = value;
  save();
  return true;
}
// Like setIfNew, with an expiry (seconds). The file store ignores expiry.
export async function setIfNewEx(key, value, seconds) {
  if (storeKind() === "redis") return (await redis(["SET", key, value, "NX", "EX", seconds])) === "OK";
  return setIfNew(key, value);
}
export async function get(key) {
  if (storeKind() === "redis") return redis(["GET", key]);
  return load().kv[key] ?? null;
}
export async function set(key, value) {
  if (storeKind() === "redis") return redis(["SET", key, value]);
  load().kv[key] = value;
  save();
}
// Set with an expiry (seconds). The file store ignores expiry.
export async function setEx(key, value, seconds) {
  if (storeKind() === "redis") return redis(["SET", key, value, "EX", seconds]);
  load().kv[key] = value;
  save();
}
export async function del(key) {
  if (storeKind() === "redis") return redis(["DEL", key]);
  delete load().kv[key];
  save();
}
// How many keys start with `prefix` (e.g. "rc:"). Fine for thousands of keys.
export async function countKeys(prefix) {
  if (storeKind() !== "redis") return Object.keys(load().kv).filter((k) => k.startsWith(prefix)).length;
  let cursor = "0", n = 0;
  do {
    const [next, keys] = await redis(["SCAN", cursor, "MATCH", `${prefix}*`, "COUNT", 1000]);
    cursor = String(next);
    n += keys.length;
  } while (cursor !== "0");
  return n;
}
export async function zcard(key) {
  if (storeKind() === "redis") return Number(await redis(["ZCARD", key]));
  return Object.keys(load().z[key] ?? {}).length;
}
export async function zall(key) {
  if (storeKind() === "redis") {
    const flat = await redis(["ZRANGE", key, 0, -1, "WITHSCORES"]);
    const out = [];
    for (let i = 0; i < flat.length; i += 2) out.push({ member: flat[i], score: Number(flat[i + 1]) });
    return out;
  }
  return Object.entries(load().z[key] ?? {}).map(([member, score]) => ({ member, score }));
}
export async function zset(key, member, score) {
  if (storeKind() === "redis") return redis(["ZADD", key, score, member]);
  (load().z[key] ??= {})[member] = score;
  save();
}
export async function zrem(key, member) {
  if (storeKind() === "redis") return redis(["ZREM", key, member]);
  delete load().z[key]?.[member];
  save();
}
export async function zincr(key, member, by = 1) {
  if (storeKind() === "redis") return Number(await redis(["ZINCRBY", key, by, member]));
  const z = (load().z[key] ??= {});
  z[member] = (z[member] ?? 0) + by;
  save();
  return z[member];
}
export async function zscore(key, member) {
  if (storeKind() === "redis") {
    const v = await redis(["ZSCORE", key, member]);
    return v == null ? null : Number(v);
  }
  return load().z[key]?.[member] ?? null;
}
export async function ztop(key, n) {
  if (storeKind() === "redis") {
    const flat = await redis(["ZRANGE", key, 0, n - 1, "REV", "WITHSCORES"]);
    const out = [];
    for (let i = 0; i < flat.length; i += 2) out.push({ member: flat[i], score: Number(flat[i + 1]) });
    return out;
  }
  return Object.entries(load().z[key] ?? {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([member, score]) => ({ member, score }));
}
export async function getMany(keys) {
  if (!keys.length) return [];
  if (storeKind() === "redis") return redis(["MGET", ...keys]);
  const kv = load().kv;
  return keys.map((k) => kv[k] ?? null);
}
