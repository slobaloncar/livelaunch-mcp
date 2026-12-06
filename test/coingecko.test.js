import assert from "node:assert/strict";
import test from "node:test";
import { createCache } from "../src/cache.js";
import { buildCoinGeckoUrl, createCoinGeckoClient } from "../src/coingecko.js";
import { SOL_MINT } from "../src/addresses.js";
import { captureFetch, jsonResponse } from "./mock-http.js";

const KEY = "cg-test-key-0123456789";

test("a missing key fails before any request", async () => {
  const { fetchImpl, calls } = captureFetch(() => jsonResponse(200, { data: {} }));
  const client = createCoinGeckoClient({ fetchImpl, apiKey: "  " });
  await assert.rejects(client.trendingPools(), (error) => error.code === "MISSING_API_KEY");
  assert.equal(calls.length, 0);
  assert.equal(client.configured, false);
});

test("requests use the Pro host and header, and identical reads are cached", async () => {
  const { fetchImpl, calls } = captureFetch(() => jsonResponse(200, { data: [{ id: "pool" }] }));
  const client = createCoinGeckoClient({
    fetchImpl,
    apiKey: KEY,
    cache: createCache(),
  });
  const first = await client.trendingPools("24h");
  const second = await client.trendingPools("24h");
  assert.equal(calls.length, 1);
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
  const url = new URL(calls[0].url);
  assert.equal(url.hostname, "pro-api.coingecko.com");
  assert.equal(url.pathname, "/api/v3/onchain/networks/solana/trending_pools");
  assert.equal(url.searchParams.get("duration"), "24h");
  assert.equal(calls[0].init.headers["x-cg-pro-api-key"], KEY);
  assert.equal(calls[0].url.includes(KEY), false);
  assert.equal(JSON.stringify(first).includes(KEY), false);
});

test("an unauthorized body cannot leak the key", async () => {
  const { fetchImpl } = captureFetch(() => jsonResponse(401, { error: KEY }));
  const client = createCoinGeckoClient({ fetchImpl, apiKey: KEY });
  await assert.rejects(client.token(SOL_MINT), (error) => {
    assert.equal(error.code, "UNAUTHORIZED");
    assert.equal(error.message.includes(KEY), false);
    return true;
  });
});

test("path and address checks refuse SSRF-shaped inputs", async () => {
  assert.throws(() => buildCoinGeckoUrl("/onchain/../admin", null), (error) => error.code === "INVALID_PATH");
  assert.throws(() => buildCoinGeckoUrl("https://evil.example", null), (error) => error.code === "INVALID_PATH");
  const client = createCoinGeckoClient({ apiKey: KEY, fetchImpl: async () => { throw new Error("no"); } });
  await assert.rejects(client.token("not a mint"), (error) => error.code === "INVALID_ADDRESS");
});

test("pool trades retry without per_page when that parameter is rejected", async () => {
  let count = 0;
  const { fetchImpl, calls } = captureFetch(() => {
    count += 1;
    if (count === 1) return jsonResponse(400, { error: "per_page requires another plan" });
    return jsonResponse(200, { data: [{ attributes: { kind: "buy" } }], meta: { next_cursor: null } });
  });
  const client = createCoinGeckoClient({ fetchImpl, apiKey: KEY, cache: createCache() });
  const result = await client.poolTrades(SOL_MINT);
  assert.equal(result.trimmedWithoutPerPage, true);
  assert.equal(calls.length, 2);
  assert.equal(new URL(calls[1].url).search, "");
});
