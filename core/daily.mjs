// Daily streak and question of the day.
//
// Who: a random visitor id made by the browser (v_ + 16 hex). Once that browser has a profile, the
// visitor's streak and XP move onto the profile, and from then on the visitor id points at it.
// The day: one day for everyone, midnight to midnight UTC.
//
// Streak XP: day 1 of a 7-day cycle = 1 XP, day 2 = 2 XP … day 7 = 7 XP plus a 5 XP bonus, then the
// cycle starts again at 1. The streak count itself keeps growing. Miss a day and it starts again at 1.
// Question: one a day, one try, timed on the server. Beginner 2 XP, intermediate 3, expert 4,
// questions about your own statement 2. The right answer never leaves the server before you answer.
//
// Keys:  dq:u:<uid> state JSON · dq:link:<vid> -> profile id · dq:c|s|a:<uid>:<day> claim / start / answer
import { createHmac } from "node:crypto";
import * as store from "./store.mjs";
import { BANK, LEVELS } from "./questions.mjs";
import { readShare } from "./share.mjs";
import { provesOwner } from "./verify.mjs";
import { isWalletAddress, normAddress } from "./chains.mjs";

export const DAY_MS = 86_400_000;
export const LAUNCH = Date.UTC(2026, 11, 2) / DAY_MS; // day 0 of the question schedule
export const WEEK_BONUS = 5;
export const GRACE_MS = 2500; // network delay allowance on top of the timer
const KEEP = 3 * 86400; // per-day keys live 3 days
const VID = /^v_[a-f0-9]{16}$/;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const secret = () => process.env.SHARE_SECRET || "local-dev-only-secret-change-me";

export const dayNum = (now = Date.now()) => Math.floor(now / DAY_MS);
export const cycleXp = (streak) => ((streak - 1) % 7) + 1;
const mod = (n, m) => ((n % m) + m) % m;

// ---------- schedule ----------
// 90 days: beginner, intermediate, expert in turn, 30 of each. Every 5th day is a question about your
// own statement (for people who have one; everyone else gets the day's regular question).
export function questionFor(day) {
  const d = mod(day - LAUNCH, 90);
  const level = ["beginner", "intermediate", "expert"][d % 3];
  return BANK[level][Math.floor(d / 3)];
}
export const isPersonalDay = (day) => mod(day - LAUNCH, 5) === 4;

const CHAINS = ["Ethereum", "Base", "Arbitrum", "Optimism", "Polygon", "BNB Chain", "Solana", "Hyperliquid", "Robinhood Chain"];
const BUCKETS = {
  volume: { cuts: [1e3, 1e4, 1e5, 1e6], labels: ["Under $1K", "$1K – $10K", "$10K – $100K", "$100K – $1M", "Over $1M"] },
  txns: { cuts: [50, 250, 1000, 5000], labels: ["Under 50", "50 – 250", "250 – 1,000", "1,000 – 5,000", "Over 5,000"] },
  gas: { cuts: [10, 100, 1000, 10000], labels: ["Under $10", "$10 – $100", "$100 – $1,000", "$1,000 – $10,000", "Over $10,000"] },
};
// Four neighbouring buckets that include the right one.
function bucketQ(kind, value) {
  const b = BUCKETS[kind];
  const at = b.cuts.filter((c) => value >= c).length;
  const start = Math.min(Math.max(0, at - 1), b.labels.length - 4);
  return { options: b.labels.slice(start, start + 4), a: at - start };
}
const fmt = (n) => Math.round(n).toLocaleString("en-US");

// A question about the wallet(s) in a signed statement card (it can't be faked).
export function personalQuestion(card, day) {
  if (!card || card.demo) return null;
  const period = card.p || "this period";
  const you = card.n > 1 ? "your wallets" : "your wallet";
  const kinds = ["chain", "volume", "txns", "gas"];
  let kind = kinds[mod(Math.floor((day - LAUNCH) / 5), kinds.length)];
  if (kind === "chain" && (!card.c || !CHAINS.includes(card.c))) kind = "volume";
  if (kind === "chain") {
    const others = CHAINS.filter((c) => c !== card.c);
    const pick = [0, 1, 2].map((i) => others[mod(day * 7 + i * 3, others.length)]);
    const uniq = [...new Set(pick)];
    while (uniq.length < 3) uniq.push(others.find((o) => !uniq.includes(o)));
    return { id: "p-chain", level: "personal", q: `Which chain did ${you} use most in ${period}?`, options: [card.c, ...uniq], a: 0, why: `Your statement says ${card.c} was your most-used chain in ${period}.` };
  }
  if (kind === "volume") {
    const { options, a } = bucketQ("volume", card.v ?? 0);
    return { id: "p-volume", level: "personal", q: `About how much volume did ${you} do in ${period}?`, options, a, why: `Your statement shows $${fmt(card.v ?? 0)} of volume in ${period}.` };
  }
  if (kind === "txns") {
    const { options, a } = bucketQ("txns", card.x ?? 0);
    return { id: "p-txns", level: "personal", q: `About how many transactions did ${you} make in ${period}?`, options, a, why: `Your statement counts ${fmt(card.x ?? 0)} transactions in ${period}.` };
  }
  const { options, a } = bucketQ("gas", card.g ?? 0);
  return { id: "p-gas", level: "personal", q: `About how much did ${you} spend on gas in ${period}?`, options, a, why: `Your statement shows $${fmt(card.g ?? 0)} spent on gas in ${period}.` };
}

// Same order every time for this person and day, different for everyone else.
function shuffle(q, uid, day) {
  const h = createHmac("sha256", secret()).update(`${uid}:${day}:${q.id}`).digest();
  const order = q.options.map((_, i) => i).sort((x, y) => h[x] - h[y] || x - y);
  return { options: order.map((i) => q.options[i]), correct: order.indexOf(q.a) };
}

// ---------- state ----------
const blank = () => ({ streak: 0, best: 0, last: null, xp: 0, correct: 0, answered: 0 });
async function load(uid) {
  try { return { ...blank(), ...JSON.parse((await store.get(`dq:u:${uid}`)) || "{}") }; } catch { return blank(); }
}
const save = (uid, s) => store.set(`dq:u:${uid}`, JSON.stringify(s));
const parse = (v) => { try { return v ? JSON.parse(v) : null; } catch { return null; } };

async function who(vid) {
  if (!VID.test(String(vid ?? ""))) throw fail("Missing visitor id.");
  return (await store.get(`dq:link:${vid}`)) || vid;
}

// What the page shows. A streak whose last claim is older than yesterday is broken (shows 0).
function view(s, day, now = Date.now()) {
  const alive = s.last === day || s.last === day - 1;
  const streak = alive ? s.streak : 0;
  const claimed = s.last === day;
  const next = claimed ? null : cycleXp(streak + 1);
  return {
    day, resetsInMs: (day + 1) * DAY_MS - now,
    streak, best: s.best, xp: s.xp, correct: s.correct, answered: s.answered,
    claimedToday: claimed,
    weekDone: !alive ? 0 : claimed ? cycleXp(streak) : streak % 7,
    nextXp: next, nextBonus: next === 7 ? WEEK_BONUS : 0,
  };
}

const publicQ = (rec, now = Date.now()) => ({
  id: rec.id, level: rec.level, label: LEVELS[rec.level].label, seconds: LEVELS[rec.level].seconds, xp: LEVELS[rec.level].xp,
  q: rec.q, options: rec.options, remainingMs: Math.max(0, rec.t0 + LEVELS[rec.level].seconds * 1000 - now),
});

export async function dailyState(vid, now = Date.now()) {
  const uid = await who(vid);
  const day = dayNum(now);
  const [s, started, answered, linked] = await Promise.all([load(uid), store.get(`dq:s:${uid}:${day}`), store.get(`dq:a:${uid}:${day}`), Promise.resolve(uid !== vid)]);
  const rec = parse(started);
  const res = parse(answered);
  const bank = questionFor(day);
  return {
    ...view(s, day, now), linked,
    quiz: {
      personalDay: isPersonalDay(day),
      level: rec?.level ?? bank.level, label: LEVELS[rec?.level ?? bank.level].label, seconds: LEVELS[rec?.level ?? bank.level].seconds, xp: LEVELS[rec?.level ?? bank.level].xp,
      started: !!rec, done: !!res,
      ...(rec && !res ? { live: publicQ(rec, now) } : {}),
      ...(res ? { result: { ...res, q: rec?.q, options: rec?.options } } : {}),
    },
  };
}

export async function claim(vid, now = Date.now()) {
  const uid = await who(vid);
  const day = dayNum(now);
  const s = await load(uid);
  if (s.last === day || !(await store.setIfNewEx(`dq:c:${uid}:${day}`, "1", KEEP))) return { ...view(s, day, now), gained: 0, already: true };
  s.streak = s.last === day - 1 ? s.streak + 1 : 1;
  const base = cycleXp(s.streak);
  const gained = base + (base === 7 ? WEEK_BONUS : 0);
  s.xp += gained;
  s.best = Math.max(s.best, s.streak);
  s.last = day;
  await save(uid, s);
  return { ...view(s, day, now), gained };
}

export async function startQuestion(vid, shareToken, now = Date.now()) {
  const uid = await who(vid);
  const day = dayNum(now);
  const key = `dq:s:${uid}:${day}`;
  let rec = parse(await store.get(key));
  if (!rec) {
    const q = (isPersonalDay(day) && personalQuestion(readShare(shareToken), day)) || questionFor(day);
    const { options, correct } = shuffle(q, uid, day);
    const fresh = { id: q.id, level: q.level, q: q.q, options, correct, why: q.why, t0: now };
    rec = (await store.setIfNewEx(key, JSON.stringify(fresh), KEEP)) ? fresh : parse(await store.get(key));
  }
  const done = parse(await store.get(`dq:a:${uid}:${day}`));
  return done ? { done: { ...done, q: rec.q, options: rec.options } } : { live: publicQ(rec, now) };
}

export async function answerQuestion(vid, choice, now = Date.now()) {
  const uid = await who(vid);
  const day = dayNum(now);
  const rec = parse(await store.get(`dq:s:${uid}:${day}`));
  if (!rec) throw fail("Start today's question first.");
  const lvl = LEVELS[rec.level];
  const late = now - rec.t0 > lvl.seconds * 1000 + GRACE_MS;
  const picked = Number.isInteger(choice) && choice >= 0 && choice < rec.options.length ? choice : -1;
  const correct = !late && picked === rec.correct;
  const result = { picked, correct, late, answer: rec.correct, why: rec.why, gained: correct ? lvl.xp : 0 };
  const key = `dq:a:${uid}:${day}`;
  if (!(await store.setIfNewEx(key, JSON.stringify(result), KEEP))) {
    const prev = parse(await store.get(key));
    return { ...prev, q: rec.q, options: rec.options, already: true, state: view(await load(uid), day, now) };
  }
  const s = await load(uid);
  s.answered += 1;
  if (correct) { s.correct += 1; s.xp += result.gained; }
  await save(uid, s);
  return { ...result, q: rec.q, options: rec.options, state: view(s, day, now) };
}

// Move this browser's streak and XP onto the profile that owns these (proven) wallets.
export async function linkProfile(vid, wallets, proofs, now = Date.now()) {
  if (!VID.test(String(vid ?? ""))) throw fail("Missing visitor id.");
  const list = [...new Set((Array.isArray(wallets) ? wallets : []).map(normAddress))].filter(isWalletAddress).slice(0, 10);
  const proven = list.filter((w) => provesOwner(proofs?.[w], w));
  if (!proven.length) throw fail("Prove you own a wallet first.", 403);
  let pid = null;
  for (const w of proven) if ((pid = await store.get(`pw:${w}`))) break;
  if (!pid) throw fail("No profile for these wallets yet.", 404);
  const was = await store.get(`dq:link:${vid}`);
  if (was !== pid) {
    if (!was) {
      // First link: add this browser's progress to the profile's.
      const day = dayNum(now);
      const [a, b] = await Promise.all([load(vid), load(pid)]);
      const newer = (a.last ?? -1) > (b.last ?? -1) ? a : (b.last ?? -1) > (a.last ?? -1) ? b : a.streak >= b.streak ? a : b;
      const merged = { streak: newer.streak, last: newer.last, best: Math.max(a.best, b.best), xp: a.xp + b.xp, correct: a.correct + b.correct, answered: a.answered + b.answered };
      for (const k of ["c", "s", "a"]) {
        const v = await store.get(`dq:${k}:${vid}:${day}`);
        if (v) await store.setIfNewEx(`dq:${k}:${pid}:${day}`, v, KEEP);
      }
      await save(pid, merged);
      await store.del(`dq:u:${vid}`);
    }
    await store.set(`dq:link:${vid}`, pid);
  }
  return dailyState(vid, now);
}

// For the public profile page.
export async function dailyOf(pid, now = Date.now()) {
  const s = await load(pid);
  const v = view(s, dayNum(now), now);
  return { streak: v.streak, best: v.best, xp: v.xp, correct: v.correct };
}
