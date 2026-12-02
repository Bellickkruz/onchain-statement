// Local server only: `npm start`, then open http://localhost:3000. On Vercel, public/ is served directly and api/ runs as functions.
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";

// Load keys from a local .env file if there is one (ANKR_API_KEY, ETHERSCAN_API_KEY, SHARE_SECRET…).
if (existsSync(new URL("./.env", import.meta.url))) {
  for (const line of readFileSync(new URL("./.env", import.meta.url), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import statement from "./api/statement.js";
import card from "./api/card.js";
import share from "./api/share.js";
import board from "./api/leaderboard.js";
import joinApi from "./api/join.js";
import coins from "./api/coins.js";
import verifyApi from "./api/verify.js";
import profileApi from "./api/profile.js";
import userPage from "./api/user.js";
import statsApi from "./api/stats.js";
import dailyApi from "./api/daily.js";

const PUBLIC = fileURLToPath(new URL("./public/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ttf": "font/ttf", ".txt": "text/plain", ".webp": "image/webp", ".jpg": "image/jpeg" };

export function startServer(port = Number(process.env.PORT ?? 3000)) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (url.pathname === "/api/statement") return await statement(req, res);
      if (url.pathname === "/api/card") return await card(req, res);
      if (url.pathname === "/api/leaderboard") return await board(req, res);
      if (url.pathname === "/api/join") return await joinApi(req, res);
      if (url.pathname === "/api/coins") return await coins(req, res);
      if (url.pathname === "/api/verify") return await verifyApi(req, res);
      if (url.pathname === "/api/profile") return await profileApi(req, res);
      if (url.pathname === "/api/stats") return await statsApi(req, res);
      if (url.pathname === "/api/daily") return await dailyApi(req, res);
      if (url.pathname.startsWith("/s/") || url.pathname === "/api/share") return share(req, res);
      if (url.pathname.startsWith("/u/") || url.pathname === "/api/user") return await userPage(req, res);
      const rel = url.pathname === "/" ? "index.html" : normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "");
      const file = join(PUBLIC, rel);
      if (!file.startsWith(PUBLIC)) throw Object.assign(new Error("Forbidden"), { status: 403 });
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch (e) {
      if (!res.headersSent) res.writeHead(e.code === "ENOENT" ? 404 : e.status ?? 500, { "content-type": "text/plain" });
      res.end(e.code === "ENOENT" ? "Not found" : "Error");
    }
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await startServer();
  console.log(`Onchain Statement running at http://localhost:${server.address().port}`);
}
