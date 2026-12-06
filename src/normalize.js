/** Map CoinGecko on-chain JSON into labeled fields. Raw strings are kept. Nothing here is estimated. */
import { isSolanaAddress } from "./addresses.js";

export function decimal(value) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return { raw: String(value), number: value };
  }
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw)) return null;
  const number = Number(raw);
  if (!Number.isFinite(number)) return null;
  return { raw, number };
}

export function interpretAuthority(raw, present) {
  if (!present) {
    return {
      raw: null,
      active: null,
      note: "CoinGecko did not return this field.",
    };
  }
  if (raw == null) {
    return { raw: null, active: false, note: "CoinGecko returned null." };
  }
  if (typeof raw === "boolean") {
    return { raw, active: raw, note: "Boolean as returned by CoinGecko." };
  }
  if (typeof raw !== "string") {
    return { raw, active: null, note: "CoinGecko returned a value this client does not classify." };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { raw, active: false, note: "CoinGecko returned an empty string." };
  const lower = trimmed.toLowerCase();
  if (["none", "null", "disabled", "false", "no", "revoked"].includes(lower)) {
    return { raw, active: false, note: "Classified inactive from the CoinGecko string." };
  }
  return {
    raw,
    active: true,
    note: "Non-empty authority string from CoinGecko. active means the field was present, not a separate RPC read.",
  };
}

export function normalizeToken(payload) {
  const attributes = payload?.data?.attributes ?? {};
  const included = indexIncluded(payload?.included);
  const top = topPool(payload, included);
  return {
    address: attributes.address ?? null,
    name: attributes.name ?? null,
    symbol: attributes.symbol ?? null,
    decimals: attributes.decimals ?? null,
    coingeckoCoinId: safeCoinId(attributes.coingecko_coin_id),
    priceUsd: stringOrNull(attributes.price_usd),
    fdvUsd: stringOrNull(attributes.fdv_usd),
    marketCapUsd: stringOrNull(attributes.market_cap_usd),
    totalReserveUsd: stringOrNull(attributes.total_reserve_in_usd),
    volumeUsd24h: stringOrNull(attributes.volume_usd?.h24),
    lastTradeTimestamp: attributes.last_trade_timestamp ?? null,
    launchpadDetails: attributes.launchpad_details ?? null,
    topPool: top,
  };
}

export function normalizeTokenInfo(payload) {
  const attributes = payload?.data?.attributes ?? {};
  const hasMint = Object.prototype.hasOwnProperty.call(attributes, "mint_authority");
  const hasFreeze = Object.prototype.hasOwnProperty.call(attributes, "freeze_authority");
  return {
    address: attributes.address ?? null,
    name: attributes.name ?? null,
    symbol: attributes.symbol ?? null,
    coingeckoCoinId: safeCoinId(attributes.coingecko_coin_id),
    gtScore: attributes.gt_score ?? null,
    gtScoreDetails: attributes.gt_score_details ?? null,
    gtVerified: attributes.gt_verified ?? null,
    categories: Array.isArray(attributes.categories) ? attributes.categories : null,
    holders: attributes.holders ?? null,
    holdersNote: "CoinGecko marks holders data as beta.",
    mintAuthority: interpretAuthority(attributes.mint_authority, hasMint),
    freezeAuthority: interpretAuthority(attributes.freeze_authority, hasFreeze),
    isHoneypot: Object.prototype.hasOwnProperty.call(attributes, "is_honeypot") ? attributes.is_honeypot : null,
    launchpadDetails: attributes.launchpad_details ?? null,
  };
}

export function normalizePools(payload, { minReserveUsd = null, limit = 10 } = {}) {
  const included = indexIncluded(payload?.included);
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  const normalized = rows.map((pool) => normalizePool(pool, included, minReserveUsd));
  const filtered = minReserveUsd == null ? normalized : normalized.filter((row) => row.reserveFilter.keep);
  return {
    pools: filtered.slice(0, limit),
    totalReturned: rows.length,
    droppedByReserveThreshold: minReserveUsd == null ? 0 : normalized.length - filtered.length,
  };
}

export function normalizeOhlcv(payload, limit) {
  const list = payload?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) return [];
  const candles = [];
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 6) continue;
    candles.push({
      timestamp: row[0],
      open: row[1],
      high: row[2],
      low: row[3],
      close: row[4],
      volume: row[5],
    });
    if (candles.length >= limit) break;
  }
  return candles;
}

export function normalizeTrades(payload, limit = 8) {
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  return rows.slice(0, limit).map((trade) => {
    const attributes = trade?.attributes ?? {};
    return {
      blockTimestamp: attributes.block_timestamp ?? null,
      kind: attributes.kind ?? null,
      volumeInUsd: attributes.volume_in_usd ?? null,
      priceFromInUsd: attributes.price_from_in_usd ?? null,
      priceToInUsd: attributes.price_to_in_usd ?? null,
      fromTokenAmount: attributes.from_token_amount ?? null,
      toTokenAmount: attributes.to_token_amount ?? null,
      fromTokenAddress: attributes.from_token_address ?? null,
      toTokenAddress: attributes.to_token_address ?? null,
      txHash: attributes.tx_hash ?? null,
      isAnomalous: attributes.is_anomalous ?? null,
    };
  });
}

export function priceMap(payload) {
  const attributes = payload?.data?.attributes ?? {};
  return {
    tokenPrices: attributes.token_prices ?? {},
    marketCapUsd: attributes.market_cap_usd ?? {},
    h24VolumeUsd: attributes.h24_volume_usd ?? {},
    h24PriceChangePercentage: attributes.h24_price_change_percentage ?? {},
    totalReserveUsd: attributes.total_reserve_in_usd ?? {},
    lastTradeTimestamp: attributes.last_trade_timestamp ?? {},
  };
}

export function lookupAddress(map, address) {
  if (!map || typeof map !== "object") return null;
  if (Object.prototype.hasOwnProperty.call(map, address)) return map[address];
  return null;
}

export function geckoTerminalPoolUrl(address) {
  if (!isSolanaAddress(address)) return null;
  return `https://www.geckoterminal.com/solana/pools/${address}?utm_source=livelaunch&utm_medium=referral`;
}

export function geckoTerminalTokenUrl(address) {
  if (!isSolanaAddress(address)) return null;
  return `https://www.geckoterminal.com/solana/tokens/${address}?utm_source=livelaunch&utm_medium=referral`;
}

function normalizePool(pool, included, minReserveUsd) {
  const attributes = pool?.attributes ?? {};
  const base = tokenRef(pool?.relationships?.base_token, included);
  const quote = tokenRef(pool?.relationships?.quote_token, included);
  const dexRel = pool?.relationships?.dex?.data;
  const dexItem = dexRel?.id ? included.get(dexRel.id) : null;
  const address = typeof attributes.address === "string" ? attributes.address : null;
  return {
    poolAddress: address,
    name: attributes.name ?? null,
    dex: {
      id: dexRel?.id ?? null,
      name: dexItem?.attributes?.name ?? null,
    },
    baseToken: base,
    quoteToken: quote,
    priceUsd: stringOrNull(attributes.base_token_price_usd),
    reserveUsd: stringOrNull(attributes.reserve_in_usd),
    fdvUsd: stringOrNull(attributes.fdv_usd),
    marketCapUsd: stringOrNull(attributes.market_cap_usd),
    volumeUsd: attributes.volume_usd ?? null,
    priceChangePercentage: attributes.price_change_percentage ?? null,
    transactions: attributes.transactions ?? null,
    poolCreatedAt: attributes.pool_created_at ?? null,
    reserveFilter: reserveFilter(attributes.reserve_in_usd, minReserveUsd),
    geckoterminalUrl: geckoTerminalPoolUrl(address),
  };
}

function reserveFilter(reserveRaw, minReserveUsd) {
  const parsed = decimal(reserveRaw);
  if (minReserveUsd == null) {
    return { keep: true, applied: false, reserveUsd: parsed?.raw ?? null };
  }
  if (!parsed) {
    return {
      keep: true,
      applied: false,
      reserveUsd: null,
      note: "reserve_in_usd was missing or not a number, so the caller threshold was not applied.",
    };
  }
  const below = parsed.number < minReserveUsd;
  return {
    keep: !below,
    applied: true,
    belowCallerThreshold: below,
    reserveUsd: parsed.raw,
    thresholdUsd: minReserveUsd,
    note: "belowCallerThreshold compares CoinGecko reserve_in_usd with the caller threshold.",
  };
}

function topPool(payload, included) {
  const rel = payload?.data?.relationships?.top_pools?.data;
  const first = Array.isArray(rel) ? rel[0] : null;
  const item = first?.id ? included.get(first.id) : null;
  const pool = item?.type === "pool" ? item : [...included.values()].find((entry) => entry?.type === "pool");
  if (!pool) return null;
  return normalizePool(pool, included, null);
}

function tokenRef(relationship, included) {
  const id = relationship?.data?.id;
  if (!id) return null;
  const item = included.get(id);
  const fromAttribute = item?.attributes?.address;
  const address = typeof fromAttribute === "string" ? fromAttribute : addressFromId(id);
  return {
    address,
    name: item?.attributes?.name ?? null,
    symbol: item?.attributes?.symbol ?? null,
  };
}

function addressFromId(id) {
  if (typeof id !== "string" || !id.startsWith("solana_")) return null;
  const address = id.slice("solana_".length);
  return isSolanaAddress(address) ? address : null;
}

function indexIncluded(included) {
  const map = new Map();
  if (!Array.isArray(included)) return map;
  for (const item of included) {
    if (item && typeof item.id === "string") map.set(item.id, item);
  }
  return map;
}

function stringOrNull(value) {
  if (value == null || value === "") return null;
  return typeof value === "string" || typeof value === "number" ? value : null;
}

function safeCoinId(value) {
  if (typeof value !== "string") return null;
  return /^[a-z0-9-]+$/.test(value) ? value : null;
}
