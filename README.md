# Onchain Statement

An account statement for any EVM wallet. Paste an address and get:

- Money in, money out, net flow, total volume, gas paid, current balance
- Who sent you the most, who you sent the most to (with ENS and app names)
- Chains you used and the **top protocols** you used (Uniswap, Aave, Across, LI.FI, Hyperliquid…)
- Where your money sits now: **by protocol** (Aave, Lido, Morpho, Aerodrome, Hyperliquid…), by chain and by token
- **Hyperliquid trading**: volume, trades, fees, realized PnL, win rate, biggest trade, most-traded coins
- **Memecoins & small tokens** (including Telegram bot trades: Banana Gun, Maestro, Sigma…): tokens without a price feed are valued from the trade itself, with bought/sold/net per coin, wins and losses, best and worst play
- **NFT gallery**: pictures of the NFTs the wallet holds now (OpenSea's images with a key, Blockscout otherwise), floor price on each, tap to open on OpenSea
- **NFTs**: bought, sold and minted (valued from the payment in the same transaction), profit/loss per collection, best flip, NFTs held now. Spam NFT airdrops are ignored.
- Month-by-month in/out chart, highlights, and a full transaction ledger
- An ocean **tier** by volume: Plankton → Shrimp → Crab → Octopus → Fish → Dolphin → Shark → Whale → Humpback
- Fun **badges**: OG, Diamond Hands, Chain Hopper, Stablecoin Stacker, Degen, Gas Guzzler, Big Spender, L2 Native, Daily Grinder, Fresh Wallet, Perp Degen, Profit Printer, Stock Hodler, Memecoin Degen, 10x Hunter, Bag Holder, Bot Trader, Collector, Flipper, Minter, Diamond JPEG Hands
- A shareable **card** (1200×630) and a **Share on X** button whose link shows the card in the tweet
- **Referral links**: every share link credits the sharer; each new real wallet counts once
- **2026 leaderboard**: Biggest Fish (by volume, incl. Hyperliquid trading) and Top Referrers

- **Combine up to 5 wallets** (main + bot wallets + old wallets) into one statement. Transfers between your own wallets don't count as money in or out, and a transaction two of your wallets share is counted once. ENS names work too.

- **Underwater 3D look**: an animated ocean with spinning 3D coins showing the official icons (from CoinGecko) of 2026's most traded and most talked-about coins: BTC, ETH, SOL, HYPE, XRP, BNB, PENGU, PUMP, PENGUIN, MUMU, BONK, WIF, PEPE, DOGE, TRUMP, FARTCOIN, SPX, PIPPIN, TAO (edit `core/trending.mjs` to change them), floating pixel-art NFT frames and swimming sea creatures that react to your mouse; a "dive" reveal of your tier with confetti, coin and bubble bursts; a tilting card; tap your creature (or the water) for more bubbles. Motion is kept for the homepage and the reveal: 12 coins at a time, slowly rotating through the full lineup. While someone reads their statement the ocean slows, dims and blurs so the numbers stand out. A **Calm mode** button (bottom right) freezes everything and is remembered in that browser; it's on automatically for people who turn on "reduce motion".

Read-only: it never connects to a wallet.

## Chains

| Chain | Data source | Key needed |
| --- | --- | --- |
| Ethereum, Base, Arbitrum, Optimism, Polygon, Robinhood Chain | Blockscout | Yes on a server (free at dev.blockscout.com, `BLOCKSCOUT_API_KEY`) |
| Solana | Helius (parsed history, holdings, token names) | Yes, free at dashboard.helius.dev (`HELIUS_API_KEY`) |
| Hyperliquid (trading, deposits, balances) | Hyperliquid public API | No |
| BNB Chain | Ankr Advanced API | `ANKR_API_KEY` (free at ankr.com/rpc) |
| HyperEVM | Etherscan V2 | `ETHERSCAN_API_KEY` (free at etherscan.io) |
| NFT floor prices (values NFTs you hold) | OpenSea | `OPENSEA_API_KEY` (free, instant: see below) |

Chains whose key is missing are simply switched off, and the statement says so.

## Run it on your Mac

You need Node 20 or newer.

```bash
cd onchain-statement
npm install      # installs sharp, used to draw the card
npm start        # then open http://localhost:3000
npm test         # offline tests
```

Type `demo` in the box (or click "Try the demo wallet") to see a made-up wallet.

## Put it online (Vercel, free)

1. Push this folder to a GitHub repo.
2. On vercel.com: **Add New → Project**, import the repo, keep the defaults, deploy.
3. Add a free database for the leaderboard and referrals: in the project, **Storage → Marketplace → Upstash (Redis)**, create a free database and connect it. Vercel adds its keys for you.
4. In **Settings → Environment Variables**, add:
   - `SHARE_SECRET`: any long random string (it signs share links so nobody can fake a card or a leaderboard volume)
   - `SITE_URL`: your site address, e.g. `https://onchainstatement.vercel.app`
   - `ANKR_API_KEY`: switches on BNB Chain
   - `ETHERSCAN_API_KEY`: switches on HyperEVM (optional)
   - `OPENSEA_API_KEY`: values the NFTs people hold at their collection's floor price, and gives the NFT gallery sharper images
   - `COINGECKO_API_KEY` (optional): a free CoinGecko demo key, only if the coin icons get rate-limited
5. Redeploy. Share links (`/s/…`) now show the card on X.

**Getting an OpenSea key:** in Terminal run `curl -X POST https://api.opensea.io/api/v2/auth/keys` and copy the key it prints, or create one in OpenSea's developer portal.

On your Mac, put the same keys in a `.env` file in this folder (`ANKR_API_KEY=...`, one per line). The leaderboard then saves to `.data/store.json`.

### Leaderboard rules

- To join the Biggest Fish board you prove you own every wallet in the statement, without connecting it: send an exact tiny amount (e.g. `0.00004217 ETH`) from the wallet **to itself** on Base, Arbitrum, Optimism, Polygon, BNB Chain, Robinhood Chain or Ethereum. Only the owner can send from a wallet. The amount comes back to you; you pay only gas. The proof is kept in your browser, so each wallet is proven once.
- The volume comes from a signed statement, so it can't be faked.
- Soft profiles: once your wallets are proven you can pick a display name (unique, 3–20 characters, no brand or staff names). The board and your shared card show it instead of your address. Profiles are versioned JSON, so new fields can be added later without touching existing ones.
- One person, one entry: each wallet sits in only one entry. Adding wallets later replaces your old entry; checking one wallet alone never shrinks a bigger combined entry.
- Only full-year statements for the current year can join. The demo wallet can't.
- A referral counts when a new wallet (at least $100 volume and 3 transactions) checks its statement through someone's link. Each wallet counts once, each visitor once per referrer, and one network at most 15 times a day.

The card preview only appears on X once the site is public. On localhost the Share button still works but X can't fetch the image.

## How the numbers are worked out

- Solana: amounts come from each transaction's balance changes for your wallet (wrapped SOL counts as SOL; token-account rent isn't spending). Swaps are credited to the app Helius names (Jupiter, Raydium, Pump.fun, …). Up to 2,000 transactions per wallet are read. Solana NFTs aren't covered yet.
- Backups when Blockscout runs out of daily credits: Etherscan V2 (free `ETHERSCAN_API_KEY`), then Routescan (free, no key; Ethereum), then Ankr (Ethereum, Arbitrum, Optimism). A chain that ran dry skips Blockscout for 15 minutes.
- History comes from Blockscout (normal transactions, internal transactions and token transfers). Hosted servers need a free `BLOCKSCOUT_API_KEY` from dev.blockscout.com; without one Blockscout refuses most server requests. Calls are paced to its 5 per second limit.
- Every transfer is valued in USD at that token's price **on the day it moved** (DefiLlama).
- Tokens with no price feed (most memecoins) are valued from the trade itself: if you paid 0.5 ETH and got 40M of a token back in the same transaction, those tokens were worth 0.5 ETH. Later transfers of that token use the nearest trade price.
- Tokens nobody paid for (airdrops), or with links and bait in their names, are treated as scams and left out of every total.
- NFTs take their value from the payment in the same transaction. With an OpenSea key, NFTs you still hold are valued at their collection's floor price and included in your current balance (top 25 collections per statement).
- A swap counts twice: what you sold as money out and what you got as money in.
- Gas on L2s leaves out the small Ethereum data fee, so it's slightly under the real figure.
- Very active wallets are capped at the most recent 8,000 entries per list per chain; the statement says so when that happens.

## Files

- `core/fetch.mjs`: Blockscout, Etherscan V2, Ankr and DefiLlama calls
- `core/hyperliquid.mjs`: Hyperliquid trading, deposits and balances
- `core/protocols.mjs`: recognises protocols from tokens and contract names
- `core/board.mjs`, `core/store.mjs`: leaderboard and referrals (Upstash Redis, or a local file)
- `core/statement.mjs`: turns history into the statement
- `core/tiers.mjs`: tiers and badges
- `core/card.mjs`, `core/creatures.mjs`: the share card and its nine sea creatures
- `core/share.mjs`: signed share links
- `core/demo.mjs`: the demo wallet
- `api/`: endpoints (`/api/statement`, `/api/card`, `/s/<token>`, `/api/leaderboard`, `/api/join`)
- `public/`: the page (`main.js` runs the page, `fx.js` holds the ocean scene, reveal and celebrations; `creatures/` the nine tier creatures, made by `node scripts/build-assets.mjs`)
- `dev-server.mjs`: local server for your Mac (Vercel doesn't use it; it serves `public/` and runs `api/` as functions)

Fonts: Poppins and Archivo Black, both under the SIL Open Font License (see `public/fonts`).
