import assert from "node:assert/strict";
import test from "node:test";
import { SOL_MINT } from "../src/addresses.js";
import { AppError, MISSING_KEY_MESSAGE } from "../src/errors.js";
import { checkPriceBeforeTrade, getSolanaMarket, listSolanaPools } from "../src/market.js";
import { interpretAuthority } from "../src/normalize.js";

const MINT = "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump";
const POOL = "FDrY5i5kuadZ1ik8gPS26qjj9Rw9mpufXMegGC2HNSP7";
const NOW = 1_700_000_000_000;

function cg(value, endpoint) {
  return {
    value,
    cached: false,
    fetchedAt: "2026-12-06T12:00:00.000Z",
    host: "https://pro-api.coingecko.com",
    endpoint,
    network: "solana",
  };
}

function tokenPayload(price = "0.002") {
  return {
    data: {
      attributes: {
        address: MINT,
        name: "Fixture",
        symbol: "FIX",
        decimals: 6,
        price_usd: price,
        volume_usd: { h24: "10.5" },
        total_reserve_in_usd: "25000",
        market_cap_usd: null,
        fdv_usd: "1000",
      },
      relationships: { top_pools: { data: [{ id: `solana_${POOL}`, type: "pool" }] } },
    },
    included: [{
      id: `solana_${POOL}`,
      type: "pool",
      attributes: {
        address: POOL,
        name: "FIX / SOL",
        base_token_price_usd: price,
        reserve_in_usd: "25000",
        volume_usd: { h24: "10.5" },
        price_change_percentage: { h24: "-1.5" },
        pool_created_at: "2026-12-01T00:00:00Z",
      },
      relationships: {
        base_token: { data: { id: `solana_${MINT}`, type: "token" } },
        quote_token: { data: { id: `solana_${SOL_MINT}`, type: "token" } },
        dex: { data: { id: "meteora", type: "dex" } },
      },
    }],
  };
}

function infoPayload() {
  return {
    data: {
      attributes: {
        address: MINT,
        gt_score: 40,
        mint_authority: null,
        freeze_authority: "disabled",
        holders: { count: 12, distribution_percentage: { top_10: "10" } },
      },
    },
  };
}

function prices(tokenPrice) {
  return {
    data: {
      attributes: {
        token_prices: { [MINT]: tokenPrice, [SOL_MINT]: "100" },
      },
    },
  };
}

function quote(executionPriceSol = "0.00002") {
  return {
    quote: {
      executionPriceSol,
      spotPriceSol: executionPriceSol,
      inputAmountUi: 0.1,
      expectedOutUi: 5000,
      minOutUi: 4900,
      priceImpactPct: 1,
      slippageBps: 300,
      poolFee: { pct: 1.125, protectionEndsAt: null },
      streamerFee: { bps: 20 },
    },
    source: {
      provider: "livelaunch",
      endpoint: "https://livelaunch.fun/api/v1/quote?mint=fixture",
      fetchedAt: "2026-12-06T12:00:00.000Z",
      cached: false,
    },
  };
}

function liveToken({ migrated = false, protectionEndsAt = null } = {}) {
  return {
    found: true,
    token: {
      mint: MINT,
      pool: POOL,
      name: "Fixture",
      symbol: "FIX",
      priceSol: 0.00002,
      marketCapSol: 20,
      curveProgress: 12,
      isMigrated: migrated,
      currentFeeBps: 112.5,
      protectionEndsAt,
      url: `https://livelaunch.fun/launch/${MINT}`,
    },
    source: {
      provider: "livelaunch",
      endpoint: `https://livelaunch.fun/api/v1/tokens/${MINT}`,
      fetchedAt: "2026-12-06T12:00:00.000Z",
      cached: false,
    },
  };
}

test("authority classification keeps the raw CoinGecko value", () => {
  assert.equal(interpretAuthority(null, true).active, false);
  assert.equal(interpretAuthority("disabled", true).active, false);
  assert.equal(interpretAuthority("Auth111111111111111111111111111111111111", true).active, true);
  assert.equal(interpretAuthority(undefined, false).active, null);
});

test("get_solana_market returns CoinGecko figures and their endpoints", async () => {
  const result = await getSolanaMarket({
    coingecko: {
      token: async () => cg(tokenPayload(), "/api/v3/onchain/networks/solana/tokens/" + MINT),
      tokenInfo: async () => cg(infoPayload(), "/api/v3/onchain/networks/solana/tokens/" + MINT + "/info"),
      poolOhlcv: async () => cg({
        data: { attributes: { ohlcv_list: [[1700000000, 1, 2, 0.5, 1.5, 9]] } },
      }, "/api/v3/onchain/networks/solana/pools/" + POOL + "/ohlcv/minute"),
      poolTrades: async () => cg({
        data: [{ attributes: { kind: "buy", volume_in_usd: "4.2", block_timestamp: "2026-12-06T00:00:00Z" } }],
      }, "/api/v3/onchain/networks/solana/pools/" + POOL + "/trades"),
    },
    livelaunch: { token: async () => liveToken() },
  }, { mint: MINT });

  assert.equal(result.coingecko.token.priceUsd, "0.002");
  assert.equal(result.coingecko.token.volumeUsd24h, "10.5");
  assert.equal(result.coingecko.token.totalReserveUsd, "25000");
  assert.equal(result.coingecko.token.topPool.priceChangePercentage.h24, "-1.5");
  assert.equal(result.coingecko.ohlcv.candles[0].close, 1.5);
  assert.equal(result.coingecko.trades.rows[0].volumeInUsd, "4.2");
  assert.equal(result.coingecko.info.mintAuthority.active, false);
  assert.equal(result.coingecko.info.mintAuthority.raw, null);
  assert.equal(result.livelaunch.token.currentFeeBps, 112.5);
  assert.equal(result.attribution.onchain, "On-chain data provided by GeckoTerminal");
  assert.ok(result.coingecko.sources.some((source) => source.endpoint.includes("/ohlcv/minute")));
  assert.equal(JSON.stringify(result).includes("CG-"), false);
});

test("list_solana_pools keeps CoinGecko order and applies only the caller reserve threshold", async () => {
  const calls = [];
  const result = await listSolanaPools({
    coingecko: {
      trendingPools: async (duration) => {
        calls.push(duration);
        return cg({
          data: [
            { attributes: { address: POOL, name: "thin", reserve_in_usd: "100" } },
            { attributes: { address: SOL_MINT, name: "deep", reserve_in_usd: "9000" } },
            { attributes: { address: MINT, name: "unparsed", reserve_in_usd: "n/a" } },
          ],
        }, "/api/v3/onchain/networks/solana/trending_pools?duration=6h");
      },
      newPools: async () => {
        throw new Error("new pools should not be called");
      },
    },
  }, { kind: "trending", duration: "6h", minReserveUsd: 5000, limit: 10 });

  assert.deepEqual(calls, ["6h"]);
  assert.deepEqual(result.pools.map((pool) => pool.name), ["deep", "unparsed"]);
  assert.equal(result.droppedByReserveThreshold, 1);
  assert.equal(result.pools[1].reserveFilter.applied, false);
  assert.equal(result.source.endpoint.includes("trending_pools"), true);
});

test("a new-pool scout ignores duration and reads the new_pools endpoint", async () => {
  let usedNew = false;
  const result = await listSolanaPools({
    coingecko: {
      newPools: async () => {
        usedNew = true;
        return cg({ data: [{ attributes: { address: POOL, name: "fresh", reserve_in_usd: "10" } }] }, "/api/v3/onchain/networks/solana/new_pools");
      },
      trendingPools: async () => { throw new Error("trending should not be called"); },
    },
  }, { kind: "new", duration: "1h", limit: 5 });
  assert.equal(usedNew, true);
  assert.equal(result.duration, null);
  assert.equal(result.durationIgnored, true);
  assert.equal(result.pools[0].name, "fresh");
});

test("price check flags a wide gap using the quote and CoinGecko prices", async () => {
  const result = await checkPriceBeforeTrade(deps(), {
    mint: MINT,
    side: "buy",
    amount: 0.1,
    maxGapPct: 5,
  });
  assert.equal(result.verdict, "gap_too_wide");
  assert.equal(result.comparison.coingeckoPriceUsd, "0.001");
  assert.equal(result.comparison.solPriceUsd, "100");
  assert.equal(result.comparison.executionPriceSol, "0.00002");
  assert.ok(Math.abs(result.comparison.executionPriceUsd - 0.002) < 1e-12);
  assert.ok(Math.abs(result.comparison.gapPct - 100) < 1e-6);
  assert.equal(result.comparison.direction, "quote_pays_more_than_coingecko");
  assert.match(result.quote.source.endpoint, /livelaunch\.fun/);
  assert.match(result.nextStep, /did not build a transaction/);
});

test("price check accepts a quote inside the caller threshold", async () => {
  const result = await checkPriceBeforeTrade(deps({ tokenPrice: "0.002" }), {
    mint: MINT,
    side: "buy",
    amount: 0.1,
  });
  assert.equal(result.verdict, "within_gap");
  assert.ok(Math.abs(result.comparison.gapPct) < 1e-6);
});

test("protection and graduation outrank the gap, and a missing mint skips the quote", async () => {
  let quotes = 0;
  const counting = (options) => {
    const base = deps(options);
    const original = base.livelaunch.quote;
    base.livelaunch.quote = async (...args) => {
      quotes += 1;
      return original(...args);
    };
    return base;
  };
  const waiting = await checkPriceBeforeTrade(counting({
    protectionEndsAt: Math.floor(NOW / 1000) + 60,
    tokenPrice: "0.002",
  }), { mint: MINT, side: "buy", amount: 0.1 });
  assert.equal(waiting.verdict, "wait_for_protection");
  assert.equal(quotes, 1);

  const graduated = await checkPriceBeforeTrade(counting({ migrated: true }), {
    mint: MINT,
    side: "sell",
    amount: 10,
  });
  assert.equal(graduated.verdict, "graduated_off_curve");
  assert.equal(quotes, 1);

  const missing = await checkPriceBeforeTrade({
    now: () => NOW,
    coingecko: deps().coingecko,
    livelaunch: {
      token: async () => ({
        found: false,
        token: null,
        source: {
          provider: "livelaunch",
          endpoint: `https://livelaunch.fun/api/v1/tokens/${MINT}`,
          fetchedAt: "2026-12-06T12:00:00.000Z",
          cached: false,
        },
      }),
      quote: async () => { throw new Error("quote should not run"); },
    },
  }, { mint: MINT, side: "buy", amount: 1 });
  assert.equal(missing.verdict, "not_on_livelaunch");
  assert.equal(missing.coingecko.tokenPriceUsd, "0.001");
  assert.equal(quotes, 1);
});

test("a missing CoinGecko key fails the price check before a quote", async () => {
  let quotes = 0;
  await assert.rejects(
    checkPriceBeforeTrade({
      now: () => NOW,
      coingecko: {
        simplePrices: async () => { throw new AppError(MISSING_KEY_MESSAGE, { code: "MISSING_API_KEY" }); },
        token: async () => { throw new AppError(MISSING_KEY_MESSAGE, { code: "MISSING_API_KEY" }); },
      },
      livelaunch: {
        token: async () => liveToken(),
        quote: async () => { quotes += 1; return quote(); },
      },
    }, { mint: MINT, side: "buy", amount: 0.1 }),
    (error) => error.code === "MISSING_API_KEY" && error.message.includes("COINGECKO_API_KEY"),
  );
  assert.equal(quotes, 0);
});

test("a missing CoinGecko mint price explains cannot_compare and still prices the curve in USD", async () => {
  const base = deps();
  base.coingecko.simplePrices = async () => cg({
    data: {
      attributes: {
        token_prices: { [MINT]: null, [SOL_MINT]: "100" },
        total_reserve_in_usd: { [MINT]: "25000" },
        h24_volume_usd: { [MINT]: "10.5" },
        h24_price_change_percentage: { [MINT]: null },
      },
    },
  }, "/api/v3/onchain/simple/networks/solana/token_price/" + MINT);
  base.coingecko.token = async () => cg(tokenPayload(null), "/api/v3/onchain/networks/solana/tokens/" + MINT);
  const result = await checkPriceBeforeTrade(base, { mint: MINT, side: "buy", amount: 0.1 });
  assert.equal(result.verdict, "cannot_compare");
  assert.equal(result.comparison.gapPct, null);
  assert.equal(result.comparison.direction, null);
  assert.equal(result.comparison.coingeckoPriceUsd, null);
  assert.equal(result.comparison.solPriceUsd, "100");
  assert.equal(result.comparison.executionPriceSol, "0.00002");
  assert.ok(Math.abs(result.comparison.executionPriceUsd - 0.002) < 1e-12);
  assert.equal(result.coingecko.tokenPriceUsd, null);
  assert.equal(result.coingecko.solPriceUsd, "100");
  assert.equal(result.coingecko.totalReserveUsd, "25000");
  assert.equal(result.coingecko.h24VolumeUsd, "10.5");
  assert.equal(result.coingecko.token.priceUsd, null);
  assert.equal(result.coingecko.token.totalReserveUsd, "25000");
  assert.match(result.explanation, /did not return a positive USD price for this mint/);
  assert.match(result.explanation, /SOL price of 100 USD/);
  assert.match(result.explanation, /0\.002 USD/);
  assert.match(result.explanation, /not a CoinGecko price for this mint/);
  assert.match(result.explanation, /total reserve USD: 25000/);
  assert.match(result.explanation, /24h volume USD: 10\.5/);
  assert.match(result.explanation, /did not build a transaction/);
  assert.equal(result.nextStep, result.explanation);
  assert.equal(result.explanation.includes("gapPct is 0"), false);
});

test("without a SOL price the curve is not converted to USD and no gap is invented", async () => {
  const base = deps();
  base.coingecko.simplePrices = async () => cg({
    data: {
      attributes: {
        token_prices: { [MINT]: null, [SOL_MINT]: null },
        total_reserve_in_usd: { [MINT]: "1800" },
      },
    },
  }, "/api/v3/onchain/simple/networks/solana/token_price/" + MINT);
  base.coingecko.token = async () => cg(tokenPayload(null), "/api/v3/onchain/networks/solana/tokens/" + MINT);
  const result = await checkPriceBeforeTrade(base, { mint: MINT, side: "buy", amount: 0.1 });
  assert.equal(result.verdict, "cannot_compare");
  assert.equal(result.comparison.gapPct, null);
  assert.equal(result.comparison.executionPriceUsd, null);
  assert.equal(result.comparison.coingeckoPriceUsd, null);
  assert.equal(result.coingecko.solPriceUsd, null);
  assert.equal(result.coingecko.totalReserveUsd, "1800");
  assert.match(result.explanation, /did not return a positive USD price for this mint/);
  assert.match(result.explanation, /curve price was not shown in USD/);
  assert.match(result.explanation, /total reserve USD: 1800/);
  assert.match(result.explanation, /did not build a transaction/);
  assert.equal(result.explanation.includes("which is"), false);
});

test("a sell without executionPriceSol derives the price from the quote amounts", async () => {
  const base = deps({ tokenPrice: "0.002" });
  base.livelaunch.quote = async () => ({
    quote: {
      inputAmountUi: 5000,
      expectedOutUi: 0.1,
      minOutUi: 0.09,
      poolFee: { pct: 1.125, protectionEndsAt: null },
    },
    source: quote().source,
  });
  const result = await checkPriceBeforeTrade(base, { mint: MINT, side: "sell", amount: 5000 });
  assert.equal(result.comparison.executionPriceSolField, "expectedOutUi / inputAmountUi");
  assert.ok(Math.abs(result.comparison.gapPct) < 1e-6);
  assert.equal(result.verdict, "within_gap");
});

function deps({ tokenPrice = "0.001", migrated = false, protectionEndsAt = null } = {}) {
  return {
    now: () => NOW,
    coingecko: {
      simplePrices: async () => cg(prices(tokenPrice), "/api/v3/onchain/simple/networks/solana/token_price/" + MINT),
      token: async () => cg(tokenPayload(tokenPrice), "/api/v3/onchain/networks/solana/tokens/" + MINT),
    },
    livelaunch: {
      token: async () => liveToken({ migrated, protectionEndsAt }),
      quote: async () => quote(),
    },
  };
}
