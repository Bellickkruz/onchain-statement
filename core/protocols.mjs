// Recognises DeFi protocols from token names (receipt tokens a wallet holds)
// and from contract names (apps a wallet interacted with). Keyword rules, checked in order.

// Receipt / position tokens: holding one means money is parked in that protocol.
const TOKEN_RULES = [
  [/\baave\b/i, "Aave"],
  [/\bcompound\b/i, "Compound"],
  [/^c[A-Z]{3,}v3$/, "Compound"],
  [/^(st|wst)eth$|\blido\b/i, "Lido"],
  [/^reth$|rocket pool/i, "Rocket Pool"],
  [/^cbeth$|coinbase wrapped staked/i, "Coinbase Staking"],
  [/^(e|we)eth$|ether\.fi/i, "ether.fi"],
  [/^susde$|ethena/i, "Ethena"],
  [/^s(dai|usds)$|savings (dai|usds)/i, "Sky Savings"],
  [/morpho|steakhouse|gauntlet|\bre7\b/i, "Morpho"],
  [/moonwell/i, "Moonwell"],
  [/aerodrome|^(v|s)amm-|^cl\d+-/i, "Aerodrome"],
  [/velodrome/i, "Velodrome"],
  [/uniswap/i, "Uniswap"],
  [/\bcurve\b|crv.*lp|-f$/i, "Curve"],
  [/balancer|^b-|^bpt/i, "Balancer"],
  [/^(pt|yt|sy)-|pendle/i, "Pendle"],
  [/yearn|yvault/i, "Yearn"],
  [/^yv[A-Z]/, "Yearn"],
  [/\bgmx\b|^glp$|^gm:/i, "GMX"],
  [/beefy/i, "Beefy"],
  [/^moo[A-Z][a-z]/, "Beefy"],
  [/convex/i, "Convex"],
  [/stargate|^s\*/i, "Stargate"],
  [/\bfluid\b|^f(usdc|usdt|weth|wsteth)$/i, "Fluid"],
  [/\bspark\b/i, "Spark"],
  [/^sp[A-Z]{3,}$/, "Spark"],
  [/\beuler\b/i, "Euler"],
  [/\bsilo\b/i, "Silo"],
  [/\bseamless\b/i, "Seamless"],
  [/extra ?finance/i, "Extra Finance"],
  // Solana liquid staking and receipts
  [/^msol$|marinade/i, "Marinade"],
  [/^jitosol$/i, "Jito"],
  [/^jupsol$/i, "Jupiter"],
  [/^bsol$|blazestake/i, "BlazeStake"],
  [/^inf$|sanctum/i, "Sanctum"],
  [/^k[A-Z]|kamino/, "Kamino"],
];

// Contract names (verified name, proxy implementation, explorer tags) of apps people use.
const CONTRACT_RULES = [
  [/uniswap|universalrouter|swaprouter|nonfungiblepositionmanager|permit2|poolmanager|v4router/i, "Uniswap"],
  [/aave|poolinstance|wrappedtokengateway/i, "Aave"],
  [/compound|comet/i, "Compound"],
  [/aggregationrouter|1inch/i, "1inch"],
  [/gpv2settlement|cow ?swap|cowprotocol/i, "CoW Swap"],
  [/seaport|opensea/i, "OpenSea"],
  [/spokepool|across/i, "Across"],
  [/lifidiamond|li\.?fi/i, "LI.FI"],
  [/relay(receiver|router|depository)?\b|relay\.link/i, "Relay"],
  [/registrarcontroller|ens(registry|resolver)?\b|publicresolver/i, "ENS"],
  [/gnosissafe|\bsafe(proxy|l2)?\b/i, "Safe"],
  [/(l1|l2)(standard|erc20)?bridge|optimismportal|gatewayrouter|\binbox\b|rootchainmanager|bridge ?proxy/i, "Official bridge"],
  [/\bzora/i, "Zora"],
  [/augustus|paraswap/i, "ParaSwap"],
  [/odos/i, "Odos"],
  [/kyber|metaaggregationrouter/i, "KyberSwap"],
  [/zeroex|exchangeproxy|\bsettler\b|\b0x\b/i, "0x"],
  [/ctfexchange|polymarket|negrisk/i, "Polymarket"],
  [/morpho/i, "Morpho"],
  [/moonwell|mtoken/i, "Moonwell"],
  [/aerodrome/i, "Aerodrome"],
  [/velodrome/i, "Velodrome"],
  [/lido|wsteth|steth/i, "Lido"],
  [/pendle/i, "Pendle"],
  [/curve|stableswap|tricrypto/i, "Curve"],
  [/balancer|\bvault\b.*balancer/i, "Balancer"],
  [/stargate/i, "Stargate"],
  [/\bhop\b/i, "Hop"],
  [/gmx|exchangerouter/i, "GMX"],
  [/sushi/i, "SushiSwap"],
  [/pancake/i, "PancakeSwap"],
  [/camelot/i, "Camelot"],
  [/farcaster|idregistry|keygateway/i, "Farcaster"],
  [/blur/i, "Blur"],
  [/hyperliquid/i, "Hyperliquid"],
  [/wormhole/i, "Wormhole"],
  [/layerzero|endpointv2/i, "LayerZero"],
  [/eigen|strategymanager|delegationmanager/i, "EigenLayer"],
  [/ether\.?fi|liquiditypool.*eeth/i, "ether.fi"],
  [/rocket/i, "Rocket Pool"],
  [/weth9|wrapped ether/i, "WETH"],
  // Solana apps (names come from Helius's transaction "source")
  [/jupiter/i, "Jupiter"],
  [/raydium/i, "Raydium"],
  [/\borca\b/i, "Orca"],
  [/meteora/i, "Meteora"],
  [/pump\.?fun/i, "Pump.fun"],
  [/pumpswap/i, "PumpSwap"],
  [/moonshot/i, "Moonshot"],
  [/tensor/i, "Tensor"],
  [/marinade/i, "Marinade"],
  [/\bjito\b/i, "Jito"],
  [/kamino/i, "Kamino"],
  [/\bdrift\b/i, "Drift"],
  [/marginfi/i, "marginfi"],
  [/sanctum/i, "Sanctum"],
  [/wormhole/i, "Wormhole"],
  [/debridge/i, "deBridge"],
  [/\bmayan\b/i, "Mayan"],
  [/okx dex/i, "OKX DEX"],
  [/letsbonk|bonkswap/i, "LetsBonk"],
  // Telegram / trading bots
  [/banana ?gun|bananagun/i, "Banana Gun"],
  [/maestro/i, "Maestro"],
  [/sigma ?(bot|router)?\b/i, "Sigma"],
  [/unibot/i, "Unibot"],
  [/gmgn/i, "GMGN"],
  [/photon/i, "Photon"],
  [/bullx/i, "BullX"],
  [/axiom/i, "Axiom"],
  [/bonkbot/i, "BonkBot"],
  [/trojan/i, "Trojan"],
  [/padre/i, "Padre"],
  // NFT marketplaces
  [/magic ?eden|\bme ?router/i, "Magic Eden"],
  [/looksrare/i, "LooksRare"],
  [/x2y2/i, "X2Y2"],
  [/reservoir|\brouterv6\b/i, "Reservoir"],
  [/sudoswap|lssvm/i, "sudoswap"],
];

export const BOTS = new Set(["Banana Gun", "Maestro", "Sigma", "Unibot", "GMGN", "Photon", "BullX", "Axiom", "BonkBot", "Trojan", "Padre"]);

const match = (rules, text) => {
  for (const [re, name] of rules) if (re.test(text)) return name;
  return null;
};

export const protocolForToken = (symbol, name) => match(TOKEN_RULES, `${symbol ?? ""}`) ?? match(TOKEN_RULES, `${name ?? ""}`);

// `info` = { name, implementations: [names], tags: [names] } from the explorer.
export function protocolForContract(info) {
  if (!info) return null;
  for (const t of info.tags ?? []) {
    const p = match(CONTRACT_RULES, t);
    if (p) return p;
  }
  return match(CONTRACT_RULES, [info.name, ...(info.implementations ?? [])].filter(Boolean).join(" "));
}
