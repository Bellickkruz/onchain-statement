// Soft profiles: no account, no password. Proving you own a wallet lets you pick a display name,
// which the leaderboard and your shared card show instead of your address.
//
// Stored as versioned JSON so we can add things later (X handle, avatar choice, hidden wallets,
// a public page…) without touching existing profiles: readers fill in defaults for missing fields.
//   pf:<id>       -> { v, id, name, wallets: [...], createdAt, updatedAt }
//   pw:<wallet>   -> profile id that wallet belongs to
//   pn:<name>     -> profile id that owns that name (lowercased)
import { randomBytes } from "node:crypto";
import * as store from "./store.mjs";
import { isWalletAddress, normAddress } from "./chains.mjs";
import { provesOwner } from "./verify.mjs";

export const PROFILE_VERSION = 1;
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
    return { v: 1, wallets: [], ...p }; // defaults for fields added in later versions go here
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
export async function saveProfile({ wallets, proofs, name }) {
  const list = [...new Set((Array.isArray(wallets) ? wallets : []).map(normAddress))].filter(isWalletAddress).slice(0, 5);
  if (!list.length) throw fail("No wallet given.");
  const unproven = list.filter((a) => !provesOwner(proofs?.[a], a));
  if (unproven.length) throw Object.assign(fail("Prove you own your wallet first.", 403), { unproven });
  const bad = checkName(name);
  if (bad) throw fail(bad);
  const clean = String(name).trim();

  const owned = (await store.getMany(list.map((w) => `pw:${w}`))).filter(Boolean);
  const id = owned[0] ?? `p_${randomBytes(6).toString("hex")}`;
  const current = parse(await store.get(`pf:${id}`)) ?? { v: PROFILE_VERSION, id, name: null, wallets: [], createdAt: Date.now() };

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
  const profile = { ...current, v: PROFILE_VERSION, id, name: clean, wallets: [...new Set([...current.wallets, ...list])].slice(0, 10), updatedAt: Date.now() };
  await store.set(`pf:${id}`, JSON.stringify(profile));
  for (const w of list) await store.set(`pw:${w}`, id);
  return { name: profile.name, wallets: profile.wallets.length };
}
