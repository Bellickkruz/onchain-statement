// Proving you own a wallet without connecting it: send a tiny, exact amount from the wallet to itself.
// Only the owner can send from a wallet, so a matching self-send made after the challenge proves control.
// Challenges and proofs are signed tokens, so nothing needs storing.
import { randomInt } from "node:crypto";
import { CHAINS, enabledChains, isSolAddress, isWalletAddress, normAddress } from "./chains.mjs";
import { recentSent } from "./fetch.mjs";
import { readShare, signShare } from "./share.mjs";

// Chains people can prove on: cheap ones first. Ethereum works too but costs more gas.
export const PROOF_CHAINS = ["base", "arbitrum", "optimism", "polygon", "bnb", "robinhood", "ethereum", "solana"];
const CHALLENGE_TTL = 60 * 60; // an hour to send it
const PROOF_TTL = 400 * 24 * 60 * 60; // a proof lasts beyond the leaderboard year
const now = () => Math.floor(Date.now() / 1000);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// 0.00001000 to 0.00009999 of the gas coin: a few cents at most, and unique enough per wallet and hour.
// `wei` is the smallest unit: wei on EVM chains (18 decimals), lamports on Solana (9 decimals).
function amountFor(decimals = 18) {
  const n = randomInt(1000, 10000); // 4 significant digits
  return { wei: (BigInt(n) * 10n ** BigInt(decimals - 8)).toString(), text: `0.0000${n}` };
}

export function startChallenge(address, chain) {
  const a = normAddress(address);
  if (!isWalletAddress(a)) throw fail("That's not a wallet address.");
  if (!PROOF_CHAINS.includes(chain) || !enabledChains().includes(chain)) throw fail("Pick one of the listed chains.");
  const c = CHAINS[chain];
  if (!!c.svm !== isSolAddress(a)) throw fail(isSolAddress(a) ? "Solana wallets prove on Solana." : "Pick an EVM chain for a 0x… wallet.");
  const amt = amountFor(c.svm ? 9 : 18);
  const at = now();
  const token = signShare({ k: "challenge", a, ch: chain, wei: amt.wei, at });
  const base = { token, address: a, chain, chainId: c.chainId ?? null, chainName: c.name, symbol: c.native.symbol, amount: amt.text, wei: amt.wei, expiresAt: at + CHALLENGE_TTL };
  // Solana Pay link: Phantom, Solflare and others open a send to yourself with the amount filled in.
  if (c.svm) return { ...base, link: `solana:${a}?amount=${amt.text}&label=Onchain%20Statement&message=Ownership%20check`, metamask: null };
  // EIP-681 payment link: opens a wallet's Send screen pre-filled (to yourself, this amount, this chain).
  const link = `ethereum:${a}@${c.chainId}?value=${amt.wei}`;
  return { ...base, link, metamask: `https://metamask.app.link/send/${a}@${c.chainId}?value=${amt.wei}` };
}

export async function checkChallenge(token) {
  const c = readShare(token);
  if (!c || c.k !== "challenge" || !isWalletAddress(c.a)) throw fail("That check has expired. Start again.");
  if (now() - c.at > CHALLENGE_TTL) throw fail("That check has expired. Start again to get a new amount.");
  const want = BigInt(c.wei);
  const txs = await recentSent(c.ch, c.a, c.at - 120);
  const hit = txs.find((t) => t.ok && t.from === c.a && t.to === c.a && t.value === want && t.ts >= c.at - 120);
  if (!hit) return { ok: false };
  return { ok: true, address: c.a, hash: hit.hash, chain: c.ch, proof: signShare({ k: "owner", a: c.a, at: now() }) };
}

// Is `proof` a valid ownership proof for `address`?
export function provesOwner(proof, address) {
  const p = readShare(proof);
  return !!p && p.k === "owner" && p.a === normAddress(address) && now() - p.at < PROOF_TTL;
}
