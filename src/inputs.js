import { assertSolanaAddress } from "./addresses.js";
import { AppError } from "./errors.js";

export function parseMarketInput(raw) {
  const body = objectInput(raw);
  return {
    mint: assertSolanaAddress(body.mint, "mint"),
    ohlcvLimit: optionalInt(body.ohlcvLimit, 12, 1, 48, "ohlcvLimit"),
    includeInactive: optionalBoolean(body.includeInactive, "includeInactive"),
  };
}

export function parsePoolInput(raw) {
  const body = objectInput(raw);
  const kind = body.kind == null || body.kind === "" ? "trending" : String(body.kind);
  if (kind !== "trending" && kind !== "new") {
    throw new AppError("kind must be trending or new.", { code: "INVALID_INPUT" });
  }
  const duration = body.duration == null || body.duration === "" ? "24h" : String(body.duration);
  if (!["1h", "6h", "24h"].includes(duration)) {
    throw new AppError("duration must be 1h, 6h, or 24h.", { code: "INVALID_INPUT" });
  }
  let minReserveUsd = null;
  if (body.minReserveUsd != null && body.minReserveUsd !== "") {
    const number = typeof body.minReserveUsd === "number" ? body.minReserveUsd : Number(body.minReserveUsd);
    if (!Number.isFinite(number) || number < 0 || number > 1e15) {
      throw new AppError("minReserveUsd must be a non-negative number.", { code: "INVALID_INPUT" });
    }
    minReserveUsd = number;
  }
  return {
    kind,
    duration,
    limit: optionalInt(body.limit, 10, 1, 20, "limit"),
    minReserveUsd,
  };
}

export function parsePretradeInput(raw) {
  const body = objectInput(raw);
  const side = String(body.side ?? "");
  if (side !== "buy" && side !== "sell") {
    throw new AppError("side must be buy or sell.", { code: "INVALID_INPUT" });
  }
  const amount = typeof body.amount === "number" ? body.amount : Number(body.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) {
    throw new AppError("amount must be a positive number up to 1e12.", { code: "INVALID_INPUT" });
  }
  let slippageBps = null;
  if (body.slippageBps != null && body.slippageBps !== "") {
    slippageBps = parseBoundedInt(body.slippageBps, 0, 10_000, "slippageBps");
  }
  return {
    mint: assertSolanaAddress(body.mint, "mint"),
    side,
    amount,
    amountText: formatDecimal(amount),
    slippageBps,
    maxGapPct: optionalNumber(body.maxGapPct, 5, 0, 100, "maxGapPct"),
    includeInactive: optionalBoolean(body.includeInactive, "includeInactive"),
  };
}

export function formatDecimal(amount) {
  const text = Object.is(amount, -0) ? "0" : String(amount);
  if (!/[eE]/.test(text)) return text;
  return amount.toFixed(12).replace(/0+$/, "").replace(/\.$/, "");
}

function objectInput(raw) {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new AppError("Expected an object of arguments.", { code: "INVALID_INPUT" });
  }
  return raw;
}

function optionalInt(value, fallback, min, max, label) {
  if (value == null || value === "") return fallback;
  return parseBoundedInt(value, min, max, label);
}

function parseBoundedInt(value, min, max, label) {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new AppError(`${label} must be an integer from ${min} to ${max}.`, { code: "INVALID_INPUT" });
  }
  return number;
}

function optionalNumber(value, fallback, min, max, label) {
  if (value == null || value === "") return fallback;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    throw new AppError(`${label} must be a number from ${min} to ${max}.`, { code: "INVALID_INPUT" });
  }
  return number;
}

function optionalBoolean(value, label) {
  if (value == null || value === "") return false;
  if (value === true || value === "true" || value === "1") return true;
  if (value === false || value === "false" || value === "0") return false;
  throw new AppError(`${label} must be true or false.`, { code: "INVALID_INPUT" });
}
