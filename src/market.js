/**
 * Tool bodies shared by the MCP server and the demo.
 * Every numeric field is copied from CoinGecko or LiveLaunch, or computed from those copies and labeled.
 */
import { SOL_MINT } from "./addresses.js";
import { ATTRIBUTION } from "./attribution.js";
import { isSolanaAddress } from "./addresses.js";
import { toPublicError } from "./errors.js";
import { parseMarketInput, parsePoolInput, parsePretradeInput } from "./inputs.js";
import {
  decimal,
  geckoTerminalTokenUrl,
  lookupAddress,
  normalizeOhlcv,
  normalizePools,
  normalizeToken,
  normalizeTokenInfo,
  normalizeTrades,
  priceMap,
} from "./normalize.js";

export async function getSolanaMarket(deps, raw) {
  const input = parseMarketInput(raw);
  const [tokenResult, infoResult, liveResult] = await Promise.all([
    callCoinGecko("token", () => deps.coingecko.token(input.mint, { includeInactive: input.includeInactive })),
    callCoinGecko("token_info", () => deps.coingecko.tokenInfo(input.mint)),
    callLiveLaunch("token", () => deps.livelaunch.token(input.mint)),
  ]);

  const token = tokenResult.ok ? normalizeToken(tokenResult.value.value) : null;
  const info = infoResult.ok ? normalizeTokenInfo(infoResult.value.value) : null;
  const poolAddress = isSolanaAddress(token?.topPool?.poolAddress) ? token.topPool.poolAddress : null;

  let ohlcvResult = null;
  let tradesResult = null;
  if (poolAddress) {
    [ohlcvResult, tradesResult] = await Promise.all([
      callCoinGecko("ohlcv", () => deps.coingecko.poolOhlcv(poolAddress, { limit: input.ohlcvLimit })),
      callCoinGecko("trades", () => deps.coingecko.poolTrades(poolAddress)),
    ]);
  }

  const errors = [tokenResult, infoResult, liveResult, ohlcvResult, tradesResult]
    .filter((result) => result && !result.ok)
    .map((result) => ({ call: result.call, ...result.error }));

  return {
    attribution: ATTRIBUTION,
    mint: input.mint,
    geckoterminalUrl: geckoTerminalTokenUrl(input.mint),
    coingecko: {
      token,
      info,
      ohlcv: ohlcvResult?.ok
        ? {
            timeframe: "minute",
            aggregate: 5,
            poolAddress,
            candles: normalizeOhlcv(ohlcvResult.value.value, input.ohlcvLimit),
            source: cgSource(ohlcvResult.value),
          }
        : null,
      trades: tradesResult?.ok
        ? {
            poolAddress,
            rows: normalizeTrades(tradesResult.value.value, 8),
            perPageRejected: tradesResult.value.trimmedWithoutPerPage === true,
            note: tradesResult.value.trimmedWithoutPerPage
              ? "per_page was rejected, so the client retried without it and kept the first 8 trades."
              : "Up to 8 trades from CoinGecko pool trades.",
            source: cgSource(tradesResult.value),
          }
        : null,
      sources: [tokenResult, infoResult, ohlcvResult, tradesResult]
        .filter((result) => result?.ok)
        .map((result) => cgSource(result.value)),
    },
    livelaunch: liveLaunchToken(liveResult),
    errors,
    note: poolAddress
      ? "OHLCV and trades are for the top pool CoinGecko returned with the token."
      : "CoinGecko did not return a Solana top-pool address, so OHLCV and trades were not requested.",
  };
}

export async function listSolanaPools(deps, raw) {
  const input = parsePoolInput(raw);
  const result = input.kind === "new"
    ? await deps.coingecko.newPools()
    : await deps.coingecko.trendingPools(input.duration);
  const normalized = normalizePools(result.value, {
    minReserveUsd: input.minReserveUsd,
    limit: input.limit,
  });
  return {
    attribution: ATTRIBUTION,
    kind: input.kind,
    duration: input.kind === "trending" ? input.duration : null,
    durationIgnored: input.kind === "new" && raw?.duration != null && raw.duration !== "",
    network: "solana",
    ...normalized,
    source: cgSource(result),
    note: "Pool order is the order CoinGecko returned. minReserveUsd is a caller threshold on reserve_in_usd, not a CoinGecko score.",
  };
}

export async function checkPriceBeforeTrade(deps, raw) {
  const input = parsePretradeInput(raw);
  const nowMs = deps.now ? deps.now() : Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const addresses = input.mint === SOL_MINT ? [SOL_MINT] : [input.mint, SOL_MINT];

  const [priceResult, tokenResult, liveResult] = await Promise.all([
    callCoinGecko("simple_price", () => deps.coingecko.simplePrices(addresses, { includeInactive: input.includeInactive })),
    callCoinGecko("token", () => deps.coingecko.token(input.mint, { includeInactive: input.includeInactive })),
    callLiveLaunch("token", () => deps.livelaunch.token(input.mint)),
  ]);

  const live = liveLaunchToken(liveResult);
  const onLiveLaunch = live.found === true;
  const isMigrated = onLiveLaunch ? live.token.isMigrated === true : null;
  const protectionEndsAt = onLiveLaunch ? live.token.protectionEndsAt ?? null : null;
  const protectionActive = typeof protectionEndsAt === "number" && protectionEndsAt > nowSec;

  let quoteResult = null;
  if (onLiveLaunch && isMigrated !== true) {
    quoteResult = await callLiveLaunch("quote", () => deps.livelaunch.quote({
      mint: input.mint,
      side: input.side,
      amount: input.amountText,
      slippageBps: input.slippageBps,
    }));
  }

  const prices = priceResult.ok ? priceMap(priceResult.value.value) : null;
  const comparison = prices && quoteResult?.ok
    ? buildComparison({
        side: input.side,
        quote: quoteResult.value.quote,
        prices,
        mint: input.mint,
      })
    : null;

  const flags = {
    onLiveLaunch,
    isMigrated,
    protectionActive,
    protectionEndsAt,
    nowSec,
  };
  const verdict = decideVerdict({
    flags,
    comparison,
    quoteError: quoteResult && !quoteResult.ok ? quoteResult.error : null,
    priceError: priceResult.ok ? null : priceResult.error,
    maxGapPct: input.maxGapPct,
  });

  return {
    attribution: ATTRIBUTION,
    verdict,
    maxGapPct: input.maxGapPct,
    side: input.side,
    amount: input.amountText,
    flags,
    comparison,
    quote: quoteResult?.ok
      ? {
          expectedOutUi: quoteResult.value.quote.expectedOutUi ?? null,
          minOutUi: quoteResult.value.quote.minOutUi ?? null,
          executionPriceSol: quoteResult.value.quote.executionPriceSol ?? null,
          spotPriceSol: quoteResult.value.quote.spotPriceSol ?? null,
          priceImpactPct: quoteResult.value.quote.priceImpactPct ?? null,
          slippageBps: quoteResult.value.quote.slippageBps ?? null,
          poolFee: quoteResult.value.quote.poolFee ?? null,
          streamerFee: quoteResult.value.quote.streamerFee ?? null,
          source: quoteResult.value.source,
        }
      : null,
    coingecko: {
      tokenPriceUsd: prices ? lookupAddress(prices.tokenPrices, input.mint) ?? null : null,
      solPriceUsd: prices ? lookupAddress(prices.tokenPrices, SOL_MINT) ?? null : null,
      h24PriceChangePercentage: prices ? lookupAddress(prices.h24PriceChangePercentage, input.mint) ?? null : null,
      h24VolumeUsd: prices ? lookupAddress(prices.h24VolumeUsd, input.mint) ?? null : null,
      totalReserveUsd: prices ? lookupAddress(prices.totalReserveUsd, input.mint) ?? null : null,
      token: tokenResult.ok ? normalizeToken(tokenResult.value.value) : null,
      sources: [priceResult, tokenResult].filter((result) => result.ok).map((result) => cgSource(result.value)),
    },
    livelaunch: live,
    errors: [priceResult, tokenResult, liveResult, quoteResult]
      .filter((result) => result && !result.ok)
      .map((result) => ({ call: result.call, ...result.error })),
    nextStep: nextStep(verdict, input.side),
    formula: "executionPriceUsd = executionPriceSol * solPriceUsd; gapPct = (executionPriceUsd - coingeckoPriceUsd) / coingeckoPriceUsd * 100",
  };
}

export async function getRadar(deps) {
  const generatedAt = new Date().toISOString();
  let livelaunch = { tokens: [], onCurve: [], graduated: [], sources: [], error: null };
  let fees = { fees: null, source: null, error: null };
  try {
    const listed = await deps.livelaunch.listTokens();
    const rows = listed.tokens.filter((token) => isSolanaAddress(token?.mint));
    livelaunch = {
      tokens: rows,
      onCurve: rows.filter((token) => token.isMigrated !== true),
      graduated: rows.filter((token) => token.isMigrated === true),
      sources: listed.sources,
      error: null,
    };
  } catch (error) {
    livelaunch.error = toPublicError(error);
  }
  try {
    fees = await deps.livelaunch.fees();
    fees = { fees: fees.fees, source: fees.source, error: null };
  } catch (error) {
    fees = { fees: null, source: null, error: toPublicError(error) };
  }

  const coingecko = {
    configured: Boolean(deps.coingecko.configured),
    error: null,
    prices: {},
    trending: null,
    newest: null,
    priceSource: null,
  };
  if (!deps.coingecko.configured) {
    coingecko.error = {
      code: "MISSING_API_KEY",
      message: "COINGECKO_API_KEY is not set. LiveLaunch rows above are from the public API. CoinGecko columns stay empty until the key is set.",
      status: null,
    };
  } else {
    try {
      const mints = livelaunch.tokens.map((token) => token.mint).slice(0, 30);
      const [prices, trending, newest] = await Promise.all([
        mints.length ? deps.coingecko.simplePrices(mints) : null,
        deps.coingecko.trendingPools("24h"),
        deps.coingecko.newPools(),
      ]);
      if (prices) {
        const map = priceMap(prices.value);
        coingecko.priceSource = cgSource(prices);
        for (const mint of mints) {
          coingecko.prices[mint] = {
            priceUsd: lookupAddress(map.tokenPrices, mint),
            marketCapUsd: lookupAddress(map.marketCapUsd, mint),
            h24VolumeUsd: lookupAddress(map.h24VolumeUsd, mint),
            h24PriceChangePercentage: lookupAddress(map.h24PriceChangePercentage, mint),
            totalReserveUsd: lookupAddress(map.totalReserveUsd, mint),
          };
        }
      }
      coingecko.trending = {
        ...normalizePools(trending.value, { limit: 10 }),
        source: cgSource(trending),
      };
      coingecko.newest = {
        ...normalizePools(newest.value, { limit: 10 }),
        source: cgSource(newest),
      };
    } catch (error) {
      coingecko.error = toPublicError(error);
    }
  }

  return {
    attribution: ATTRIBUTION,
    generatedAt,
    livelaunch,
    fees,
    coingecko,
    launchCost: "No platform launch fee; about 0.035 SOL network costs. That network cost is not a field on GET /api/v1/fees.",
  };
}

function buildComparison({ side, quote, prices, mint }) {
  const solPrice = decimal(lookupAddress(prices.tokenPrices, SOL_MINT));
  const cgPrice = decimal(lookupAddress(prices.tokenPrices, mint));
  const apiExecution = decimal(quote?.executionPriceSol);
  const fromAmounts = side === "buy"
    ? ratio(quote?.inputAmountUi, quote?.expectedOutUi)
    : ratio(quote?.expectedOutUi, quote?.inputAmountUi);
  const execution = apiExecution
    ? { ...apiExecution, field: "quote.executionPriceSol" }
    : fromAmounts
      ? { ...fromAmounts, field: side === "buy" ? "inputAmountUi / expectedOutUi" : "expectedOutUi / inputAmountUi" }
      : null;
  if (!execution || !solPrice || !cgPrice || solPrice.number <= 0 || cgPrice.number <= 0 || execution.number <= 0) {
    return null;
  }
  const executionPriceUsd = execution.number * solPrice.number;
  if (!Number.isFinite(executionPriceUsd) || executionPriceUsd <= 0) return null;
  const gapPct = ((executionPriceUsd - cgPrice.number) / cgPrice.number) * 100;
  if (!Number.isFinite(gapPct)) return null;
  const spot = decimal(quote?.spotPriceSol);
  const spotPriceUsd = spot && solPrice.number > 0 ? spot.number * solPrice.number : null;
  return {
    executionPriceSol: execution.raw ?? execution.number,
    executionPriceSolField: execution.field,
    solPriceUsd: solPrice.raw,
    coingeckoPriceUsd: cgPrice.raw,
    executionPriceUsd,
    spotPriceUsd: Number.isFinite(spotPriceUsd) ? spotPriceUsd : null,
    gapPct,
    direction: directionFor(side, gapPct),
    inputs: {
      executionPriceSol: execution.raw ?? null,
      solPriceUsd: solPrice.raw,
      coingeckoPriceUsd: cgPrice.raw,
    },
  };
}

function directionFor(side, gapPct) {
  if (gapPct === 0) return "quote_matches_coingecko";
  if (side === "buy") {
    return gapPct > 0 ? "quote_pays_more_than_coingecko" : "quote_pays_less_than_coingecko";
  }
  return gapPct > 0 ? "quote_receives_more_than_coingecko" : "quote_receives_less_than_coingecko";
}

function decideVerdict({ flags, comparison, quoteError, priceError, maxGapPct }) {
  if (!flags.onLiveLaunch) return "not_on_livelaunch";
  if (flags.isMigrated === true) return "graduated_off_curve";
  if (flags.protectionActive) return "wait_for_protection";
  if (quoteError) return "quote_failed";
  if (priceError || !comparison) return "cannot_compare";
  if (Math.abs(comparison.gapPct) > maxGapPct) return "gap_too_wide";
  return "within_gap";
}

function nextStep(verdict, side) {
  const tool = side === "sell" ? "build_sell_tx" : "build_buy_tx";
  const remote = "https://livelaunch.fun/mcp";
  switch (verdict) {
    case "within_gap":
      return `The absolute gap is within the caller threshold. This tool did not build a transaction. A later ${tool} call, if you still want the curve trade, is the LiveLaunch MCP at ${remote}. Sign locally.`;
    case "gap_too_wide":
      return `The absolute gap is wider than the caller threshold. This tool did not build a transaction.`;
    case "wait_for_protection":
      return "protectionEndsAt is in the future. Wait until that unix time before build_buy_tx or build_sell_tx.";
    case "graduated_off_curve":
      return "LiveLaunch reports isMigrated true. build_buy_tx and build_sell_tx only trade the bonding curve. The CoinGecko pool price is the on-chain figure for this mint.";
    case "not_on_livelaunch":
      return "LiveLaunch has no token for this mint, so build_buy_tx and build_sell_tx do not apply. CoinGecko fields are included when that API returned them.";
    case "quote_failed":
      return "The LiveLaunch quote failed. This tool did not build a transaction.";
    default:
      return "CoinGecko did not return a positive USD price for the mint and for SOL, so no gap was calculated. This tool did not build a transaction.";
  }
}

function liveLaunchToken(result) {
  if (!result?.ok) {
    return { found: null, token: null, source: null, error: result?.error ?? null };
  }
  const value = result.value;
  if (!value.found) return { found: false, token: null, source: value.source };
  const token = value.token ?? {};
  return {
    found: true,
    token: {
      mint: token.mint ?? null,
      pool: token.pool ?? null,
      name: token.name ?? null,
      symbol: token.symbol ?? null,
      priceSol: token.priceSol ?? null,
      marketCapSol: token.marketCapSol ?? null,
      curveProgress: token.curveProgress ?? null,
      isMigrated: token.isMigrated ?? null,
      currentFeeBps: token.currentFeeBps ?? null,
      protectionEndsAt: token.protectionEndsAt ?? null,
      url: typeof token.url === "string" && token.url.startsWith("https://livelaunch.fun/") ? token.url : null,
    },
    source: value.source,
  };
}

function cgSource(result) {
  return {
    provider: "coingecko",
    host: result.host,
    endpoint: result.endpoint,
    network: result.network,
    fetchedAt: result.fetchedAt,
    cached: result.cached,
  };
}

function ratio(numerator, denominator) {
  const n = decimal(numerator);
  const d = decimal(denominator);
  if (!n || !d || d.number <= 0 || n.number < 0) return null;
  const number = n.number / d.number;
  if (!Number.isFinite(number)) return null;
  return { raw: null, number };
}

async function callCoinGecko(call, fn) {
  try {
    return { ok: true, call, value: await fn() };
  } catch (error) {
    if (error?.code === "MISSING_API_KEY" || error?.code === "UNAUTHORIZED" || error?.code === "INVALID_ADDRESS") {
      throw error;
    }
    return { ok: false, call, error: toPublicError(error) };
  }
}

async function callLiveLaunch(call, fn) {
  try {
    return { ok: true, call, value: await fn() };
  } catch (error) {
    if (error?.code === "INVALID_ADDRESS") throw error;
    return { ok: false, call, error: toPublicError(error) };
  }
}
