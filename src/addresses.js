/** Solana base58 public keys. Used to keep mint and pool strings out of URL paths until they match. */
import { AppError } from "./errors.js";

const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const SOL_MINT = "So11111111111111111111111111111111111111112";

export function isSolanaAddress(value) {
  return typeof value === "string" && ADDRESS_RE.test(value);
}

export function assertSolanaAddress(value, label = "address") {
  if (!isSolanaAddress(value)) {
    throw new AppError(`${label} must be a Solana base58 address (32-44 characters).`, { code: "INVALID_ADDRESS" });
  }
  return value;
}
