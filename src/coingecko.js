// Market data for one Solana token.
//
// Two data paths, same output shape:
//   1. Coingecko onchain API (Analyst/Pro key)      -> richest: security info,
//      pools, recent trades, holder stats.
//   2. GeckoTerminal public API (no key)            -> price, liquidity, pools,
//      volume. This is the same onchain dataset, so the tool still runs for
//      anyone who clones the repo without an API key.
import { getJson } from './http.js';

const ONCHAIN = 'https://pro-api.coingecko.com/api/v3/onchain';
const GEO = 'https://api.geckoterminal.com/api/v2';

function first(value) {
  return Array.isArray(value) ? value[0] : value;
}

function num(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function ageHours(createdAt, now = Date.now()) {
  if (!createdAt) return null;
  const then = Date.parse(createdAt);
  if (Number.isNaN(then)) return null;
  return Math.max(0, (now - then) / 3_600_000);
}

function poolAgeStats(pools) {
  const ages = pools.map((pool) => pool.ageHours).filter((value) => value != null);
  if (ages.length === 0) return { oldest: null, newest: null };
  // oldest = the pool that has existed longest, so max age.
  return { oldest: Math.max(...ages), newest: Math.min(...ages) };
}

function headers(cfg) {
  if (!cfg.key) return {};
  return cfg.plan === 'pro'
    ? { 'x-cg-pro-api-key': cfg.key }
    : { 'x-cg-demo-api-key': cfg.key };
}

async function readPools(base, cfg, mint, limit) {
  const url = `${base}/networks/solana/tokens/${mint}/pools?page=1`;
  const payload = await getJson(url, { headers: headers(cfg), proxy: cfg.proxy, timeoutMs: cfg.timeoutMs });
  const pools = (payload?.data ?? []).slice(0, limit);

  return pools.map((pool) => {
    const a = pool.attributes ?? {};
    return {
      name: a.name ?? null,
      dex: a.dex_id ?? pool.relationships?.dex?.data?.id ?? null,
      reserveUsd: num(a.reserve_in_usd),
      volume24h: num(a.volume_usd?.h24),
      createdAt: a.pool_created_at ?? null,
      ageHours: ageHours(a.pool_created_at),
      priceUsd: num(a.base_token_price_usd),
      priceChange24h: num(a.price_change_percentage?.h24),
      buys24h: num(a.transactions?.h24?.buys),
      sells24h: num(a.transactions?.h24?.sells),
      buyers24h: num(a.transactions?.h24?.buyers),
      sellers24h: num(a.transactions?.h24?.sellers),
    };
  });
}

async function fromCoingeckoOnchain(cfg, mint) {
  const pools = await readPools(ONCHAIN, cfg, mint, 8);
  const tokenUrl = `${ONCHAIN}/networks/solana/tokens/${mint}/info`;
  const token = await getJson(tokenUrl, { headers: headers(cfg), proxy: cfg.proxy, timeoutMs: cfg.timeoutMs })
    .catch(() => null);

  const info = token?.data?.attributes ?? {};
  const deepest = pools.reduce((best, pool) => ((pool.reserveUsd ?? 0) > (best?.reserveUsd ?? -1) ? pool : best), null);
  const ages = poolAgeStats(pools);
  const poolSum = pools.length ? pools.reduce((sum, pool) => sum + (pool.reserveUsd ?? 0), 0) : null;

  return {
    source: 'coingecko-onchain',
    name: info.name ?? null,
    symbol: info.symbol ?? null,
    priceUsd: num(info.price_usd) ?? deepest?.priceUsd ?? null,
    priceChange24h: deepest?.priceChange24h ?? null,
    liquidityUsd: num(info.total_reserve_in_usd) ?? poolSum,
    deepestPoolUsd: deepest?.reserveUsd ?? null,
    fdvUsd: num(info.fdv_usd),
    marketCapUsd: num(info.market_cap_usd),
    volume24h: pools.reduce((sum, pool) => sum + (pool.volume24h ?? 0), 0) || null,
    buys24h: pools.reduce((sum, pool) => sum + (pool.buys24h ?? 0), 0) || null,
    sells24h: pools.reduce((sum, pool) => sum + (pool.sells24h ?? 0), 0) || null,
    oldestPoolHours: ages.oldest,
    newestPoolHours: ages.newest,
    pools,
    totalSupply: num(first(info.total_supply) ?? info.total_supply),
  };
}

async function fromGeckoTerminal(cfg, mint) {
  const tokenUrl = `${GEO}/networks/solana/tokens/${mint}`;
  const token = await getJson(tokenUrl, { proxy: cfg.proxy, timeoutMs: cfg.timeoutMs });
  const info = token?.data?.attributes ?? {};
  const pools = await readPools(GEO, cfg, mint, 8).catch(() => []);
  const deepest = pools.reduce((best, pool) => ((pool.reserveUsd ?? 0) > (best?.reserveUsd ?? -1) ? pool : best), null);
  const ages = poolAgeStats(pools);
  const poolSum = pools.length ? pools.reduce((sum, pool) => sum + (pool.reserveUsd ?? 0), 0) : null;

  return {
    source: 'geckoterminal',
    name: info.name ?? null,
    symbol: info.symbol ?? null,
    priceUsd: num(info.price_usd) ?? deepest?.priceUsd ?? null,
    priceChange24h: num(info.price_change_percentage?.h24) ?? deepest?.priceChange24h ?? null,
    liquidityUsd: num(info.total_reserve_in_usd) ?? poolSum,
    deepestPoolUsd: deepest?.reserveUsd ?? null,
    fdvUsd: num(info.fdv_usd),
    marketCapUsd: num(info.market_cap_usd),
    volume24h: num(info.volume_usd?.h24) ?? (pools.length ? pools.reduce((sum, pool) => sum + (pool.volume24h ?? 0), 0) : null),
    buys24h: pools.length ? pools.reduce((sum, pool) => sum + (pool.buys24h ?? 0), 0) : null,
    sells24h: pools.length ? pools.reduce((sum, pool) => sum + (pool.sells24h ?? 0), 0) : null,
    oldestPoolHours: ages.oldest,
    newestPoolHours: ages.newest,
    pools,
    totalSupply: num(first(info.total_supply) ?? info.total_supply),
  };
}

export async function collectMarketData(cfg, mint) {
  if (cfg.key) {
    try {
      return await fromCoingeckoOnchain(cfg, mint);
    } catch (error) {
      // A key that is rejected (wrong host, expired plan) should not kill the
      // run — fall back to the public dataset and say so.
      const fallback = await fromGeckoTerminal(cfg, mint);
      fallback.source = `geckoterminal (onchain API failed: ${error.message.slice(0, 60)})`;
      return fallback;
    }
  }
  return fromGeckoTerminal(cfg, mint);
}