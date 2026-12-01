// Public links never carry wallet addresses:
//  - referral links use a short code (/?r=k3x9q2mf) that only the server can map back to the wallet;
//  - share links use a short id (/s/7hd2kq9x1c) that points at the signed card stored on the server.
// Codes are derived from the secret, so the same wallet always gets the same code.
import { createHmac } from "node:crypto";
import * as store from "./store.mjs";
import { isWalletAddress, normAddress } from "./chains.mjs";
import { readShare } from "./share.mjs";

const secret = () => process.env.SHARE_SECRET || "local-dev-only-secret-change-me";
const code = (kind, value, len) => BigInt(`0x${createHmac("sha256", secret()).update(`${kind}:${value}`).digest("hex").slice(0, 20)}`).toString(36).padStart(len, "0").slice(0, len);
const CODE = /^[0-9a-z]{6,14}$/;

export const refCodeFor = (address) => code("ref", normAddress(address), 8);

export async function saveRefCode(address) {
  const c = refCodeFor(address);
  await store.setIfNew(`rc:${c}`, normAddress(address));
  return c;
}

// A referral code (or, for old links, a plain address) → the referrer's wallet.
export async function refOwner(ref) {
  const r = String(ref ?? "").trim();
  if (!r) return null;
  if (isWalletAddress(r)) return normAddress(r);
  if (!CODE.test(r)) return null;
  return (await store.get(`rc:${r}`)) ?? null;
}

export async function saveShare(token) {
  const id = code("share", token, 10);
  await store.setIfNew(`sh:${id}`, token);
  return id;
}

// A share id (or, for old links, the signed token itself) → the signed token.
export async function shareToken(idOrToken) {
  const v = decodeURIComponent(String(idOrToken ?? ""));
  if (readShare(v)) return v;
  if (!CODE.test(v)) return null;
  const t = await store.get(`sh:${v}`);
  return t && readShare(t) ? t : null;
}
export const isCode = (s) => CODE.test(String(s ?? ""));
