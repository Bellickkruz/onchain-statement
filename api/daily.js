// GET  /api/daily?vid=v_…                   ->  streak, XP and today's question status
// POST /api/daily { action: "claim", vid }   ->  claim today's streak XP
//                 { action: "start", vid, share? }  ->  today's question (the timer starts now)
//                 { action: "answer", vid, choice } ->  result, right answer and explanation
//                 { action: "link", vid, wallets, proofs } -> move this browser's progress onto the profile
import { answerQuestion, claim, dailyState, linkProfile, startQuestion } from "../core/daily.mjs";
import { query, send } from "./_util.js";

const NO_STORE = { "cache-control": "no-store" };

export default async function handler(req, res) {
  try {
    if (req.method === "GET") return send(res, 200, await dailyState(query(req).get("vid")), undefined, NO_STORE);
    if (req.method !== "POST") return send(res, 405, { error: "GET or POST" });
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 8000) return send(res, 413, { error: "Too large" });
    }
    const q = JSON.parse(body || "{}");
    const out =
      q.action === "claim" ? await claim(q.vid)
      : q.action === "start" ? await startQuestion(q.vid, q.share)
      : q.action === "answer" ? await answerQuestion(q.vid, q.choice)
      : q.action === "link" ? await linkProfile(q.vid, q.wallets, q.proofs)
      : null;
    if (!out) return send(res, 400, { error: "Unknown action" });
    send(res, 200, out, undefined, NO_STORE);
  } catch (e) {
    send(res, e.status >= 400 && e.status < 500 ? e.status : 502, { error: e.message || "Something went wrong" }, undefined, NO_STORE);
  }
}
