// Referrals and the leaderboard, on top of the store.
import { isWalletAddress, normAddress } from "./chains.mjs";
import { readShare } from "./share.mjs";
import { provesOwner } from "./verify.mjs";
import { namesFor } from "./profiles.mjs";
import { refCodeFor } from "./links.mjs";
import * as store from "./store.mjs";

const year = () => new Date().getUTCFullYear();
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
// A referral only counts for a real wallet: some volume and a few transactions.
export const REFERRAL_MIN = { volumeUsd: 100, txCount: 3 };

// Called after a statement is built. Open to everyone, with guards against farming:
//  - the referred wallet must be real (some volume, a few transactions) and counts once, ever;
//  - one referral per visitor (browser + network) per referrer;
//  - at most 15 referrals a day from one network.
export async function recordReferral(statement, ref, visitor) {
  const referrer = normAddress(ref);
  const wallet = statement.address;
  if (statement.source !== "live" || !isWalletAddress(referrer) || referrer === wallet) return false;
  if (statement.tierVolumeUsd < REFERRAL_MIN.volumeUsd || statement.txCount < REFERRAL_MIN.txCount) return false;
  if (visitor?.id && !(await store.setIfNew(`refv:${referrer}:${visitor.id}`, "1"))) return false;
  if (visitor?.net) {
    const day = new Date().toISOString().slice(0, 10);
    const n = await store.zincr(`refnet:${day}`, visitor.net, 1);
    if (n > 15) return false;
  }
  const fresh = await store.setIfNew(`refd:${wallet}`, referrer);
  if (fresh) await store.zincr(`lb:ref:${year()}`, referrer, 1);
  return fresh;
}

export async function referralCount(address) {
  return (await store.zscore(`lb:ref:${year()}`, address)) ?? 0;
}

// Joining uses the signed share token, so nobody can post a fake volume.
// `proofs`: { [address]: ownership proof }, one for every wallet in the statement.
export async function joinBoard(token, proofs = {}) {
  const card = readShare(token);
  if (!card || !isWalletAddress(card.w)) throw Object.assign(new Error("That statement link is invalid."), { status: 400 });
  // An incomplete statement (some chains busy) may join, but never lowers an existing entry.
  if (card.e) {
    const cur = await store.zscore(`lb:vol:${year()}`, normAddress(card.w));
    if (cur != null && cur >= card.v) return { ok: true, rank: await rankOf(normAddress(card.w)), kept: true };
  }
  if (card.p !== String(year())) throw Object.assign(new Error(`Only full-year ${year()} statements can join the leaderboard. Reset the dates to this year and try again.`), { status: 400 });
  if (card.demo) throw Object.assign(new Error("The demo wallet can't join the leaderboard."), { status: 400 });
  // One person, one entry. Each wallet can sit in only one entry on the board:
  //  - adding wallets later (A, then A+B or B+A) replaces the older entry instead of adding a second one;
  //  - checking a single wallet that's already inside a bigger combined entry doesn't shrink that entry.
  const y = year(), board = `lb:vol:${y}`;
  const me = normAddress(card.w);
  const ws = [...new Set([me, ...(Array.isArray(card.ws) ? card.ws : [])].map(normAddress))].filter(isWalletAddress).slice(0, 5);
  const unproven = ws.filter((a) => !provesOwner(proofs?.[a], a));
  if (unproven.length) throw Object.assign(new Error("Prove you own your wallet to join the leaderboard."), { status: 403, unproven });
  const owners = await store.getMany(ws.map((a) => `own:${y}:${a}`));
  const entries = [];
  for (const k of new Set([me, ...owners.filter(Boolean)])) if ((await store.zscore(board, k)) != null) entries.push(k);
  const profs = await store.getMany(entries.map((k) => `prof:${k}`));
  const walletsOf = (i) => {
    try {
      const p = typeof profs[i] === "string" ? JSON.parse(profs[i]) : profs[i];
      return Array.isArray(p?.ws) ? p.ws : [entries[i]];
    } catch {
      return [entries[i]];
    }
  };
  for (let i = 0; i < entries.length; i++) {
    const old = walletsOf(i);
    if (old.length > ws.length && ws.every((a) => old.includes(a))) return { ok: true, rank: await rankOf(entries[i]), combined: true };
  }
  for (const k of entries) if (k !== me) await store.zrem(board, k);
  await store.zset(board, me, card.v);
  await store.set(`prof:${me}`, JSON.stringify({ name: card.a, tier: card.t, v: card.v, x: card.x, c: card.c, ws, at: Date.now() }));
  for (const a of ws) await store.set(`own:${y}:${a}`, me);
  return { ok: true, rank: await rankOf(me) };
}

export async function rankOf(address) {
  const top = await store.ztop(`lb:vol:${year()}`, 1000);
  const i = top.findIndex((t) => t.member === address);
  return i < 0 ? null : i + 1;
}

export async function leaderboard(n = 50) {
  const y = year();
  const [vol, refs] = await Promise.all([store.ztop(`lb:vol:${y}`, n), store.ztop(`lb:ref:${y}`, n)]);
  const profiles = await store.getMany([...new Set([...vol, ...refs].map((x) => `prof:${x.member}`))]);
  const byKey = {};
  [...new Set([...vol, ...refs].map((x) => x.member))].forEach((m, i) => {
    try {
      byKey[m] = profiles[i] ? (typeof profiles[i] === "string" ? JSON.parse(profiles[i]) : profiles[i]) : null;
    } catch {
      byKey[m] = null;
    }
  });
  // Profile names win; otherwise the name from the statement (ENS or a shortened address).
  // Rows carry a referral-style id, not the wallet address.
  const members = [...new Set([...vol, ...refs].map((x) => x.member))];
  const pnames = await namesFor(members).catch(() => members.map(() => null));
  const pname = Object.fromEntries(members.map((m, i) => [m, pnames[i]]));
  const nameOf = (m) => pname[m] ?? byKey[m]?.name ?? short(m);
  return {
    year: y,
    store: store.storeKind(),
    volume: vol.map((x, i) => ({ rank: i + 1, id: refCodeFor(x.member), name: nameOf(x.member), profile: !!pname[x.member], tier: byKey[x.member]?.tier ?? null, volumeUsd: x.score, txCount: byKey[x.member]?.x ?? null, topChain: byKey[x.member]?.c ?? null })),
    referrers: refs.map((x, i) => ({ rank: i + 1, id: refCodeFor(x.member), name: nameOf(x.member), profile: !!pname[x.member], tier: byKey[x.member]?.tier ?? null, referrals: x.score })),
  };
}
