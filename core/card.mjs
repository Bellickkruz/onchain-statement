// The shareable statement card: 1200 x 630 (X's large image card), drawn as SVG, rendered to PNG.
import { CREATURES } from "./creatures.mjs";
import { tierByKey, BADGES, TIERS } from "./tiers.mjs";

// Water gets deeper (and darker) with every tier.
const DEPTH = {
  plankton: ["#1fd6c4", "#0a7f9a"],
  shrimp: ["#17b7d8", "#0a6396"],
  crab: ["#1597d6", "#0a4c8a"],
  octopus: ["#1a78cc", "#0b367a"],
  fish: ["#1c5ec0", "#0a2a68"],
  dolphin: ["#1f44a6", "#0a1d56"],
  shark: ["#1d2c7e", "#070e38"],
  whale: ["#181d5c", "#04071c"],
  humpback: ["#130f3a", "#000000"],
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

export function money(n) {
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${sign}$${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}K`;
  return `${sign}$${Math.round(a).toLocaleString("en-US")}`;
}

function rng(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

// card = { a: name, t: tier key, v: volume, x: tx count, c: top chain, g: gas, b: [badge keys], p: period }
export function cardSvg(card, { site = "" } = {}) {
  const tier = tierByKey(card.t);
  const level = TIERS.indexOf(tier) + 1;
  const [top, bottom] = DEPTH[tier.key];
  const gold = tier.key === "humpback";
  const accent = gold ? "#ffd84a" : "#d4ff3a";
  const r = rng(level * 977);

  let bubbles = "";
  for (let i = 0; i < 26; i++) {
    const x = r() * 1200, y = r() * 630, rad = 3 + r() * 12;
    bubbles += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${rad.toFixed(1)}" fill="none" stroke="#fff" stroke-opacity="${(0.12 + r() * 0.25).toFixed(2)}" stroke-width="2"/>`;
  }
  const rays = [140, 420, 760, 1020].map((x, i) => `<polygon points="${x},0 ${x + 90},0 ${x + 260 - i * 30},630 ${x + 120 - i * 20},630" fill="#fff" opacity="${level > 6 ? 0.025 : 0.06}"/>`).join("");

  const name = String(card.a ?? "").length > 26 ? `${String(card.a).slice(0, 25)}…` : card.a;
  const big = tier.name.toUpperCase();
  const bigSize = big.length > 7 ? 104 : 124;

  const stats = [
    ["VOLUME", money(card.v)],
    ["TRANSACTIONS", Number(card.x).toLocaleString("en-US")],
    ["TOP CHAIN", card.c],
    ["GAS BURNED", money(card.g)],
  ];
  const statW = 255, gap = 20, sx = 60, sy = 424;
  const statBoxes = stats.map(([k, v], i) => {
    const x = sx + i * (statW + gap);
    const len = String(v).length;
    const vs = len >= 13 ? 22 : len >= 11 ? 26 : len >= 9 ? 30 : len >= 8 ? 34 : len >= 7 ? 38 : 44;
    return `<rect x="${x}" y="${sy}" width="${statW}" height="112" rx="22" fill="#ffffff" fill-opacity="0.1" stroke="#ffffff" stroke-opacity="0.22" stroke-width="2"/>
      <text x="${x + 24}" y="${sy + 38}" font-family="Poppins" font-weight="500" font-size="17" letter-spacing="2.5" fill="#ffffff" fill-opacity="0.7">${k}</text>
      <text x="${x + 24}" y="${sy + 88}" font-family="Archivo Black" font-size="${vs}" fill="${i === 0 ? accent : "#ffffff"}">${esc(v)}</text>`;
  }).join("");

  let bx = 60;
  const badges = (card.b ?? []).filter((k) => BADGES[k]).slice(0, 3).map((k) => {
    const label = BADGES[k].name.toUpperCase();
    const w = 36 + label.length * 12.2;
    const out = `<rect x="${bx}" y="556" width="${w}" height="44" rx="22" fill="${accent}"/><text x="${bx + w / 2}" y="585" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="18" letter-spacing="1" fill="#0b1020">${esc(label)}</text>`;
    bx += w + 14;
    return out;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
    <radialGradient id="glow"><stop offset="0" stop-color="${accent}" stop-opacity="0.45"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#sea)"/>
  ${rays}${bubbles}
  <circle cx="930" cy="215" r="230" fill="url(#glow)"/>
  <g transform="translate(735 40) scale(1.0)">${CREATURES[tier.key]()}</g>

  <text x="60" y="78" font-family="Poppins" font-weight="700" font-size="22" letter-spacing="4" fill="${accent}">ONCHAIN WRAPPED ${esc(card.p)}</text>
  <text x="60" y="116" font-family="Poppins" font-weight="500" font-size="26" fill="#ffffff" fill-opacity="0.85">${esc(name)}</text>
  <text x="60" y="186" font-family="Poppins" font-weight="500" font-size="26" fill="#ffffff" fill-opacity="0.75">you're a</text>
  <text x="56" y="${186 + bigSize * 0.95}" font-family="Archivo Black" font-size="${bigSize}" fill="#ffffff">${big}</text>
  <text x="60" y="${226 + bigSize}" font-family="Poppins" font-weight="500" font-size="28" fill="#ffffff" fill-opacity="0.9">${esc(tier.line)}</text>
  <rect x="60" y="${244 + bigSize}" width="150" height="36" rx="18" fill="#000" fill-opacity="0.25"/>
  <text x="135" y="${268 + bigSize}" text-anchor="middle" font-family="Poppins" font-weight="700" font-size="16" letter-spacing="2" fill="#ffffff">LEVEL ${level} / ${TIERS.length}</text>

  ${statBoxes}
  ${badges}
  <text x="1140" y="586" text-anchor="end" font-family="Poppins" font-weight="700" font-size="20" fill="#ffffff" fill-opacity="0.85">${esc(site ? `check yours → ${site}` : "check yours")}</text>
</svg>`;
}

let fontsReady = false;
// Point fontconfig at the bundled fonts so the card renders the same on any server.
export async function cardPng(card, opts) {
  if (!fontsReady) {
    const { fileURLToPath } = await import("node:url");
    const { writeFileSync, mkdirSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const fontDir = fileURLToPath(new URL("../public/fonts/", import.meta.url));
    const confDir = join(tmpdir(), "os-fontconfig");
    mkdirSync(confDir, { recursive: true });
    writeFileSync(join(confDir, "fonts.conf"), `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${fontDir}</dir><cachedir>${join(confDir, "cache")}</cachedir></fontconfig>`);
    process.env.FONTCONFIG_PATH = confDir;
    fontsReady = true;
  }
  const sharp = (await import("sharp")).default;
  return sharp(Buffer.from(cardSvg(card, opts))).png({ compressionLevel: 8 }).toBuffer();
}
