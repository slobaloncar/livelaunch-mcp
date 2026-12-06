/**
 * Errors safe to show to an agent or the demo. Never attach response bodies,
 * request headers, or the CoinGecko API key.
 */

export class AppError extends Error {
  constructor(message, { code = "ERROR", status = null, retryAfter = null } = {}) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export const MISSING_KEY_MESSAGE =
  "COINGECKO_API_KEY is not set. Add it to .env (see .env.example) and restart. The key stays in this process and is sent only to https://pro-api.coingecko.com.";

export function redactSecrets(text, secrets) {
  let out = String(text ?? "");
  for (const secret of secrets) {
    if (typeof secret === "string" && secret.length >= 8 && out.includes(secret)) {
      out = out.split(secret).join("[redacted]");
    }
  }
  return out;
}

export function toPublicError(error) {
  const message = typeof error?.message === "string" && error.message
    ? error.message.slice(0, 300)
    : "Request failed.";
  return {
    code: typeof error?.code === "string" ? error.code : "ERROR",
    message,
    status: Number.isInteger(error?.status) ? error.status : null,
  };
}
