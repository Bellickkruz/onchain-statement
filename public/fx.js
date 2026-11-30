// Onchain Statement visual effects: the ocean scene, 3D coins, NFT frames, swimming creatures,
// confetti bursts, the tier reveal, card tilt and count-ups. No libraries: CSS 3D + canvas.
// Respects "reduce motion": everything still shows, nothing flies around.

export const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
// Calm mode: the person's choice (saved), or their device's "reduce motion" setting.
let calm = reduced || (() => { try { return localStorage.getItem("os_calm") === "1"; } catch { return false; } })();
let reading = false;
export const isCalm = () => calm;
export function setCalm(on) {
  calm = !!on || reduced;
  try { localStorage.setItem("os_calm", on ? "1" : "0"); } catch { /* private mode */ }
  document.body.classList.toggle("calm", calm);
}
// While the statement is on screen the ocean slows down and dims, so the numbers are easy to read.
export function setReading(on) {
  reading = !!on;
  document.body.classList.toggle("reading", reading);
}
const TIER_KEYS = ["plankton", "shrimp", "crab", "octopus", "fish", "dolphin", "shark", "whale", "humpback"];
// Water gets deeper with every tier (same colours as the share card).
export const DEPTH = {
  plankton: ["#1fd6c4", "#0a7f9a"], shrimp: ["#17b7d8", "#0a6396"], crab: ["#1597d6", "#0a4c8a"],
  octopus: ["#1a78cc", "#0b367a"], fish: ["#1c5ec0", "#0a2a68"], dolphin: ["#1f44a6", "#0a1d56"],
  shark: ["#1d2c7e", "#070e38"], whale: ["#181d5c", "#04071c"], humpback: ["#130f3a", "#000000"],
};
const DEPTH_M = { plankton: 5, shrimp: 40, crab: 120, octopus: 300, fish: 600, dolphin: 1000, shark: 2000, whale: 4000, humpback: 10994 };

// This year's trending coins (fallback colours; real icons arrive from /api/coins).
const COINS = [
  ["BTC", "#ffc970", "#e07b00"], ["ETH", "#b7c3ff", "#5262d8"], ["SOL", "#8ffcd2", "#9b4dff"], ["HYPE", "#a8f7e4", "#159c84"],
  ["XRP", "#d9dde6", "#3b4252"], ["BNB", "#ffe48a", "#cf9e00"], ["PENGU", "#cdeeff", "#4a8fd6"], ["PUMP", "#b8ffcf", "#21a35a"],
  ["PENGUIN", "#e2e8f0", "#475569"], ["MUMU", "#ffd0a8", "#c2410c"], ["BONK", "#ffc08a", "#e0601d"], ["WIF", "#f4d3b2", "#b5784a"],
  ["PEPE", "#a8ea8a", "#3f9e3a"], ["DOGE", "#ffdc8f", "#c79a3a"], ["TRUMP", "#ffe17a", "#b88a00"], ["FARTCOIN", "#d6f59a", "#7a9e1d"],
  ["SPX", "#ffa3c2", "#c2185b"], ["PIPPIN", "#f5d0fe", "#a21caf"], ["TAO", "#e5e7eb", "#111827"],
];

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
function rng(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

// ---------- Pixel NFT avatars (original, generated) ----------
export function pixelAvatar(seed, size = 12) {
  const r = rng(seed * 7919 + 17);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const hues = [r() * 360, r() * 360];
  g.fillStyle = `hsl(${hues[0]} 70% 72%)`;
  g.fillRect(0, 0, size, size);
  const body = `hsl(${hues[1]} 65% 52%)`, dark = `hsl(${hues[1]} 60% 30%)`;
  for (let y = 2; y < size - 1; y++) {
    for (let x = 0; x < size / 2; x++) {
      const inside = x >= 2 - (y > 8 ? 1 : 0) && (y < 9 || x >= 1);
      if (inside && r() > 0.22) {
        g.fillStyle = r() > 0.85 ? dark : body;
        g.fillRect(x + 1, y, 1, 1);
        g.fillRect(size - 2 - x, y, 1, 1);
      }
    }
  }
  // Eyes, mouth and sometimes a hat.
  g.fillStyle = "#fff";
  g.fillRect(3, 5, 2, 2); g.fillRect(size - 5, 5, 2, 2);
  g.fillStyle = "#0b1020";
  g.fillRect(4, 6, 1, 1); g.fillRect(size - 4, 6, 1, 1);
  g.fillRect(5, 9, size - 10, 1);
  if (r() > 0.5) {
    g.fillStyle = ["#d4ff3a", "#ff4f8b", "#ffd84a", "#5ff2ff"][Math.floor(r() * 4)];
    g.fillRect(3, 1, size - 6, 2);
  }
  return c;
}

// ---------- 3D coin ----------
function coin3d([ticker, light, dark], size) {
  const wrap = el("div", "coin3d");
  wrap.dataset.symbol = ticker;
  wrap.style.setProperty("--s", `${size}px`);
  wrap.style.setProperty("--c1", light);
  wrap.style.setProperty("--c2", dark);
  // Thickness: a few stacked rims behind the faces.
  for (let i = 1; i <= 6; i++) {
    const rim = el("i", "rim");
    rim.style.transform = `translateZ(${-i * 1.2}px)`;
    wrap.append(rim);
  }
  const front = el("b", "face front", ticker), back = el("b", "face back", ticker);
  if (ticker.length > 5) front.classList.add("long"), back.classList.add("long");
  wrap.append(front, back);
  return wrap;
}

// ---------- The ocean scene behind the whole site ----------
let oceanEl = null;
// After the reveal, the whole site takes on the colour of your tier's water.
export function setDepth(key) {
  if (!oceanEl || !DEPTH[key]) return;
  const [top, bottom] = DEPTH[key];
  oceanEl.style.background = `radial-gradient(1200px 700px at 70% -10%, ${top} 0%, transparent 62%), linear-gradient(180deg, ${top} 0%, ${bottom} 60%, #02040f 100%)`;
}
export function startScene(root = document.body) {
  const ocean = el("div", "ocean");
  ocean.setAttribute("aria-hidden", "true");
  const rays = el("div", "rays");
  for (let i = 0; i < 5; i++) rays.append(el("span"));
  const bubbles = document.createElement("canvas");
  bubbles.className = "bubbles-canvas";
  const far = el("div", "layer far"), mid = el("div", "layer mid"), near = el("div", "layer near");
  ocean.append(rays, far, bubbles, mid, near);
  root.prepend(ocean);
  oceanEl = ocean;

  const r = rng(2026);
  const W = () => innerWidth;
  const small = W() < 700;
  // On wide screens keep floaters to the sides so the headline and form stay clear.
  const xPos = () => (W() >= 900 ? (r() < 0.5 ? 1 + r() * 19 : 80 + r() * 16) : 4 + r() * 90);
  // Coins
  const coinCount = small ? 7 : 12;
  for (let i = 0; i < coinCount; i++) {
    const c = COINS[i % COINS.length];
    const depth = r();
    const size = 46 + depth * 54;
    const f = el("div", "floater");
    f.style.left = `${xPos()}%`;
    f.style.top = `${6 + r() * 82}%`;
    f.style.setProperty("--dur", `${15 + r() * 12}s`);
    f.style.setProperty("--delay", `${-r() * 14}s`);
    f.style.setProperty("--spin", `${10 + r() * 8}s`);
    f.style.opacity = String(0.35 + depth * 0.55);
    f.append(coin3d(c, size));
    (depth > 0.66 ? near : depth > 0.33 ? mid : far).append(f);
  }
  // NFT frames
  const nftCount = small ? 2 : 3;
  for (let i = 0; i < nftCount; i++) {
    const f = el("div", "floater");
    f.style.left = `${xPos()}%`;
    f.style.top = `${10 + r() * 76}%`;
    f.style.setProperty("--dur", `${18 + r() * 10}s`);
    f.style.setProperty("--delay", `${-r() * 10}s`);
    f.style.opacity = "0.75";
    const card = el("div", "nft3d");
    card.style.setProperty("--sway", `${7 + r() * 5}s`);
    card.append(pixelAvatar(i + 3));
    card.append(el("span", null, `#${Math.floor(1000 + r() * 8999)}`));
    f.append(card);
    (i % 2 ? mid : far).append(f);
  }
  // Swimming creatures
  const swimmers = small ? ["fish", "whale"] : ["shrimp", "fish", "dolphin", "whale", "shark"];
  swimmers.forEach((k, i) => {
    const s = el("div", "swimmer");
    const left = i % 2 === 1;
    s.classList.toggle("left", left);
    s.style.top = `${12 + ((i * 37) % 76)}%`;
    s.style.setProperty("--swim", `${45 + r() * 35}s`);
    s.style.setProperty("--delay", `${-r() * 40}s`);
    s.style.setProperty("--w", `${k === "whale" || k === "shark" ? 170 : k === "shrimp" || k === "crab" ? 90 : 120}px`);
    const img = el("img");
    img.src = `/creatures/${k}.svg`;
    img.alt = "";
    s.append(img);
    (i % 3 === 0 ? near : mid).append(s);
  });

  // Swap tickers for the coins' official icons (from CoinGecko via our server). If that fails, tickers stay.
  let icons = new Map();
  const dress = (c) => {
    const info = icons.get(c.dataset.symbol);
    c.classList.remove("has-logo");
    c.querySelectorAll(".face img").forEach((i) => i.remove());
    c.querySelectorAll(".face").forEach((f) => (f.lastChild.textContent = c.dataset.symbol));
    if (!info) return;
    const probe = new Image();
    probe.referrerPolicy = "no-referrer";
    probe.onload = () => {
      if (c.dataset.symbol !== info.symbol) return;
      c.classList.add("has-logo");
      c.querySelectorAll(".face").forEach((f) => {
        const img = el("img");
        img.src = info.image;
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        f.prepend(img);
      });
      c.title = `${info.name}: ${info.why}`;
    };
    probe.src = info.image;
  };
  fetch("/api/coins").then((r) => r.json()).then((list) => {
    icons = new Map((Array.isArray(list) ? list : []).filter((c) => c.image).map((c) => [c.symbol, c]));
    ocean.querySelectorAll(".coin3d").forEach(dress);
  }).catch(() => {});
  // Only a dozen coins at once; every few seconds one quietly swaps for another, so the whole 2026 lineup shows up.
  let nextCoin = coinCount;
  setInterval(() => {
    if (calm || reading || document.hidden) return;
    const shown = [...ocean.querySelectorAll(".coin3d")];
    const c = shown[Math.floor(Math.random() * shown.length)];
    const [ticker, light, dark] = COINS[nextCoin++ % COINS.length];
    if (shown.some((x) => x.dataset.symbol === ticker)) return;
    const f = c.parentElement;
    f.classList.add("swap");
    setTimeout(() => {
      c.dataset.symbol = ticker;
      c.style.setProperty("--c1", light);
      c.style.setProperty("--c2", dark);
      c.querySelectorAll(".face").forEach((face) => face.classList.toggle("long", ticker.length > 5));
      dress(c);
      f.classList.remove("swap");
    }, 700);
  }, 6000);

  // Bubbles canvas
  const g = bubbles.getContext("2d");
  const dpr = Math.min(2, devicePixelRatio || 1);
  const B = [];
  const fit = () => {
    bubbles.width = innerWidth * dpr;
    bubbles.height = innerHeight * dpr;
  };
  fit();
  addEventListener("resize", fit);
  const spawn = (x, y, burst = false) => B.push({
    x: x ?? Math.random() * innerWidth, y: y ?? innerHeight + 20,
    r: burst ? 2 + Math.random() * 7 : 2 + Math.random() * 9, vy: 0.3 + Math.random() * 1.1, ph: Math.random() * 6.28,
    z: Math.random(), life: burst ? 1 : 2,
  });
  for (let i = 0; i < (small ? 26 : 55); i++) spawn(null, Math.random() * innerHeight);
  let mx = 0, my = 0;
  addEventListener("pointermove", (e) => {
    mx = e.clientX / innerWidth - 0.5;
    my = e.clientY / innerHeight - 0.5;
    ocean.style.setProperty("--mx", mx.toFixed(3));
    ocean.style.setProperty("--my", my.toFixed(3));
  }, { passive: true });
  // Tap the water for a little bubble pop.
  addEventListener("pointerdown", (e) => {
    if (e.target.closest("button, a, input, .paper, .board-card, .share-zone, .form, #reveal")) return;
    for (let i = 0; i < 14; i++) spawn(e.clientX + (Math.random() - 0.5) * 30, e.clientY + (Math.random() - 0.5) * 30, true);
  });
  document.body.classList.toggle("calm", calm);
  const tick = (t) => {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = B.length - 1; i >= 0; i--) {
      const b = B[i];
      b.y -= b.vy * (0.6 + b.z) * (calm ? 0 : reading ? 0.2 : 1);
      const x = b.x + Math.sin(t / 900 + b.ph) * 6 - mx * 30 * b.z;
      if (b.y < -30) { if (b.life === 1) { B.splice(i, 1); continue; } b.y = innerHeight + 20; b.x = Math.random() * innerWidth; }
      g.beginPath();
      g.arc(x, b.y - my * 20 * b.z, b.r, 0, 6.283);
      g.strokeStyle = `rgba(255,255,255,${0.18 + b.z * 0.35})`;
      g.lineWidth = 1.5;
      g.stroke();
      g.beginPath();
      g.arc(x - b.r * 0.35, b.y - my * 20 * b.z - b.r * 0.35, b.r * 0.25, 0, 6.283);
      g.fillStyle = `rgba(255,255,255,${0.25 + b.z * 0.4})`;
      g.fill();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ---------- Confetti / celebration bursts ----------
let confetti, cg, parts = [], running = false;
function ensureConfetti() {
  if (confetti) return;
  confetti = document.createElement("canvas");
  confetti.className = "confetti-canvas";
  document.body.prepend(confetti);
  cg = confetti.getContext("2d");
  const fit = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    confetti.width = innerWidth * dpr;
    confetti.height = innerHeight * dpr;
    cg.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  fit();
  addEventListener("resize", fit);
}
const PALETTE = ["#d4ff3a", "#5ff2ff", "#ff4f8b", "#ffd84a", "#ffffff", "#b06cff", "#7dff8a"];
const COIN_TICKS = ["$", "Ξ", "₿", "◎"];

export function burst(x = innerWidth / 2, y = innerHeight / 2, { count = 110, power = 13, colors = PALETTE } = {}) {
  if (calm) count = Math.min(count, 24);
  ensureConfetti();
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, v = (0.35 + Math.random()) * power;
    const kind = Math.random();
    parts.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.35, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
      size: 5 + Math.random() * 8, color: colors[Math.floor(Math.random() * colors.length)], life: 1,
      type: kind < 0.45 ? "rect" : kind < 0.65 ? "coin" : kind < 0.85 ? "bubble" : "star",
      tick: COIN_TICKS[Math.floor(Math.random() * COIN_TICKS.length)],
    });
  }
  if (!running) {
    running = true;
    requestAnimationFrame(stepConfetti);
  }
}
function stepConfetti() {
  cg.clearRect(0, 0, innerWidth, innerHeight);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.vy += p.type === "bubble" ? -0.05 : 0.32;
    p.vx *= 0.985; p.vy *= 0.985;
    p.x += p.vx; p.y += p.vy; p.rot += p.vr;
    p.life -= 0.006;
    if (p.life <= 0 || p.y > innerHeight + 40 || p.y < -60) { parts.splice(i, 1); continue; }
    cg.save();
    cg.globalAlpha = Math.min(1, p.life * 2);
    cg.translate(p.x, p.y);
    cg.rotate(p.rot);
    if (p.type === "rect") {
      cg.fillStyle = p.color;
      cg.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
    } else if (p.type === "coin") {
      cg.scale(Math.abs(Math.cos(p.rot * 2)) * 0.8 + 0.2, 1);
      cg.beginPath(); cg.arc(0, 0, p.size, 0, 6.283); cg.fillStyle = "#ffd84a"; cg.fill();
      cg.lineWidth = 2; cg.strokeStyle = "#c79a00"; cg.stroke();
      cg.fillStyle = "#7a5a00"; cg.font = `bold ${p.size}px sans-serif`; cg.textAlign = "center"; cg.textBaseline = "middle";
      cg.fillText(p.tick, 0, 1);
    } else if (p.type === "bubble") {
      cg.beginPath(); cg.arc(0, 0, p.size * 0.8, 0, 6.283); cg.strokeStyle = "rgba(255,255,255,.8)"; cg.lineWidth = 1.5; cg.stroke();
    } else {
      cg.fillStyle = p.color;
      cg.beginPath();
      for (let k = 0; k < 10; k++) {
        const rr = k % 2 ? p.size * 0.4 : p.size;
        cg.lineTo(Math.cos((k * Math.PI) / 5) * rr, Math.sin((k * Math.PI) / 5) * rr);
      }
      cg.fill();
    }
    cg.restore();
  }
  if (parts.length) requestAnimationFrame(stepConfetti);
  else { running = false; cg.clearRect(0, 0, innerWidth, innerHeight); }
}
export function burstAt(target, opts) {
  const r = target.getBoundingClientRect();
  burst(r.left + r.width / 2, r.top + r.height / 2, opts);
}

// ---------- The tier reveal ----------
// Dives down a depth meter (deeper for bigger tiers), then the creature bursts in.
export function reveal({ key, name, line, level, of, emoji, multi }) {
  return new Promise((resolve) => {
    document.getElementById("reveal")?.remove();
    const [top, bottom] = DEPTH[key] ?? DEPTH.plankton;
    const ov = el("div", "reveal");
    ov.id = "reveal";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-label", `You're a ${name}`);
    ov.style.background = `radial-gradient(900px 600px at 50% 40%, ${top} 0%, ${bottom} 75%)`;
    const meter = el("div", "depth-meter");
    const gauge = el("div", "gauge");
    const fill = el("i");
    gauge.append(fill);
    const depthTxt = el("b", "depth-num", "0 m");
    meter.append(el("span", "depth-label", "DIVING"), gauge, depthTxt);
    const stage = el("div", "reveal-stage");
    const img = el("img", "reveal-creature");
    img.src = `/creatures/${key}.svg`;
    img.alt = name;
    const kicker = el("p", "reveal-kicker", multi ? `Across ${multi} wallets, you're a` : "You're a");
    const title = el("h2", "reveal-title", name);
    const tag = el("p", "reveal-line", line);
    const lvl = el("p", "reveal-level", `Level ${level} of ${of}`);
    const go = el("button", "btn btn-lime reveal-go", "See my statement →");
    stage.append(img, kicker, title, tag, lvl, go);
    // While diving: bubbles rush up, and every tier shallower than yours floats past.
    const rush = el("div", "rush");
    for (let i = 0; i < 28; i++) {
      const b = el("i");
      b.style.left = `${Math.random() * 100}%`;
      b.style.setProperty("--d", `${0.8 + Math.random() * 1.6}s`);
      b.style.setProperty("--dl", `${-Math.random() * 2}s`);
      b.style.setProperty("--sz", `${4 + Math.random() * 16}px`);
      rush.append(b);
    }
    const passing = TIER_KEYS.slice(0, Math.max(0, level - 1));
    passing.forEach((k, i) => {
      const p = el("img", "passer");
      p.src = `/creatures/${k}.svg`;
      p.alt = "";
      p.style.left = `${15 + ((i * 29) % 70)}%`;
      p.style.animationDelay = `${(i * (900 + level * 160)) / Math.max(1, passing.length) / 1000}s`;
      rush.append(p);
    });
    ov.append(rush, meter, stage);
    document.body.append(ov);
    // Confetti goes behind the words, never over them.
    ensureConfetti();
    confetti.classList.add("in-reveal");
    ov.insertBefore(confetti, stage);
    document.body.classList.add("revealing");

    const target = DEPTH_M[key] ?? 100;
    const close = () => {
      ov.classList.add("out");
      document.body.classList.remove("revealing");
      confetti.classList.remove("in-reveal");
      document.body.prepend(confetti);
      setTimeout(() => ov.remove(), 450);
      removeEventListener("keydown", onKey);
      resolve();
    };
    const onKey = (e) => { if (e.key === "Escape" || e.key === "Enter") close(); };
    addEventListener("keydown", onKey);
    go.onclick = close;
    img.onclick = () => burstAt(img, { count: 70 });

    if (calm) {
      depthTxt.textContent = `${target.toLocaleString()} m`;
      fill.style.height = "100%";
      ov.classList.add("show");
      setDepth(key);
      return;
    }
    const dive = 900 + level * 160;
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dive);
      const e = 1 - Math.pow(1 - k, 3);
      depthTxt.textContent = `${Math.round(target * e).toLocaleString()} m`;
      fill.style.height = `${e * 100}%`;
      if (k < 1) return requestAnimationFrame(step);
      ov.classList.add("show");
      setDepth(key);
      setTimeout(() => {
        burstAt(img, { count: 120 + level * 15, power: 12 + level });
        setTimeout(() => burst(innerWidth * 0.2, innerHeight * 0.35, { count: 60 }), 260);
        setTimeout(() => burst(innerWidth * 0.8, innerHeight * 0.35, { count: 60 }), 420);
      }, 260);
    };
    requestAnimationFrame(step);
  });
}

// ---------- Small touches ----------
export function tilt(node, max = 9) {
  if (!node) return;
  node.classList.add("tilt");
  node.addEventListener("pointermove", (e) => {
    if (calm) return;
    const r = node.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    node.style.setProperty("--rx", `${(-y * max).toFixed(2)}deg`);
    node.style.setProperty("--ry", `${(x * max).toFixed(2)}deg`);
    node.style.setProperty("--gx", `${((x + 0.5) * 100).toFixed(1)}%`);
    node.style.setProperty("--gy", `${((y + 0.5) * 100).toFixed(1)}%`);
  });
  node.addEventListener("pointerleave", () => {
    node.style.setProperty("--rx", "0deg");
    node.style.setProperty("--ry", "0deg");
  });
}

export function countUp(node, value, format, ms = 1400) {
  if (!node) return;
  if (calm || !Number.isFinite(value)) { node.textContent = format(value); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    node.textContent = format(value * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export { TIER_KEYS };
