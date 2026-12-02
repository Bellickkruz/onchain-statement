import { qrSvg } from "./qr.js";
import { burst, burstAt, countUp, isCalm, pixelAvatar, reveal, setCalm, setReading, startScene, tilt } from "./fx.js";

// Onchain Statement page. Every name, symbol and label from the chain goes in with textContent: token names are attacker-controlled.
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const EMOJI = { plankton: "🦠", shrimp: "🦐", crab: "🦀", octopus: "🐙", fish: "🐠", dolphin: "🐬", shark: "🦈", whale: "🐳", humpback: "🐋👑" };
const usd = (n, compact = false) => {
  if (n == null) return "—";
  if (compact && Math.abs(n) >= 10000) return `${n < 0 ? "-" : ""}$${Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(Math.abs(n))}`;
  return `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
// Whole dollars, compact above $10K: for narrow tables with several money columns.
const usd0 = (n) => (Math.abs(n) >= 10000 ? usd(n, true) : `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`);
const signed0 = (n) => `${n >= 0 ? "+" : ""}${usd0(n)}`;
const amt = (n) => Number(n).toLocaleString("en-US", { maximumSignificantDigits: 6 });
const short = (a) => (a && (a.startsWith("0x") || a.length > 30) ? `${a.slice(0, 6)}…${a.slice(-4)}` : a ?? "");
const date = (ts) => new Date(ts * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const isAddr = (s) => /^0x[0-9a-fA-F]{40}$/.test(s ?? "") || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s ?? "");
const isSol = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s ?? "");
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

startScene();
tilt(document.getElementById("card-wrap"));

// Calm mode switch (remembered in this browser).
const calmBtn = document.getElementById("calm-toggle");
const syncCalm = () => {
  calmBtn.setAttribute("aria-pressed", String(isCalm()));
  calmBtn.textContent = isCalm() ? "✨ Animations on" : "🌊 Calm mode";
};
calmBtn.addEventListener("click", () => { setCalm(!isCalm()); syncCalm(); });
syncCalm();

// While the statement itself is on screen, the ocean slows and dims.
new IntersectionObserver((entries) => {
  for (const e of entries) setReading(e.isIntersecting && e.intersectionRatio > 0.12);
}, { threshold: [0, 0.12, 0.3] }).observe(document.getElementById("paper"));

const today = new Date();
$("from").value = `${today.getFullYear()}-01-01`;
$("to").value = today.toISOString().slice(0, 10);

// Whoever's link brought you here gets the referral (first link wins).
const qs = new URLSearchParams(location.search);
// Links carry a short referral code (?r=…), never a wallet address. Old ?ref=0x… links still count.
const refParam = /^[0-9a-z]{6,14}$/.test(qs.get("r") ?? "") ? qs.get("r") : isAddr(qs.get("ref")) ? (isSol(qs.get("ref")) ? qs.get("ref") : qs.get("ref").toLowerCase()) : null;
if (refParam && !store.get("os_ref")) store.set("os_ref", refParam);
if (qs.has("r") || qs.has("ref")) { qs.delete("r"); qs.delete("ref"); history.replaceState(null, "", qs.toString() ? `/?${qs}` : "/"); }

const LOADING = ["Diving into Ethereum…", "Counting your Base receipts…", "Checking Arbitrum, Optimism and BNB…", "Reading your Hyperliquid trades…", "Pricing every transfer on the day it happened…", "Asking the whales for directions…", "Stamping your statement…"];
let loadingTimer;
let current = null;

async function run(address, from, to) {
  $("error").hidden = true;
  $("result").hidden = true;
  $("loading").hidden = false;
  $("go").disabled = true;
  let i = 0;
  $("loading-text").textContent = LOADING[0];
  loadingTimer = setInterval(() => ($("loading-text").textContent = LOADING[++i % LOADING.length]), 2200);
  const params = new URLSearchParams({ address, from, to });
  history.replaceState(null, "", `/?${params}`);
  const ref = store.get("os_ref");
  if (ref) params.set("ref", ref);
  try {
    const res = await fetch(`/api/statement?${params}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Something went wrong");
    render(data);
  } catch (e) {
    $("error").textContent = e.message === "Failed to fetch" ? "Couldn't reach the server. Is it running?" : e.message;
    $("error").hidden = false;
  } finally {
    clearInterval(loadingTimer);
    $("loading").hidden = true;
    $("go").disabled = false;
  }
}

// Several wallets can be combined into one statement.
const MAX_WALLETS = 5;
const walletInputs = () => [...document.querySelectorAll("#wallets .wallet")];
function addWalletRow(value = "") {
  if (walletInputs().length >= MAX_WALLETS) return;
  const row = el("div", "wallet-row");
  const input = el("input", "wallet");
  input.placeholder = "Another wallet: 0x…, ENS or Solana";
  input.spellcheck = false;
  input.value = value;
  const rm = el("button", "rm", "×");
  rm.type = "button";
  rm.title = "Remove this wallet";
  rm.onclick = () => { row.remove(); syncAdd(); };
  row.append(input, rm);
  $("wallets").append(row);
  syncAdd();
  if (!value) input.focus();
}
// Each box gets a number and a tag saying what was pasted (0x / ENS / Solana), so a pasted list is easy to read.
const kindOf = (v) => (!v ? "" : /^0x[0-9a-fA-F]{40}$/.test(v) ? "EVM" : /^[^\s]+\.eth$/i.test(v) ? "ENS" : isSol(v) ? "Solana" : v.toLowerCase() === "demo" ? "Demo" : "?");
function decorate() {
  const rows = [...document.querySelectorAll("#wallets .wallet-row")];
  rows.forEach((row, i) => {
    const input = row.querySelector("input");
    let num = row.querySelector(".wnum"), tag = row.querySelector(".wtag");
    if (!num) { num = el("span", "wnum"); row.prepend(num); }
    if (!tag) { tag = el("span", "wtag"); input.after(tag); }
    num.textContent = String(i + 1);
    num.hidden = rows.length < 2;
    const k = kindOf(input.value.trim());
    tag.textContent = k === "?" ? "Not a wallet" : k;
    tag.className = `wtag${k === "?" ? " bad" : ""}`;
    tag.hidden = !k;
  });
  const n = walletInputs().filter((i) => i.value.trim()).length;
  $("wallet-count").hidden = n < 2;
  $("wallet-count").textContent = `${n} of ${MAX_WALLETS} wallets · one combined statement, with a tab for each wallet`;
}
// Pasting a list (commas, spaces or new lines) fills one box per wallet, up to 5.
function spread(fromInput, text) {
  const parts = [...new Set(String(text).split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))];
  if (parts.length < 2) return false;
  let inputs = walletInputs();
  const start = Math.max(0, inputs.indexOf(fromInput));
  fromInput.value = parts[0];
  let k = 1;
  for (let i = start + 1; i < inputs.length && k < parts.length; i++) if (!inputs[i].value.trim()) inputs[i].value = parts[k++];
  while (k < parts.length && walletInputs().length < MAX_WALLETS) addWalletRow(parts[k++]);
  const dropped = parts.length - k;
  decorate();
  if (dropped > 0) {
    $("wallet-count").hidden = false;
    $("wallet-count").textContent = `Up to ${MAX_WALLETS} wallets: the last ${dropped} weren't added.`;
  }
  return true;
}
$("wallets").addEventListener("paste", (e) => {
  if (!e.target.matches?.(".wallet")) return;
  const text = e.clipboardData?.getData("text") ?? "";
  if (spread(e.target, text)) e.preventDefault();
});
$("wallets").addEventListener("input", (e) => { if (e.target.matches?.(".wallet") && /[\s,;]\S/.test(e.target.value.trim())) spread(e.target, e.target.value); decorate(); });
const syncAdd = () => { $("add-wallet").hidden = walletInputs().length >= MAX_WALLETS; decorate(); };
$("add-wallet").addEventListener("click", () => addWalletRow());
const gatherWallets = () => [...new Set(walletInputs().flatMap((i) => i.value.split(/[\s,;]+/)).map((x) => x.trim()).filter(Boolean))].join(",");

$("form").addEventListener("submit", (e) => {
  e.preventDefault();
  run(gatherWallets(), $("from").value, $("to").value);
});
$("demo").addEventListener("click", (e) => {
  e.preventDefault();
  $("address").value = "demo";
  run("demo", $("from").value, $("to").value);
});
$("print").addEventListener("click", () => window.print());

// Ownership proofs, kept in this browser so people only prove a wallet once.
const proofs = (() => {
  try { return JSON.parse(localStorage.getItem("os-proofs") || "{}"); } catch { return {}; }
})();
const saveProof = (a, p) => {
  proofs[a] = p;
  try { localStorage.setItem("os-proofs", JSON.stringify(proofs)); } catch { /* private mode: kept for this visit */ }
};
// Approximate gas for one plain transfer (the amount itself comes back to you).
const PROOF_CHAINS = [
  { key: "base", name: "Base", gas: "under $0.01", coin: "ETH" },
  { key: "arbitrum", name: "Arbitrum", gas: "under $0.01", coin: "ETH" },
  { key: "optimism", name: "Optimism", gas: "under $0.01", coin: "ETH" },
  { key: "polygon", name: "Polygon", gas: "under $0.01", coin: "POL" },
  { key: "bnb", name: "BNB Chain", gas: "under $0.01", coin: "BNB" },
  { key: "robinhood", name: "Robinhood Chain", gas: "under $0.01", coin: "ETH" },
  { key: "ethereum", name: "Ethereum", gas: "about $0.05–$1", coin: "ETH" },
  { key: "solana", name: "Solana", gas: "under $0.01", coin: "SOL", svm: true },
];
let proofChain = "base";
$("v-chains").replaceChildren(...PROOF_CHAINS.map((c) => {
  const b = el("button", "v-chain-opt", c.name);
  b.type = "button";
  b.setAttribute("role", "radio");
  b.dataset.chain = c.key;
  const g = el("small");
  g.append(el("span", "gas", `Gas ${c.gas}`), ` · paid in ${c.coin}`);
  b.append(g);
  b.onclick = () => { proofChain = c.key; markChain(); newChallenge(); };
  return b;
}));
const markChain = () => document.querySelectorAll(".v-chain-opt").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.chain === proofChain)));
// Solana wallets prove on Solana; 0x wallets on the EVM chains.
function fitChains(address) {
  const sol = isSol(address);
  document.querySelectorAll(".v-chain-opt").forEach((b) => { b.hidden = !!PROOF_CHAINS.find((c) => c.key === b.dataset.chain)?.svm !== sol; });
  if (sol) proofChain = "solana";
  else if (proofChain === "solana") proofChain = "base";
  markChain();
}
markChain();
let challenge = null, verifyQueue = [], polling = null;

const copyBtn = (btn, text) => {
  btn.onclick = async () => {
    await navigator.clipboard.writeText(text).catch(() => {});
    btn.textContent = "Copied!";
    setTimeout(() => (btn.textContent = "Copy"), 1500);
  };
};
async function newChallenge() {
  const address = verifyQueue[0];
  if (!address) return;
  clearInterval(polling);
  $("v-msg").textContent = "";
  $("v-who").textContent = `${verifyQueue.length > 1 ? `Wallet 1 of ${verifyQueue.length}: ` : "Wallet: "}${address}`;
  fitChains(address);
  $("v-amount").textContent = "…";
  $("v-qr").replaceChildren();
  challenge = null;
  try {
    const res = await fetch("/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, chain: proofChain }) });
    const c = await res.json();
    if (!res.ok) throw new Error(c.error);
    // Belt and braces: the pre-filled send must go to the wallet itself, nowhere else.
    if (c.address !== address || !(c.link.startsWith(`ethereum:${address}@`) || c.link.startsWith(`solana:${address}?`))) throw new Error("Something's off with that check. Start again.");
    challenge = c;
    $("v-chain-name").textContent = c.chainName;
    $("v-amount").textContent = `${c.amount} ${c.symbol}`;
    $("v-amount2").textContent = `${c.amount} ${c.symbol}`;
    $("v-addr").textContent = c.address;
    $("v-open").href = c.link;
    $("v-mm").hidden = !c.metamask;
    if (c.metamask) $("v-mm").href = c.metamask;
    // Our own SVG of black squares, built from the link (no outside data in it).
    $("v-qr").innerHTML = qrSvg(c.link, 6);
    copyBtn($("v-copy-amt"), c.amount);
    copyBtn($("v-copy-addr"), c.address);
  } catch (e) {
    $("v-msg").textContent = e.message || "Couldn't start the check. Try again.";
  }
}
function startVerify(addresses) {
  verifyQueue = addresses;
  $("verify").hidden = false;
  $("join-msg").textContent = "";
  newChallenge();
  $("verify").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

$("v-check").addEventListener("click", () => {
  if (!challenge) return;
  clearInterval(polling);
  let tries = 0;
  const check = async () => {
    tries++;
    $("v-msg").textContent = tries === 1 ? "Looking for your transaction…" : `Still looking… (${tries})`;
    try {
      const res = await fetch("/api/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: challenge.token }) });
      const r = await res.json();
      if (!res.ok) throw new Error(r.error);
      if (!r.ok) {
        if (tries >= 12) { clearInterval(polling); $("v-msg").textContent = "Not found yet. Check you sent the exact amount to the same address on the chain shown, then tap again."; }
        return;
      }
      clearInterval(polling);
      saveProof(r.address, r.proof);
      verifyQueue.shift();
      if (verifyQueue.length) { $("v-msg").textContent = "✓ Proven. Now the next wallet."; newChallenge(); return; }
      $("verify").hidden = true;
      join(false);
      if (afterVerify) { const f = afterVerify; afterVerify = null; setTimeout(f, 300); }
    } catch (e) {
      clearInterval(polling);
      $("v-msg").textContent = e.message || "Couldn't check right now.";
    }
  };
  check();
  polling = setInterval(check, 10000);
});

async function join(silent = false) {
  if (!current) return;
  if (current.source === "demo") {
    if (!silent) $("join-msg").textContent = "The demo wallet can't join. Paste a real wallet.";
    return;
  }
  const wallets = current.addresses ?? [current.address];
  const missing = wallets.filter((a) => !proofs[a]);
  if (missing.length) {
    if (!silent) startVerify(missing);
    return;
  }
  try {
    const res = await fetch("/api/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ share: current.share, proofs: Object.fromEntries(wallets.map((a) => [a, proofs[a]])) }) });
    const data = await res.json();
    if (res.status === 403 && data.unproven?.length) {
      data.unproven.forEach((a) => delete proofs[a]);
      if (!silent) startVerify(data.unproven);
      return;
    }
    if (!res.ok) throw new Error(data.error);
    $("join-msg").textContent = data.combined
      ? `This wallet already counts in your combined entry${data.rank ? `, #${data.rank} on the board` : ""}.`
      : data.rank ? `You're #${data.rank} on the Biggest Fish board 🎉` : "You're on the board!";
    if (!silent) burstAt($("join"), { count: 90 });
    $("join").textContent = "✓ On the board";
    showNameBox();
    loadBoard();
// Count this visit (a salted hash on the server, once a day; nothing about you is stored).
fetch("/api/stats", { method: "POST", keepalive: true }).catch(() => {});
  } catch (e) {
    if (!silent) $("join-msg").textContent = e.message || "Couldn't join right now.";
  }
}
$("join").addEventListener("click", () => join(false));

const table = (rows, empty) => (rows.length ? rows : [(() => {
  const tr = el("tr");
  tr.append(el("td", "muted", empty));
  return tr;
})()]);

function bars(rows, valueOf, labelOf) {
  const max = Math.max(1, ...rows.map(valueOf));
  return rows.map((r) => {
    const row = el("div", "bar-row");
    const track = el("div", "bar-track");
    const fill = el("div", "bar-fill");
    fill.style.width = `${(valueOf(r) / max) * 100}%`;
    track.append(fill);
    row.append(el("span", null, r.name), track, el("span", "v", labelOf(r)));
    return row;
  });
}

// Remember this browser's wallets, so next time it's one tap (and give a link for other devices).
const SAVED = "os_wallets";
const savedWallets = () => { try { const v = JSON.parse(store.get(SAVED) || "null"); return v && Array.isArray(v.wallets) && v.wallets.length ? v : null; } catch { return null; } };
function rememberWallets(s) {
  if (s.source === "demo") return;
  const wallets = (s.addresses ?? [s.address]).slice(0, MAX_WALLETS);
  const name = s.addresses?.length > 1 ? s.wallets.map((w) => w.name).join(", ") : s.ens || short(s.address);
  store.set(SAVED, JSON.stringify({ wallets, name, tier: s.tier?.key ?? null, at: Date.now() }));
}
function myLink(s) {
  const wallets = s.addresses ?? [s.address];
  return `${location.origin}/?address=${wallets.map(encodeURIComponent).join(",")}`;
}
function showWelcome() {
  const v = savedWallets();
  $("welcome").hidden = !v || !!qs.get("address");
  if (!v) return;
  const prof = savedProfile();
  $("welcome-name").textContent = `${EMOJI[v.tier] ?? ""} ${prof?.name ?? v.name}`.trim();
  $("welcome-sub").textContent = v.wallets.length > 1 ? `${v.wallets.length} wallets combined` : "Your wallet";
}
function fillForm(wallets) {
  walletInputs().slice(1).forEach((i) => i.closest(".wallet-row").remove());
  $("address").value = wallets[0] ?? "";
  wallets.slice(1).forEach((a) => addWalletRow(a));
  decorate();
}
$("welcome-go").addEventListener("click", () => {
  const v = savedWallets();
  if (!v) return;
  fillForm(v.wallets);
  $("welcome").hidden = true;
  run(v.wallets.join(","), $("from").value, $("to").value);
});
$("welcome-edit").addEventListener("click", () => {
  const v = savedWallets();
  if (v) fillForm(v.wallets);
  $("welcome").hidden = true;
  $("address").focus();
});
$("welcome-forget").addEventListener("click", () => {
  try { localStorage.removeItem(SAVED); } catch { /* private mode */ }
  $("welcome").hidden = true;
});
$("me-copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("me-link").value).catch(() => {});
  $("me-copy").textContent = "Copied!";
  setTimeout(() => ($("me-copy").textContent = "Copy"), 1500);
});

// Soft profile: once every wallet here is proven, the person can pick a display name.
// ---------- Soft profile: a compact summary, an editor, add-a-wallet, and "My profile" from anywhere ----------
const TIER_KEYS = ["plankton", "shrimp", "crab", "octopus", "fish", "dolphin", "shark", "whale", "humpback"];
const PROFILE = "os_profile";
const savedProfile = () => { try { return JSON.parse(store.get(PROFILE) || "null"); } catch { return null; } };
const keepProfile = (p) => { store.set(PROFILE, JSON.stringify(p)); $("nav-profile").hidden = false; };
// What the box is working on: wallets to prove/save, best tier reached, the signed statement (if any).
let pf = null;
let avatarPick = null;
let afterVerify = null;
const pageUrl = (name) => `${location.origin}/u/${encodeURIComponent(name)}`;

function drawAvatars() {
  const max = Math.max(TIER_KEYS.indexOf(pf?.best ?? "plankton"), TIER_KEYS.indexOf(pf?.tier ?? "plankton"));
  $("avatars").replaceChildren(...TIER_KEYS.map((k, i) => {
    const b = el("button");
    b.type = "button";
    b.setAttribute("role", "radio");
    b.title = i <= max ? k : `Reach ${k} to unlock`;
    b.disabled = i > max;
    b.setAttribute("aria-checked", String(k === (avatarPick ?? pf?.tier)));
    const im = el("img");
    im.src = `/creatures/${k}.svg`;
    im.alt = k;
    b.append(im);
    b.onclick = () => { avatarPick = k; drawAvatars(); };
    return b;
  }));
}
function pfView(mode) {
  $("pf-summary").hidden = mode !== "summary";
  $("pf-edit").hidden = mode !== "edit";
  $("pf-add").hidden = mode !== "add";
}
function fillSummary(p) {
  $("pf-av").src = `/creatures/${p.avatar ?? p.best ?? pf?.tier ?? "plankton"}.svg`;
  $("pf-name").textContent = p.name;
  const bits = [p.x ? `@${p.x} (not verified)` : null, p.referrals != null ? `${p.referrals} referral${p.referrals === 1 ? "" : "s"}` : null].filter(Boolean);
  $("pf-x").textContent = bits.join(" · ");
  $("pf-view").href = pageUrl(p.name);
}
// Open the box for this context. With a profile: summary first. Without: the editor.
function openProfile(ctx) {
  pf = ctx;
  avatarPick = ctx.profile?.avatar ?? null;
  $("name-input").value = ctx.profile?.name ?? "";
  $("x-input").value = ctx.profile?.x ? `@${ctx.profile.x}` : "";
  $("name-hint").textContent = ctx.profile ? "Change your name, X handle or avatar." : "Pick a name to show instead of your wallet address on the leaderboard and your shared card. You also get your own profile page.";
  $("pf-cancel").hidden = !ctx.profile;
  drawAvatars();
  $("name-msg").textContent = "";
  if (ctx.profile) { fillSummary(ctx.profile); pfView("summary"); } else pfView("edit");
  $("name-box").hidden = false;
}
// From a statement: show the box once every wallet is proven (or a profile exists).
function showNameBox() {
  const s = current;
  if (!s || s.source === "demo") { $("name-box").hidden = true; return; }
  const wallets = s.addresses ?? [s.address];
  const proven = wallets.every((a) => proofs[a]);
  if (!proven && !s.profile) { $("name-box").hidden = true; return; }
  if (s.profile) keepProfile({ ...s.profile, wallets: [...new Set([...(savedProfile()?.wallets ?? []), ...wallets.filter((a) => proofs[a])])] });
  openProfile({ wallets, tier: s.tier?.key, best: s.profile?.best, share: s.share, profile: s.profile ? { ...s.profile, referrals: s.referrals } : null });
  // New wallet in this statement that isn't in the profile yet: nudge to add it.
  if (s.profile && !proven) $("name-msg").textContent = "This statement has a wallet that isn't proven yet. Tap Edit profile, then Save, to prove it and add it to your profile.";
}

$("pf-close").addEventListener("click", () => { if (!$("pf-modal").hidden) closeModal(); else $("name-box").hidden = true; });
$("pf-edit-btn").addEventListener("click", () => pfView("edit"));
$("pf-cancel").addEventListener("click", () => (pf?.profile ? pfView("summary") : null));
$("pf-add-btn").addEventListener("click", () => { pfView("add"); $("pf-add-input").focus(); });
$("pf-add-cancel").addEventListener("click", () => pfView("summary"));
$("pf-add-go").addEventListener("click", () => {
  const w = $("pf-add-input").value.trim();
  if (!isAddr(w) && !/\.eth$/i.test(w)) { $("name-msg").textContent = "Paste a 0x…, ENS or Solana address."; return; }
  const wallets = [...new Set([...(pf?.wallets ?? []), w])].slice(0, MAX_WALLETS);
  closeModal();
  fillForm(wallets);
  $("name-msg").textContent = "";
  run(wallets.join(","), $("from").value, $("to").value);
  window.scrollTo({ top: 0, behavior: "smooth" });
});

$("name-save").addEventListener("click", async () => {
  if (!pf) return;
  const wallets = pf.wallets;
  const missing = wallets.filter((a) => !proofs[a]);
  if (missing.length) {
    if (!current || $("pf-modal").hidden === false) { $("name-msg").textContent = "To edit from this device, open your statement and prove your wallet first."; return; }
    afterVerify = () => $("name-save").click();
    startVerify(missing);
    return;
  }
  $("name-msg").textContent = "Saving…";
  try {
    const res = await fetch("/api/profile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallets, proofs: Object.fromEntries(wallets.map((a) => [a, proofs[a]])), name: $("name-input").value, x: $("x-input").value, avatar: avatarPick ?? pf.profile?.avatar ?? pf.tier ?? null, share: pf.share }) });
    const r = await res.json();
    if (res.status === 403 && r.unproven?.length) { r.unproven.forEach((a) => delete proofs[a]); afterVerify = () => $("name-save").click(); startVerify(r.unproven); $("name-msg").textContent = ""; return; }
    if (!res.ok) throw new Error(r.error);
    const profile = { name: r.name, x: r.x, avatar: r.avatar, best: r.best, referrals: pf.profile?.referrals ?? current?.referrals ?? null };
    pf.profile = profile;
    if (current) { current.profileName = r.name; current.profile = profile; }
    keepProfile({ ...profile, wallets: [...new Set([...(savedProfile()?.wallets ?? []), ...wallets])] });
    linkDaily();
    fillSummary(profile);
    pfView("summary");
    $("name-msg").textContent = "✓ Saved. Your shared card uses the new name from your next statement.";
    loadBoard();
  } catch (e) {
    $("name-msg").textContent = e.message || "Couldn't save that right now.";
  }
});

// "My profile" from anywhere: the same box in a modal, filled from this browser.
function openModal() {
  const p = savedProfile();
  if (!p) return;
  $("pf-modal-card").append($("name-box"));
  $("pf-modal").hidden = false;
  openProfile({ wallets: p.wallets ?? [], tier: p.best, best: p.best, share: null, profile: p });
  fetch(`/api/profile?name=${encodeURIComponent(p.name)}`).then((r) => (r.ok ? r.json() : null)).then((fresh) => {
    if (!fresh) return;
    const merged = { ...p, ...fresh };
    keepProfile(merged);
    pf.profile = merged;
    pf.best = merged.best;
    fillSummary(merged);
    drawAvatars();
  }).catch(() => {});
}
function closeModal() {
  if ($("pf-modal").hidden) return;
  $("name-slot").append($("name-box"));
  $("pf-modal").hidden = true;
  if (current) showNameBox(); else $("name-box").hidden = true;
}
$("nav-profile").addEventListener("click", (e) => { e.preventDefault(); openModal(); });
$("pf-modal").addEventListener("click", (e) => { if (e.target === $("pf-modal")) closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });
$("nav-profile").hidden = !savedProfile();

// ---------- Multi-wallet: combined statement first, a tab per wallet to see each on its own ----------
let group = null; // { wallets, names, combined, parts: Map(wallet -> statement), view }
function drawTabs() {
  if (!group || group.wallets.length < 2) { $("wtabs").hidden = true; return; }
  const tab = (label, key) => {
    const b = el("button", null, label);
    b.type = "button";
    b.setAttribute("aria-pressed", String(group.view === key));
    b.onclick = () => showPart(key);
    return b;
  };
  $("wtabs").replaceChildren(tab(`All ${group.wallets.length} combined`, "all"), ...group.wallets.map((w, i) => tab(group.names[i] || short(w), w)));
  $("wtabs").hidden = false;
}
async function showPart(key) {
  if (!group || group.view === key) return;
  if (key === "all") { group.view = "all"; render(group.combined, { part: true }); drawTabs(); return; }
  let s = group.parts.get(key);
  if (!s) {
    $("wtabs").querySelectorAll("button").forEach((b) => (b.disabled = true));
    $("loading").hidden = false;
    $("loading-text").textContent = "Loading this wallet on its own…";
    try {
      const res = await fetch(`/api/statement?${new URLSearchParams({ address: key, from: $("from").value, to: $("to").value })}`);
      s = await res.json();
      if (!res.ok) throw new Error(s.error || "Couldn't load that wallet");
      group.parts.set(key, s);
    } catch (e) {
      $("error").textContent = e.message;
      $("error").hidden = false;
      drawTabs();
      return;
    } finally {
      $("loading").hidden = true;
    }
  }
  group.view = key;
  render(s, { part: true });
  drawTabs();
}

function render(s, { part = false } = {}) {
  current = s;
  // A fresh multi-wallet statement starts a new group; switching tabs keeps it.
  if (!part) {
    const wallets = s.addresses ?? [s.address];
    group = wallets.length > 1 ? { wallets, names: wallets.map((a) => (s.wallets ?? []).find((w) => w.address === a)?.name ?? short(a)), combined: s, parts: new Map(), view: "all" } : null;
  }
  drawTabs();
  if (!part || group?.view === "all") rememberWallets(s);
  setTimeout(showNameBox, 0);
  $("me-box").hidden = s.source === "demo";
  if (s.source !== "demo") {
    const link = myLink(group ? group.combined : s);
    $("me-link").value = link;
    // Our own SVG of black squares, built from the link (no outside data in it).
    $("me-qr").innerHTML = qrSvg(link, 4);
  }
  const who = (a) => s.labels?.[a] || short(a);
  const live = s.source === "live";

  // Card, sharing, referral
  const shareUrl = `${location.origin}/s/${s.shareId ?? encodeURIComponent(s.share)}${live && s.refCode ? `?r=${s.refCode}` : ""}`;
  const cardUrl = `/api/card?d=${encodeURIComponent(s.share)}`;
  $("card").src = cardUrl;
  if (live && s.share) store.set("os_last_share", s.share); // for "about you" daily questions
  $("download").href = cardUrl;
  $("tier-name").textContent = s.tier.name;
  $("tier-creature").src = `/creatures/${s.tier.key}.svg`;
  $("tier-creature").alt = s.tier.name;
  $("tier-creature").onclick = (e) => burstAt(btn, { count: 80 });
  $("tier-line").textContent = s.tier.line;
  $("tier-fill").style.width = `${(s.tier.level / s.tier.of) * 100}%`;
  $("tier-next").textContent = s.tier.next ? `Level ${s.tier.level} of ${s.tier.of}. ${usd(s.tier.next.needUsd, true)} more volume to become a ${s.tier.next.name}.` : `Level ${s.tier.level} of ${s.tier.of}. The top of the ocean food chain.`;
  const trades = s.trading?.trades ? ` · ${s.trading.trades.toLocaleString()} trades on Hyperliquid` : "";
  const tweet = `My Onchain Wrapped${s.periodLabel.length === 4 ? ` ${s.periodLabel}` : ""}: ${s.addresses.length > 1 ? `across ${s.addresses.length} wallets, I'm` : "I'm"} a ${s.tier.name} ${EMOJI[s.tier.key] ?? ""}\n\n${usd(s.tierVolumeUsd, true)} volume · ${s.txCount.toLocaleString()} txns${trades} · lived on ${s.topChain?.name ?? "the chain"}\n\nGet your wallet's statement 👇 #OnchainWrapped`;
  $("share-x").href = `https://x.com/intent/tweet?text=${encodeURIComponent(tweet)}&url=${encodeURIComponent(shareUrl)}`;
  $("share-x").onclick = (e) => { burstAt(btn, { count: 50, power: 9 }); join(true); };
  $("download").onclick = () => join(true);
  $("copy").onclick = async () => {
    await navigator.clipboard.writeText(shareUrl).catch(() => {});
    $("copy").textContent = "Copied!";
    setTimeout(() => ($("copy").textContent = "Copy link"), 1500);
    join(true);
  };
  $("join").textContent = "🐋 Join the Biggest Fish board";
  $("join-msg").textContent = "";
  $("verify").hidden = true;
  clearInterval(polling);
  rankTease();
  $("ref-box").hidden = !live || !s.refCode;
  $("ref-link").value = `${location.origin}/?r=${s.refCode}`;
  $("ref-copy").onclick = async () => {
    await navigator.clipboard.writeText($("ref-link").value).catch(() => {});
    $("ref-copy").textContent = "Copied!";
    setTimeout(() => ($("ref-copy").textContent = "Copy"), 1500);
  };
  $("ref-count").textContent = s.referrals == null ? "" : s.referrals ? `${s.referrals} wallet${s.referrals === 1 ? "" : "s"} joined through your link this year.` : "Share it: every new wallet that checks its statement through your link counts for you.";
  $("badges").replaceChildren(...s.badgeList.map((b, i) => {
    const e = el("span", "badge", b.name);
    e.style.setProperty("--i", i);
    e.append(el("small", null, b.line));
    return e;
  }));

  // Statement header
  $("stamp").textContent = `Certified ${s.tier.name}`;
  $("m-account").textContent = s.addresses.length > 1 ? `${s.addresses.length} wallets: ${s.wallets.map((w) => w.name).join(", ")}` : s.ens ? `${s.ens} · ${short(s.address)}` : s.address;
  $("wallets-wrap").hidden = s.addresses.length < 2;
  if (s.addresses.length > 1) {
    const head = el("tr");
    ["Wallet", "Money in", "Money out", "Trading", "Balance"].forEach((h, i) => head.append(el("td", i ? "num muted" : "muted", h)));
    $("wallet-table").replaceChildren(head, ...s.wallets.map((w, i) => {
      const tr = el("tr");
      const td = el("td", "who", `${i + 1}. ${w.name}`);
      if (w.name !== short(w.address)) td.append(el("small", null, short(w.address)));
      tr.append(td, el("td", "num", usd0(w.inUsd)), el("td", "num", usd0(w.outUsd)), el("td", "num", w.tradingUsd ? usd0(w.tradingUsd) : "—"), el("td", "num", usd0(w.balanceUsd)));
      return tr;
    }));
    $("self-note").textContent = s.selfUsd ? `${usd(s.selfUsd)} moved between these wallets. That's you paying yourself, so it isn't counted as money in or out.` : "";
  }
  $("m-period").textContent = `${date(s.from)} – ${date(s.to)}`;
  $("m-date").textContent = date(Date.now() / 1000);
  $("m-ref").textContent = `OS-${s.periodLabel.slice(0, 4)}-${s.address.slice(2, 6).toUpperCase()}-${s.address.slice(-4).toUpperCase()}`;

  countUp($("s-in"), s.inUsd, (v) => usd(v));
  countUp($("s-out"), s.outUsd, (v) => usd(v));
  countUp($("s-net"), s.netUsd, (v) => (v >= 0 ? "+" : "") + usd(v));
  countUp($("s-bal"), s.holdingsUsd, (v) => usd(v));

  const kv = [
    ["Money moved (in + out)", usd(s.volumeUsd)],
    ...(s.trading ? [["Hyperliquid trading volume", usd(s.trading.volumeUsd)], ["Total volume (sets your tier)", usd(s.tierVolumeUsd)]] : []),
    ["Transactions you sent", s.txCount.toLocaleString()],
    ["Transfers received / sent", `${s.transfersIn.toLocaleString()} / ${s.transfersOut.toLocaleString()}`],
    ["Gas paid", usd(s.gasUsd)],
    ["Different wallets & apps you dealt with", s.counterparties.toLocaleString()],
    ["Most used chain", s.topChain?.name ?? "—"],
    ["Favourite protocol", s.topProtocol ?? "—"],
    ["Most moved token", s.topToken ?? "—"],
    ["Days active", s.activeDays.toLocaleString()],
    ["Busiest day", s.busiestDay ? `${date(Date.parse(s.busiestDay.date) / 1000)} (${s.busiestDay.count} moves)` : "—"],
    ["Onchain since", s.onchainSince ? date(s.onchainSince) : "—"],
  ];
  $("kv").replaceChildren(...kv.map(([k, v]) => {
    const tr = el("tr");
    tr.append(el("td", null, k), el("td", null, v));
    return tr;
  }));

  const people = (rows, empty) => table(rows.map((x) => {
    const tr = el("tr");
    const td = el("td", "who", x.label || short(x.address));
    if (x.contract) td.append(el("span", "tag", "app"));
    if (x.label && !x.address.startsWith("sol:")) td.append(el("small", null, short(x.address)));
    tr.append(td, el("td", "num", `${x.count}×`), el("td", "num", usd(x.usd)));
    return tr;
  }), empty);
  $("senders").replaceChildren(...people(s.topSenders, "Nothing received in this period."));
  $("recipients").replaceChildren(...people(s.topRecipients, "Nothing sent in this period."));

  const activeChains = s.chains.filter((c) => c.activity > 0);
  $("chains").replaceChildren(...(activeChains.length ? bars(activeChains, (c) => c.activity, (c) => `${c.activity.toLocaleString()} ${c.key === "hypercore" ? "moves & trades" : "moves"}`) : [el("p", "muted", "No activity in this period.")]));

  $("protocols").replaceChildren(...table(s.protocols.map((p) => {
    const tr = el("tr");
    const td = el("td", "who", p.name);
    td.append(el("small", null, p.chains.join(", ")));
    tr.append(td, el("td", "num", `${p.interactions.toLocaleString()}×`), el("td", "num", p.volumeUsd ? usd(p.volumeUsd, true) : "—"));
    return tr;
  }), "No known protocols spotted in this period."));

  $("where-proto").replaceChildren(...(s.holdingProtocols.length ? bars(s.holdingProtocols, (p) => p.usd, (p) => (p.usd ? usd(p.usd) : "") + (p.unpriced ? `${p.usd ? " + " : ""}${p.unpriced} unpriced` : "")) : [el("p", "muted", "Nothing priced in this wallet right now.")]));
  $("where").replaceChildren(...(s.holdingChains.length ? bars(s.holdingChains, (c) => c.usd, (c) => usd(c.usd)) : [el("p", "muted", "—")]));
  $("holdings").replaceChildren(...s.holdings.slice(0, 12).map((h) => {
    const tr = el("tr");
    const td = el("td", null, `${h.symbol} · ${h.chainName}`);
    if (h.protocol) td.append(el("span", "tag", h.protocol));
    tr.append(td, el("td", "num", h.nft ? `${h.amount} position${h.amount === 1 ? "" : "s"}` : amt(h.amount)), el("td", "num", h.usd == null ? "not priced" : usd(h.usd)));
    return tr;
  }));

  // Hyperliquid trading
  $("trading-wrap").hidden = !s.trading;
  if (s.trading) {
    const t = s.trading;
    const cards = [
      ["Trading volume", usd(t.volumeUsd, true), `${t.trades.toLocaleString()} trades over ${t.tradeDays} days`],
      ["Realized PnL", `${t.realizedPnlUsd >= 0 ? "+" : ""}${usd(t.realizedPnlUsd)}`, t.winRate == null ? "" : `${Math.round(t.winRate * 100)}% of closing trades in profit`],
      ["Fees paid", usd(t.feesUsd), t.volumeUsd ? `${((t.feesUsd / t.volumeUsd) * 100).toFixed(3)}% of volume` : ""],
    ];
    if (t.biggestTrade) cards.push(["Biggest trade", usd(t.biggestTrade.usd, true), `${t.biggestTrade.side} ${t.biggestTrade.coin}, ${date(t.biggestTrade.ts)}`]);
    $("trading").replaceChildren(...cards.map(([k, v, d], i) => {
      const c = el("div", "hl-card");
      const b = el("b", i === 1 ? (t.realizedPnlUsd >= 0 ? "pnl-pos" : "pnl-neg") : null, v);
      c.append(el("span", null, k), b, el("p", null, d));
      return c;
    }));
    $("trading-coins").textContent = t.topCoins.length ? `Most traded: ${t.topCoins.map((c) => `${c.coin} (${usd(c.usd, true)})`).join(", ")}` : "";
  }

  // Memecoins & small tokens
  const signed = (n) => `${n >= 0 ? "+" : ""}${usd(n)}`;
  const card = ([k, v, d, cls]) => {
    const c = el("div", "hl-card");
    c.append(el("span", null, k), el("b", cls ?? null, v), el("p", null, d ?? ""));
    return c;
  };
  const headRow = (cols) => {
    const tr = el("tr");
    cols.forEach((h, i) => tr.append(el("td", i ? "num muted" : "muted", h)));
    return tr;
  };
  const mc = s.memecoins;
  $("memes-wrap").hidden = !mc;
  if (mc) {
    $("memes").replaceChildren(...[
      ["Memecoins traded", String(mc.tokens), `${mc.trades} buys and sells${s.bots?.length ? ` · via ${s.bots.join(", ")}` : ""}`],
      ["Net (sold − bought)", signed(mc.netUsd), `${usd(mc.boughtUsd, true)} in, ${usd(mc.soldUsd, true)} out`, mc.netUsd >= 0 ? "pnl-pos" : "pnl-neg"],
      ["Wins / losses", `${mc.winners} / ${mc.losers}`, "coins you both bought and sold"],
      ...(mc.best && mc.best.netUsd > 0 ? [["Best play", `${mc.best.symbol} ${mc.best.multiple ? `${mc.best.multiple.toFixed(1)}x` : ""}`, `${signed(mc.best.netUsd)} on ${mc.best.chain}`, "pnl-pos"]] : []),
      ...(mc.worst && mc.worst.netUsd < 0 ? [["Worst play", mc.worst.symbol, `${signed(mc.worst.netUsd)} on ${mc.worst.chain}`, "pnl-neg"]] : []),
    ].map(card));
    $("meme-table").replaceChildren(headRow(["Token", "Bought", "Sold", "Net"]), ...mc.list.map((t) => {
      const tr = el("tr");
      const td = el("td", "who", t.symbol);
      td.append(el("small", null, `${t.chain} · ${t.buys} buy${t.buys === 1 ? "" : "s"}, ${t.sells} sell${t.sells === 1 ? "" : "s"}`));
      tr.append(td, el("td", "num", usd0(t.boughtUsd)), el("td", "num", usd0(t.soldUsd)), el("td", `num ${t.netUsd >= 0 ? "pnl-pos" : "pnl-neg"}`, signed0(t.netUsd)));
      return tr;
    }));
    $("memes-note").textContent = "These tokens have no price feed, so each is valued by what was paid or received for it in the same trade. Coins you still hold aren't counted as sold, so their net looks lower than it may be.";
  }

  // NFTs
  const n = s.nfts;
  $("nfts-wrap").hidden = !n && !s.nftGallery?.length;
  // Gallery of the NFTs held now. Images come from the NFTs themselves; if one won't load we draw pixel art.
  const seedOf = (str) => [...String(str)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  $("nft-gallery").replaceChildren(...(s.nftGallery ?? []).map((g, i) => {
    const card = el(g.link ? "a" : "div", "nft-card");
    if (g.link) { card.href = g.link; card.target = "_blank"; card.rel = "noopener noreferrer"; }
    card.style.setProperty("--i", i);
    const frame = el("div", "nft-img");
    const fallback = () => frame.replaceChildren(pixelAvatar(seedOf(`${g.collection}${g.tokenId}`)));
    if (g.image) {
      const img = el("img");
      img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
      img.alt = g.name;
      img.onerror = fallback;
      img.src = g.image;
      frame.append(img);
    } else fallback();
    const meta = el("div", "nft-meta");
    meta.append(el("b", null, g.name), el("small", null, `${g.collection} · ${g.chain}`));
    if (g.floor) meta.append(el("span", "nft-floor", `Floor ${amt(g.floor)} ${g.floorSymbol}${g.floorUsd ? ` · ${usd0(g.floorUsd)}` : ""}`));
    card.append(frame, meta);
    return card;
  }));
  if (n) {
    $("nft-cards").replaceChildren(...[
      ["Bought", String(n.bought), `${usd(n.spentUsd, true)} spent`],
      ["Sold", String(n.sold), `${usd(n.earnedUsd, true)} earned`],
      ["Minted", String(n.minted), n.mintUsd ? `${usd(n.mintUsd)} in mint costs` : "all free mints"],
      ["Net (earned − spent)", signed(n.netUsd), n.held.valueUsd ? `plus ~${usd(n.held.valueUsd, true)} still held at floor` : "NFTs you still hold aren't valued", n.netUsd >= 0 ? "pnl-pos" : "pnl-neg"],
      ...(n.bestFlip ? [["Best flip", n.bestFlip.name, `${signed(n.bestFlip.netUsd)} on ${n.bestFlip.chain}`, "pnl-pos"]] : []),
      n.held.valueUsd
        ? ["Held now (at floor)", usd(n.held.valueUsd, true), `${n.held.count} NFT${n.held.count === 1 ? "" : "s"} across ${n.held.collections} collection${n.held.collections === 1 ? "" : "s"}`]
        : ["Held now", String(n.held.count), `across ${n.held.collections} collection${n.held.collections === 1 ? "" : "s"}`],
    ].map(card));
    $("nft-table").replaceChildren(...(n.collections.length ? [headRow(["Collection", "Spent", "Earned", "Net"]), ...n.collections.map((c) => {
      const tr = el("tr");
      const td = el("td", "who", c.name);
      td.append(el("small", null, `${c.chain} · ${[c.bought && `${c.bought} bought`, c.minted && `${c.minted} minted`, c.sold && `${c.sold} sold`].filter(Boolean).join(", ")}`));
      tr.append(td, el("td", "num", usd0(c.spentUsd)), el("td", "num", usd0(c.earnedUsd)), el("td", `num ${c.netUsd >= 0 ? "pnl-pos" : "pnl-neg"}`, signed0(c.netUsd)));
      return tr;
    })] : []));
    $("nft-held").textContent = [
      n.held.top.length ? `Holding: ${n.held.top.map((c) => `${c.name}${c.count > 1 ? ` ×${c.count}` : ""}${c.floor ? ` (floor ${amt(c.floor)} ${c.floorSymbol})` : ""}`).join(", ")}.` : "",
      n.held.count && !s.nftFloors ? "Floor prices aren't switched on for this site, so held NFTs aren't valued." : n.held.count && n.held.priced < n.held.collections ? "Collections with no floor price on OpenSea aren't valued." : "",
      n.received ? `${n.received} NFT${n.received === 1 ? " was" : "s were"} sent to you for free.` : "",
      "Spam NFT airdrops are left out.",
    ].filter(Boolean).join(" ");
  }

  // Months
  const max = Math.max(1, ...s.months.flatMap((m) => [m.inUsd, m.outUsd]));
  const months = $("months");
  months.style.setProperty("--n", s.months.length);
  months.replaceChildren(...s.months.map((m) => {
    const col = el("div", "month");
    col.title = `${m.month}: in ${usd(m.inUsd)}, out ${usd(m.outUsd)}`;
    const i = el("i", "in"), o = el("i", "out");
    i.style.height = `${(m.inUsd / max) * 100}%`;
    o.style.height = `${(m.outUsd / max) * 100}%`;
    col.append(i, o);
    return col;
  }));
  const ml = el("div", "month-labels");
  ml.style.setProperty("--n", s.months.length);
  ml.append(...s.months.map((m) => el("span", null, new Date(`${m.month}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }))));
  if (months.nextElementSibling?.classList.contains("month-labels")) months.nextElementSibling.remove();
  months.after(ml);

  // Highlights
  const hl = [];
  if (s.biggestIn) hl.push(["Biggest money in", usd(s.biggestIn.usd), `${amt(s.biggestIn.amount)} ${s.biggestIn.symbol} from ${who(s.biggestIn.counterparty)} on ${s.biggestIn.chain}, ${date(s.biggestIn.ts)}`]);
  if (s.biggestOut) hl.push(["Biggest money out", usd(s.biggestOut.usd), `${amt(s.biggestOut.amount)} ${s.biggestOut.symbol} to ${who(s.biggestOut.counterparty)} on ${s.biggestOut.chain}, ${date(s.biggestOut.ts)}`]);
  hl.push(["Tokens touched", String(s.tokensTouched), s.tokens.slice(0, 4).map((t) => t.symbol).join(", ") || "None"]);
  hl.push(["Stablecoin volume", usd(s.stableUsd, true), s.volumeUsd ? `${Math.round((s.stableUsd / s.volumeUsd) * 100)}% of the money you moved` : ""]);
  hl.push(["Gas per transaction", s.txCount ? usd(s.gasUsd / s.txCount) : "—", `${usd(s.gasUsd)} in total`]);
  hl.push(["Off mainnet", `${Math.round(s.l2Share * 100)}%`, "of your activity was on cheaper chains"]);
  $("highlights").replaceChildren(...hl.map(([k, v, d]) => {
    const c = el("div", "hl-card");
    c.append(el("span", null, k), el("b", null, v), el("p", null, d));
    return c;
  }));

  // Ledger
  $("rows-note").textContent = s.rowCount > s.rows.length ? `(latest ${s.rows.length} of ${s.rowCount.toLocaleString()})` : `(${s.rowCount.toLocaleString()})`;
  $("ledger").tBodies[0].replaceChildren(...s.rows.map((r) => {
    const tr = el("tr");
    const multi = s.addresses.length > 1;
    const verb = r.dir === "in" ? `Received ${amt(r.amount)} ${r.symbol} from ${who(r.counterparty)}${multi ? ` → ${who(r.wallet)}` : ""}`
      : r.dir === "out" ? `Sent ${amt(r.amount)} ${r.symbol} to ${who(r.counterparty)}${multi ? ` from ${who(r.wallet)}` : ""}`
      : multi && r.other ? `Moved ${amt(r.amount)} ${r.symbol} from ${who(r.wallet)} to ${who(r.other)}` : `Moved ${amt(r.amount)} ${r.symbol} to yourself`;
    const d = el("td", "desc", verb);
    if (live && r.explorer && (r.hash?.length === 66 || (r.chain === "Solana" && /^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(r.hash ?? "")))) {
      const link = el("a", null, "view ↗");
      link.href = r.explorer;
      link.target = "_blank";
      link.rel = "noopener";
      d.append(link);
    }
    tr.append(el("td", null, date(r.ts)), el("td", null, r.chain), d, el("td", "num in", r.dir === "in" ? usd(r.usd) : ""), el("td", "num out", r.dir === "out" ? usd(r.usd) : ""));
    return tr;
  }));

  const notes = [
    "Values are in US dollars at each token's price on the day it moved (DefiLlama). Current balance uses today's prices.",
    "Swaps show up twice: the token you sold as money out and the token you got as money in.",
    s.trading ? "Your tier counts money moved plus Hyperliquid trading volume (the size of every trade)." : null,
    s.unpriced ? `${s.unpriced.toLocaleString()} transfers of tokens with no market price (usually scam airdrops) are left out of every total.` : null,
    s.impliedPriced ? `${s.impliedPriced.toLocaleString()} transfers of memecoins and other tokens without a price feed are valued from the trade itself (what was paid or received for them).` : null,
    s.todayPriced ? `${s.todayPriced} token${s.todayPriced === 1 ? " is" : "s are"} valued at today's explorer price because no daily history exists (e.g. tokenized stocks).` : null,
    "Protocols are recognised from contract names and receipt tokens (aTokens, stETH, LP tokens…). Positions with no token, or that we can't price, may be missing from balances.",
    "Gas on L2s leaves out the small Ethereum data fee, so real gas is slightly higher.",
    s.partial ? "This wallet is very active: only the most recent entries per chain were read, so some older activity in this period is missing." : null,
    s.chainsOff?.length ? `${s.chainsOff.join(" and ")} ${s.chainsOff.length === 1 ? "isn't" : "aren't"} switched on for this site yet.` : null,
    ...s.errors.map((e) => /out of credits|too many|rate limit|limit exhausted/i.test(e.error)
      ? `${e.chain} is busy right now (we've hit today's data limit), so it's missing from this statement. Try again later for the full picture.`
      : `${e.chain} couldn't be reached (${e.error}), so it's missing from this statement.`),
    s.source === "demo" ? "This is a made-up demo wallet." : null,
  ].filter(Boolean);
  $("foot").replaceChildren(...notes.map((n) => el("p", null, n)));

  $("result").hidden = false;
  reveal({ ...s.tier, emoji: EMOJI[s.tier.key] ?? "", multi: s.addresses.length > 1 ? s.addresses.length : 0 })
    .then(() => $("result").scrollIntoView({ behavior: "smooth", block: "start" }));
}

// Leaderboard
let board = null;
// "You'd be #N": where this statement would land on the Biggest Fish board.
function rankTease() {
  const t = $("rank-tease");
  if (!current || current.source === "demo" || !board) { t.hidden = true; return; }
  const me = current.address?.toLowerCase();
  const others = board.volume.filter((x) => !current.refCode || x.id !== current.refCode);
  const rank = others.filter((x) => x.volumeUsd > current.tierVolumeUsd).length + 1;
  t.replaceChildren();
  if (rank === 1) t.append("You'd be ", el("b", null, "#1"), " on the Biggest Fish board 👑");
  else t.append("You'd be ", el("b", null, `#${rank}`), ` of ${others.length + 1} on the Biggest Fish board`);
  t.hidden = false;
}
async function loadBoard() {
  try {
    const res = await fetch("/api/leaderboard");
    const b = await res.json();
    if (!res.ok) throw new Error(b.error);
    board = b;
    rankTease();
    // Home-screen strip: the top 3, so people see the board before they scroll.
    const top = b.volume.slice(0, 3);
    $("tf-rows").replaceChildren(...(top.length
      ? top.map((x) => { const sp = el("span"); sp.append(el("b", null, `#${x.rank}`), `${EMOJI[x.tier] ?? ""} ${x.name} · ${usd(x.volumeUsd, true)}`); return sp; })
      : [el("span", null, "No one yet. Be the first big fish.")]));
    $("top-fish").hidden = false;
    const row = (rank, name, sub, value, page) => {
      const li = el("li");
      const nm = el("span", "nm");
      if (page) { const a = el("a", null, name); a.href = `/u/${encodeURIComponent(page)}`; nm.append(a); } else nm.append(name);
      if (sub) nm.append(el("small", null, sub));
      li.append(el("span", "rk", `#${rank}`), nm, el("span", "vl", value));
      return li;
    };
    $("lb-volume").replaceChildren(...(b.volume.length ? b.volume.slice(0, 20).map((x) => row(x.rank, `${EMOJI[x.tier] ?? ""} ${x.name}`, [x.txCount ? `${x.txCount.toLocaleString()} txns` : null, x.topChain].filter(Boolean).join(" · "), usd(x.volumeUsd, true), x.profile ? x.name : null)) : [el("li", "empty", "No one yet. Be the first big fish.")]));
    $("lb-refs").replaceChildren(...(b.referrers.length ? b.referrers.slice(0, 20).map((x) => row(x.rank, `${EMOJI[x.tier] ?? ""} ${x.name}`.trim(), null, `${x.referrals} 🔗`, x.profile ? x.name : null)) : [el("li", "empty", "No referrals yet. Share your link.")]));
  } catch {
    $("lb-volume").replaceChildren(el("li", "empty", "Leaderboard unavailable right now."));
    $("lb-refs").replaceChildren();
  }
}
loadBoard();

showWelcome();
decorate();
if (qs.get("address")) {
  const list = qs.get("address").split(",").filter(Boolean).slice(0, MAX_WALLETS);
  $("address").value = list[0] ?? "";
  list.slice(1).forEach((a) => addWalletRow(a));
  if (qs.get("from")) $("from").value = qs.get("from");
  if (qs.get("to")) $("to").value = qs.get("to");
  run(list.join(","), $("from").value, $("to").value);
}

// ---------- Daily streak + question of the day ----------
// A random id for this browser. Streak and XP live on the server under it until there's a profile,
// then they move onto the profile (and show on the profile page).
const VIDK = "os_vid";
let vid = store.get(VIDK);
if (!/^v_[a-f0-9]{16}$/.test(vid ?? "")) {
  vid = `v_${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  store.set(VIDK, vid);
}
let daily = null, qTimer = null, qLive = null, answering = false;
async function dpost(body) {
  const r = await fetch("/api/daily", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ vid, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || "Something went wrong"), { status: r.status });
  return j;
}
const untilReset = (ms) => { const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000); return h ? `${h}h ${m}m` : `${m}m`; };
function drawStreak(s) {
  $("d-count").textContent = s.streak;
  $("d-unit").textContent = s.streak === 1 ? "day" : "days";
  document.querySelector(".d-flame").classList.toggle("off", !s.streak);
  $("d-best").textContent = s.best > s.streak ? `Best: ${s.best}` : "";
  $("d-xp").textContent = `${s.xp.toLocaleString("en-US")} XP`;
  $("d-week").replaceChildren(...[1, 2, 3, 4, 5, 6, 7].map((i) => {
    const li = el("li", [i <= s.weekDone ? "done" : "", !s.claimedToday && i === s.weekDone + 1 ? "today" : "", i === 7 ? "gift" : ""].filter(Boolean).join(" "));
    li.append(`+${i}`, el("small", null, `day ${i}`));
    return li;
  }));
  const b = $("d-claim");
  b.disabled = s.claimedToday;
  b.textContent = s.claimedToday ? `Claimed ✓ · next in ${untilReset(s.resetsInMs)}` : `Claim +${s.nextXp} XP${s.nextBonus ? ` + ${s.nextBonus} bonus 🎁` : ""}`;
  const note = $("d-note");
  note.replaceChildren();
  const p = savedProfile();
  if (daily?.linked && p?.name) {
    note.append("Shown on ");
    const a = el("a", null, "your profile page");
    a.href = pageUrl(p.name);
    note.append(a, ".");
  } else if (s.streak || s.xp) note.append("Saved in this browser only. Get your statement, prove your wallet and pick a name to keep it on your profile.");
  else note.append("Come back every day: day 1 is 1 XP, day 7 is 7 XP plus a 5 XP bonus. Miss a day and it starts again.");
}
function drawQuizIntro(q) {
  const lvl = $("d-lvl");
  const personal = q.personalDay && !!store.get("os_last_share");
  const key = personal ? "personal" : q.level;
  lvl.className = `d-lvl ${key}`;
  lvl.textContent = personal ? "About you" : q.label;
  $("d-blurb").textContent = personal
    ? "Today's question is about your own statement. How well do you know your wallet?"
    : `${q.level === "beginner" ? "A" : "An"} ${q.label.toLowerCase()} crypto question. Get it right for +${q.xp} XP.`;
  $("d-start").textContent = q.started ? "Continue (the timer is running)" : `Start · ${personal ? 15 : q.seconds}s`;
}
function showPane(which) { ["intro", "live", "done"].forEach((k) => ($(`d-${k}`).hidden = k !== which)); }
function optionButtons(container, options, onPick) {
  container.replaceChildren(...options.map((text, i) => {
    const b = el("button");
    b.type = "button";
    b.textContent = `${"ABCD"[i]}.  ${text}`;
    if (onPick) b.onclick = () => onPick(i); else b.disabled = true;
    return b;
  }));
}
function runLive(live) {
  qLive = live;
  showPane("live");
  const lvl = $("d-lvl");
  lvl.className = `d-lvl ${live.level}`;
  lvl.textContent = live.label;
  $("d-q").textContent = live.q;
  optionButtons($("d-opts"), live.options, (i) => submitAnswer(i));
  const ends = Date.now() + live.remainingMs, total = live.seconds * 1000;
  clearInterval(qTimer);
  const tick = () => {
    const left = Math.max(0, ends - Date.now());
    $("d-bar").style.width = `${(left / total) * 100}%`;
    $("d-bar").classList.toggle("low", left < 5000);
    $("d-lvl").textContent = `${live.label} · ${Math.ceil(left / 1000)}s`;
    if (!left) { clearInterval(qTimer); submitAnswer(-1); }
  };
  tick();
  qTimer = setInterval(tick, 200);
}
function showResult(r) {
  clearInterval(qTimer);
  showPane("done");
  $("d-verdict").textContent = r.correct ? `Correct! +${r.gained} XP` : r.late ? "Time's up" : "Not quite";
  $("d-q2").textContent = r.q ?? "";
  optionButtons($("d-opts2"), r.options ?? [], null);
  [...$("d-opts2").children].forEach((b, i) => { if (i === r.answer) b.classList.add("right"); else if (i === r.picked) b.classList.add("wrong"); });
  $("d-why").textContent = r.why ?? "";
  $("d-next").textContent = `New question in ${untilReset(daily?.resetsInMs ?? 0)}.`;
}
async function submitAnswer(i) {
  if (answering) return;
  answering = true;
  [...$("d-opts").children].forEach((b) => (b.disabled = true));
  try {
    const r = await dpost({ action: "answer", choice: i });
    if (r.state) { daily = { ...daily, ...r.state }; drawStreak(daily); }
    showResult(r);
  } catch (e) {
    $("d-blurb").textContent = e.message;
    showPane("intro");
  } finally { answering = false; }
}
$("d-start").addEventListener("click", async () => {
  $("d-start").disabled = true;
  try {
    const r = await dpost({ action: "start", share: store.get("os_last_share") || undefined });
    if (r.done) showResult(r.done); else runLive(r.live);
  } catch (e) {
    $("d-blurb").textContent = e.message;
  } finally { $("d-start").disabled = false; }
});
$("d-claim").addEventListener("click", async () => {
  const btn = $("d-claim");
  btn.disabled = true;
  try {
    const r = await dpost({ action: "claim" });
    daily = { ...daily, ...r };
    drawStreak(daily);
    if (r.gained && typeof burstAt === "function") burstAt(btn, { count: r.gained >= 7 ? 90 : 40 });
  } catch (err) {
    $("d-note").textContent = err.message;
    $("d-claim").disabled = false;
  }
});
async function linkDaily() {
  const p = savedProfile();
  const wallets = (p?.wallets ?? []).filter((a) => proofs[a]);
  if (!p || !wallets.length) return;
  try {
    const r = await dpost({ action: "link", wallets, proofs: Object.fromEntries(wallets.map((a) => [a, proofs[a]])) });
    daily = r;
    drawDaily();
  } catch { /* no profile on the server yet, or proofs expired: keep the browser streak */ }
}
function drawDaily() {
  if (!daily) return;
  drawStreak(daily);
  const q = daily.quiz;
  if (q.done) showResult(q.result);
  else { drawQuizIntro(q); showPane("intro"); }
  $("daily").hidden = false;
}
async function loadDaily() {
  try {
    const r = await fetch(`/api/daily?vid=${vid}`);
    if (!r.ok) return;
    daily = await r.json();
    drawDaily();
    if (!daily.linked) linkDaily();
  } catch { /* the daily box just stays hidden */ }
}
loadDaily();
