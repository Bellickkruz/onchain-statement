// Share links carry the card's numbers, signed so nobody can edit the URL into a fake brag card.
import { createHmac, timingSafeEqual } from "node:crypto";

const secret = () => process.env.SHARE_SECRET || "local-dev-only-secret-change-me";
const b64 = (s) => Buffer.from(s).toString("base64url");
const sig = (data) => createHmac("sha256", secret()).update(data).digest("base64url").slice(0, 22);

export function signShare(card) {
  const data = b64(JSON.stringify(card));
  return `${data}.${sig(data)}`;
}

export function readShare(token) {
  const [data, s] = String(token ?? "").split(".");
  if (!data || !s) return null;
  const expected = Buffer.from(sig(data));
  const got = Buffer.from(s);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  try {
    return JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}
