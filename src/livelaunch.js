/**
 * LiveLaunch public REST client. No API key. Quotes are not cached.
 */
import { assertSolanaAddress } from "./addresses.js";
import { createCache } from "./cache.js";
import { AppError } from "./errors.js";
import { LIVELAUNCH_HOST, fetchJson } from "./http.js";

const ORIGIN = `https://${LIVELAUNCH_HOST}/api/v1`;
const PATH_RE = /^\/(?:fees|quote|tokens(?:\/[1-9A-HJ-NP-Za-km-z]{32,44})?)$/;

export function createLiveLaunchClient({
  fetchImpl = globalThis.fetch,
  cache = createCache(),
  now = () => Date.now(),
  timeoutMs = 12_000,
  maxBytes = 2_000_000,
} = {}) {
  async function get(path, query, { ttlMs = 20_000, cacheable = true } = {}) {
    const url = buildLiveLaunchUrl(path, query);
    const endpoint = url.toString();
    const run = async () => {
      try {
        return await fetchJson(url, {
          fetchImpl,
          timeoutMs,
          maxBytes,
          headers: {
            accept: "application/json",
            "user-agent": "livelaunch-coingecko",
          },
        });
      } catch (error) {
        if (error instanceof AppError) {
          throw new AppError(`LiveLaunch: ${error.message}`, {
            code: error.code,
            status: error.status,
            retryAfter: error.retryAfter,
          });
        }
        throw error;
      }
    };
    if (!cacheable || ttlMs <= 0) {
      const value = await run();
      return {
        value,
        cached: false,
        fetchedAt: new Date(now()).toISOString(),
        endpoint,
      };
    }
    const result = await cache.remember(`GET ${endpoint}`, ttlMs, run);
    return {
      value: result.value,
      cached: result.cached,
      fetchedAt: result.fetchedAt,
      endpoint,
    };
  }

  return {
    async listTokens({ pageLimit = 5 } = {}) {
      const tokens = [];
      const sources = [];
      let cursor = "";
      for (let page = 0; page < pageLimit; page += 1) {
        const query = { limit: "50", sort: "new" };
        if (cursor) query.cursor = cursor;
        const result = await get("/tokens", query, { ttlMs: 20_000 });
        sources.push(sourceOf(result));
        const rows = Array.isArray(result.value?.tokens) ? result.value.tokens : [];
        tokens.push(...rows);
        const next = result.value?.nextCursor;
        if (typeof next !== "string" || next.length === 0) break;
        cursor = next;
      }
      return { tokens, sources };
    },
    async token(mint) {
      assertSolanaAddress(mint, "mint");
      try {
        const result = await get(`/tokens/${mint}`, null, { ttlMs: 15_000 });
        return { found: true, token: result.value, source: sourceOf(result) };
      } catch (error) {
        if (error?.status === 404) {
          return {
            found: false,
            token: null,
            source: {
              provider: "livelaunch",
              endpoint: `${ORIGIN}/tokens/${mint}`,
              status: 404,
              fetchedAt: new Date(now()).toISOString(),
              cached: false,
            },
          };
        }
        throw error;
      }
    },
    async quote({ mint, side, amount, slippageBps }) {
      assertSolanaAddress(mint, "mint");
      const query = { mint, side, amount };
      if (slippageBps != null) query.slippageBps = String(slippageBps);
      const result = await get("/quote", query, { cacheable: false });
      return { quote: result.value, source: sourceOf(result) };
    },
    async fees() {
      const result = await get("/fees", null, { ttlMs: 300_000 });
      return { fees: result.value, source: sourceOf(result) };
    },
  };
}

export function buildLiveLaunchUrl(path, query) {
  if (typeof path !== "string" || !PATH_RE.test(path) || path.includes("..")) {
    throw new AppError("Refusing to request that LiveLaunch path.", { code: "INVALID_PATH" });
  }
  const url = new URL(`${ORIGIN}${path}`);
  if (url.hostname !== LIVELAUNCH_HOST) {
    throw new AppError("Refusing to request that host.", { code: "INVALID_HOST" });
  }
  if (query) {
    for (const [name, value] of Object.entries(query)) {
      if (value == null) continue;
      if (!/^[a-zA-Z]+$/.test(name)) {
        throw new AppError("Refusing that query parameter.", { code: "INVALID_QUERY" });
      }
      const text = String(value);
      if (text.length > 500 || /[\r\n]/.test(text)) {
        throw new AppError("Refusing that query parameter.", { code: "INVALID_QUERY" });
      }
      url.searchParams.set(name, text);
    }
  }
  return url;
}

function sourceOf(result) {
  return {
    provider: "livelaunch",
    endpoint: result.endpoint,
    fetchedAt: result.fetchedAt,
    cached: result.cached,
  };
}
