// Soft profiles: no account, no password. Proving you own a wallet lets you pick a display name,
// which the leaderboard and your shared card show instead of your address.
//
// Stored as versioned JSON so we can add things later (X handle, avatar choice, hidden wallets,
// a public page…) without touching existing profiles: readers fill in defaults for missing fields.
//   pf:<id>       -> { v, id, name, wallets: [...], x, avatar, best, share, createdAt, updatedAt }
//                    v2 added: x (X handle, not verified), avatar (a creature you've reached),
//                    best (highest tier reached, from a signed statement), share (latest card id)
//   pw:<wallet>   -> profile id that wallet belongs to
//   pn:<name>     -> profile id that owns that name (lowercased)
import { randomBytes } from "node:crypto";
import * as store from "./store.mjs";
import { isWalletAddress, normAddress } from "./chains.mjs";
import { provesOwner } from "./verify.mjs";
import { readShare } from "./share.mjs";
import { saveShare } from "./links.mjs";
import { TIERS } from "./tiers.mjs";
import { dailyOf } from "./daily.mjs";

export const PROFILE_VERSION = 2;
const tierIndex = (k) => Math.max(0, TIERS.findIndex((t) => t.key === k));
const X_HANDLE = /^[A-Za-z0-9_]{1,15}$/;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// Names: 3–20 letters, numbers, dot, dash or underscore. No impersonating the site, big brands or staff.
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{1,18}[A-Za-z0-9]$/;
const RESERVED = /(onchain|statement|wrapped|admin|support|official|moderator|staff|team|helpdesk|binance|coinbase|kraken|okx|bybit|metamask|phantom|uniswap|opensea|hyperliquid|solana|ethereum|vitalik|satoshi|elon|anthropic|claude|vercel)/i;
const RUDE = /(fuck|shit|cunt|nigg|fag|rape|porn|nazi|hitler|kys)/i;

export function checkName(raw) {
  const name = String(raw ?? "").trim();
  if (!NAME.test(name)) return "Use 3–20 letters or numbers (dots, dashes and underscores are fine in the middle).";
  if (/^0x/i.test(name) || /\.(eth|sol)$/i.test(name)) return "Pick a name that isn't a wallet address or ENS name.";
  if (RESERVED.test(name)) return "That name is reserved. Try another.";
  if (RUDE.test(name)) return "Try a different name.";
  return null;
}

const parse = (v) => {
  if (!v) return null;
  try {
    const p = typeof v === "string" ? JSON.parse(v) : v;
    return { v: 1, wallets: [], x: null, avatar: null, best: "plankton", share: null, ...p }; // defaults for fields added later go here
  } catch {
    return null;
  }
};

export async function profileOfWallet(wallet) {
  const id = await store.get(`pw:${normAddress(wallet)}`);
  return id ? parse(await store.get(`pf:${id}`)) : null;
}

// Names to show for a list of wallets (null where there's no profile).
export async function namesFor(wallets) {
  const ids = await store.getMany(wallets.map((w) => `pw:${normAddress(w)}`));
  const uniq = [...new Set(ids.filter(Boolean))];
  const profs = await store.getMany(uniq.map((id) => `pf:${id}`));
  const byId = Object.fromEntries(uniq.map((id, i) => [id, parse(profs[i])]));
  return ids.map((id) => (id ? byId[id]?.name ?? null : null));
}

// Create or update the profile for these wallets. Every wallet needs an ownership proof.
// Proven wallets are added to the profile (a wallet moves here if it was in another profile:
// proving it shows you own it).
// What anyone may see about a profile (no wallet addresses). Referrals add up across its wallets.
export async function publicProfile(name) {
  const p = await profileByName(name);
  if (!p) return null;
  const y = new Date().getUTCFullYear();
  let referrals = 0;
  for (const w of p.wallets) referrals += (await store.zscore(`lb:ref:${y}`, w)) ?? 0;
  const d = await dailyOf(p.id).catch(() => null);
  return { name: p.name, x: p.x, avatar: p.avatar, best: p.best, share: p.share, referrals, wallets: p.wallets.length, streak: d?.streak ?? 0, bestStreak: d?.best ?? 0, xp: d?.xp ?? 0 };
}

export async function profileByName(name) {
  const id = await store.get(`pn:${String(name ?? "").trim().toLowerCase()}`);
  return id ? parse(await store.get(`pf:${id}`)) : null;
}

// After a statement: remember its card and the best tier reached, for the profile page.
export async function noteStatement(wallet, shareToken) {
  const p = await profileOfWallet(wallet);
  const card = readShare(shareToken);
  if (!p || !card) return null;
  const best = tierIndex(card.t) > tierIndex(p.best) ? card.t : p.best;
  const share = await saveShare(shareToken);
  await store.set(`pf:${p.id}`, JSON.stringify({ ...p, best, share, updatedAt: Date.now() }));
  return p;
}

// `share`: the signed statement token, to read the tier this person reached (it can't be faked).
export async function saveProfile({ wallets, proofs, name, x, avatar, share }) {
  const list = [...new Set((Array.isArray(wallets) ? wallets : []).map(normAddress))].filter(isWalletAddress).slice(0, 5);
  if (!list.length) throw fail("No wallet given.");
  const unproven = list.filter((a) => !provesOwner(proofs?.[a], a));
  if (unproven.length) throw Object.assign(fail("Prove you own your wallet first.", 403), { unproven });
  const bad = checkName(name);
  if (bad) throw fail(bad);
  const clean = String(name).trim();
  const handle = String(x ?? "").trim().replace(/^@/, "").replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "");
  if (handle && !X_HANDLE.test(handle)) throw fail("That X handle doesn't look right (letters, numbers and _ only, up to 15).");

  const owned = (await store.getMany(list.map((w) => `pw:${w}`))).filter(Boolean);
  const id = owned[0] ?? `p_${randomBytes(6).toString("hex")}`;
  const current = parse(await store.get(`pf:${id}`)) ?? { v: PROFILE_VERSION, id, name: null, wallets: [], createdAt: Date.now() };

  // Best tier: from the signed statement, if it's for these wallets.
  const card = readShare(share);
  let best = current.best ?? "plankton";
  if (card && list.includes(normAddress(card.w)) && tierIndex(card.t) > tierIndex(best)) best = card.t;
  // Avatar: any creature you've reached.
  let pick = current.avatar ?? null;
  if (avatar !== undefined) {
    if (avatar && (!TIERS.some((t) => t.key === avatar) || tierIndex(avatar) > tierIndex(best))) throw fail("Pick a creature you've reached.");
    pick = avatar || null;
  }
  // Claim the name (case-insensitive), unless someone else has it.
  const key = `pn:${clean.toLowerCase()}`;
  const holder = await store.get(key);
  if (holder && holder !== id) throw fail("That name is taken. Try another.", 409);
  if (!holder) {
    const won = await store.setIfNew(key, id);
    if (!won && (await store.get(key)) !== id) throw fail("That name is taken. Try another.", 409);
  }
  if (current.name && current.name.toLowerCase() !== clean.toLowerCase() && (await store.get(`pn:${current.name.toLowerCase()}`)) === id) await store.del(`pn:${current.name.toLowerCase()}`);

  // Pull these wallets out of any other profile they were in.
  for (const other of new Set(owned.filter((o) => o !== id))) {
    const op = parse(await store.get(`pf:${other}`));
    if (op) await store.set(`pf:${other}`, JSON.stringify({ ...op, wallets: op.wallets.filter((w) => !list.includes(w)), updatedAt: Date.now() }));
  }
  const shareId = card && list.includes(normAddress(card.w)) ? await saveShare(share) : current.share ?? null;
  const profile = { ...current, v: PROFILE_VERSION, id, name: clean, wallets: [...new Set([...current.wallets, ...list])].slice(0, 10), x: handle || null, avatar: pick, best, share: shareId, updatedAt: Date.now() };
  await store.set(`pf:${id}`, JSON.stringify(profile));
  for (const w of list) await store.set(`pw:${w}`, id);
  return { name: profile.name, wallets: profile.wallets.length, x: profile.x, avatar: profile.avatar, best: profile.best };
}
