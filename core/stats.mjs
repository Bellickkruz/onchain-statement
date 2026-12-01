// Usage counts: totals only, never addresses or visitor details.
// Visitors are counted once per day by a salted hash (the same one used against referral farming).
import * as store from "./store.mjs";

const day = () => new Date().toISOString().slice(0, 10);

export async function countVisit(visitorId) {
  if (!visitorId) return;
  if (await store.setIfNew(`stat:v:${day()}:${visitorId}`, "1")) await store.zincr("stat:visitors", day(), 1);
}
export async function countStatement() {
  await store.zincr("stat:statements", day(), 1);
}

export async function stats() {
  const y = new Date().getUTCFullYear();
  const [wallets, statements, onBoard, profiles, refs, visitors, made] = await Promise.all([
    store.countKeys("rc:"), store.countKeys("sh:"), store.zcard(`lb:vol:${y}`), store.countKeys("pf:"),
    store.zall(`lb:ref:${y}`), store.zall("stat:visitors"), store.zall("stat:statements"),
  ]);
  const byDay = (rows) => Object.fromEntries(rows.sort((a, b) => a.member.localeCompare(b.member)).map((r) => [r.member, r.score]));
  return {
    walletsChecked: wallets,
    statementsMade: statements,
    onLeaderboard: onBoard,
    profiles,
    referrals: refs.reduce((t, r) => t + r.score, 0),
    visitorsByDay: byDay(visitors),
    statementsByDay: byDay(made),
    note: "Wallets and statements are counted since referral codes went live (1 Dec 2026, evening). Visitors and statements by day are counted from when stats went live.",
  };
}
