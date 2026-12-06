/**
 * Server-side CoinGecko Pro client.
 * Host is always https://pro-api.coingecko.com. The key is the x-cg-pro-api-key
 * header and is never written to the URL, logs, or returned payloads.
 */
import { assertSolanaAddress, isSolanaAddress } from "./addresses.js";
import { createCache } from "./cache.js";
import { AppError, MISSING_KEY_MESSAGE } from "./errors.js";
import { COINGECKO_HOST, fetchJson } from "./http.js";

const NETWORK = "solana";
const PATH_RE = /^\/onchain\/[A-Za-z0-9._~,-]+(?:\/[A-Za-z0-9._~,-]+)*$/;

const TTL = {
  price: 15_000,
  token: 30_000,
  info: 300_000,
  ohlcv: 60_000,
  trades: 15_000,
  pools: 30_000,
};

export function createCoinGeckoClient({
  fetchImpl = globalThis.fetch,
  cache = createCache(),
  apiKey = "",
  now = () => Date.now(),
  timeoutMs = 12_000,
  maxBytes = 2_000_000,
} = {}) {
  const key = typeof apiKey === "string" ? apiKey.trim() : "";

  async function get(path, query, { ttlMs, cacheable = true } = {}) {
    if (!key) throw new AppError(MISSING_KEY_MESSAGE, { code: "MISSING_API_KEY" });
    const url = buildCoinGeckoUrl(path, query);
    const endpoint = `${url.pathname}${url.search}`;
    const run = async () => {
      try {
        return await fetchJson(url, {
          fetchImpl,
          timeoutMs,
          maxBytes,
          redact: [key],
          headers: {
            accept: "application/json",
            "user-agent": "livelaunch-coingecko",
            "x-cg-pro-api-key": key,
          },
        });
      } catch (error) {
        if (error instanceof AppError && error.code !== "MISSING_API_KEY") {
          throw new AppError(`CoinGecko: ${error.message}`, {
            code: error.code,
            status: error.status,
            retryAfter: error.retryAfter,
          });
        }
        throw error;
      }
    };
    const pack = (result, cached) => ({
      value: result.value,
      cached,
      fetchedAt: result.fetchedAt,
      host: `https://${COINGECKO_HOST}`,
      endpoint,
      network: NETWORK,
    });
    if (!cacheable || ttlMs <= 0) {
      const value = await run();
      return pack({ value, fetchedAt: new Date(now()).toISOString() }, false);
    }
    const result = await cache.remember(`GET ${endpoint}`, ttlMs, run);
    return pack(result, result.cached);
  }

  return {
    get configured() {
      return key.length > 0;
    },
    async simplePrices(addresses, { includeInactive = false } = {}) {
      const list = normalizeAddressList(addresses);
      return get(
        `/onchain/simple/networks/${NETWORK}/token_price/${list.join(",")}`,
        {
          include_market_cap: "true",
          include_24hr_vol: "true",
          include_24hr_price_change: "true",
          include_total_reserve_in_usd: "true",
          ...(includeInactive ? { include_inactive_source: "true" } : {}),
        },
        { ttlMs: TTL.price },
      );
    },
    async token(mint, { includeInactive = false } = {}) {
      assertSolanaAddress(mint, "mint");
      return get(
        `/onchain/networks/${NETWORK}/tokens/${mint}`,
        {
          include: "top_pools",
          ...(includeInactive ? { include_inactive_source: "true" } : {}),
        },
        { ttlMs: TTL.token },
      );
    },
    async tokenInfo(mint) {
      assertSolanaAddress(mint, "mint");
      return get(`/onchain/networks/${NETWORK}/tokens/${mint}/info`, null, { ttlMs: TTL.info });
    },
    async poolOhlcv(pool, { limit = 12 } = {}) {
      assertSolanaAddress(pool, "pool");
      return get(
        `/onchain/networks/${NETWORK}/pools/${pool}/ohlcv/minute`,
        { aggregate: "5", limit: String(limit), currency: "usd" },
        { ttlMs: TTL.ohlcv },
      );
    },
    async poolTrades(pool) {
      assertSolanaAddress(pool, "pool");
      const path = `/onchain/networks/${NETWORK}/pools/${pool}/trades`;
      try {
        return await get(path, { per_page: "8" }, { ttlMs: TTL.trades });
      } catch (error) {
        if (error?.status !== 400) throw error;
        const fallback = await get(path, null, { ttlMs: TTL.trades });
        return { ...fallback, trimmedWithoutPerPage: true };
      }
    },
    async trendingPools(duration = "24h") {
      if (!["1h", "6h", "24h"].includes(duration)) {
        throw new AppError("duration must be 1h, 6h, or 24h.", { code: "INVALID_INPUT" });
      }
      return get(
        `/onchain/networks/${NETWORK}/trending_pools`,
        { include: "base_token,quote_token,dex", duration },
        { ttlMs: TTL.pools },
      );
    },
    async newPools() {
      return get(
        `/onchain/networks/${NETWORK}/new_pools`,
        { include: "base_token,quote_token,dex" },
        { ttlMs: TTL.pools },
      );
    },
  };
}

export function buildCoinGeckoUrl(path, query) {
  if (typeof path !== "string" || !PATH_RE.test(path) || path.includes("..")) {
    throw new AppError("Refusing to request that CoinGecko path.", { code: "INVALID_PATH" });
  }
  const url = new URL(`https://${COINGECKO_HOST}/api/v3${path}`);
  if (url.hostname !== COINGECKO_HOST) {
    throw new AppError("Refusing to request that host.", { code: "INVALID_HOST" });
  }
  const params = new URLSearchParams();
  if (query) {
    for (const [name, value] of Object.entries(query)) {
      if (value == null) continue;
      if (!/^[a-z0-9_]+$/i.test(name)) {
        throw new AppError("Refusing that query parameter.", { code: "INVALID_QUERY" });
      }
      const text = String(value);
      if (text.length > 2500 || /[\r\n]/.test(text) || text.toLowerCase().includes("x_cg_pro_api_key")) {
        throw new AppError("Refusing that query parameter.", { code: "INVALID_QUERY" });
      }
      params.set(name, text);
    }
  }
  const search = params.toString();
  if (search) url.search = search;
  return url;
}

function normalizeAddressList(addresses) {
  if (!Array.isArray(addresses) || addresses.length === 0 || addresses.length > 30) {
    throw new AppError("A price request needs 1 to 30 Solana addresses.", { code: "INVALID_INPUT" });
  }
  const unique = [];
  for (const address of addresses) {
    if (!isSolanaAddress(address)) {
      throw new AppError("A price request included a value that is not a Solana address.", { code: "INVALID_ADDRESS" });
    }
    if (!unique.includes(address)) unique.push(address);
  }
  return unique;
}
