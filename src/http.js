/**
 * HTTPS JSON GET with an allowlist, a timeout, and a response size cap.
 * Redirects are not followed. The caller supplies every URL; user strings
 * become path segments only after they match a Solana address.
 */
import { AppError, redactSecrets } from "./errors.js";

export const COINGECKO_HOST = "pro-api.coingecko.com";
export const LIVELAUNCH_HOST = "livelaunch.fun";

const ALLOWED_HOSTS = new Set([COINGECKO_HOST, LIVELAUNCH_HOST]);

export async function fetchJson(url, {
  fetchImpl = globalThis.fetch,
  headers = {},
  timeoutMs = 12_000,
  maxBytes = 2_000_000,
  redact = [],
  allowedHosts = ALLOWED_HOSTS,
} = {}) {
  const parsed = parseAllowedUrl(url, allowedHosts);
  const secrets = redact.filter((secret) => typeof secret === "string" && secret.length >= 8);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(parsed, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted || error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new AppError("The request timed out.", { code: "TIMEOUT" });
    }
    const message = redactSecrets(error?.message || "The request failed.", secrets).slice(0, 300);
    throw new AppError(message || "The request failed.", { code: "NETWORK" });
  } finally {
    clearTimeout(timer);
  }

  if (response.status >= 300 && response.status < 400) {
    throw new AppError("Refusing to follow a redirect.", { code: "REDIRECT", status: response.status });
  }

  const declared = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new AppError("Response exceeded the size limit.", { code: "TOO_LARGE", status: response.status });
  }

  const buffer = await readLimited(response, maxBytes);
  const text = redactSecrets(buffer.toString("utf8"), secrets);
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (response.status < 200 || response.status >= 300) {
    const retryAfter = response.headers?.get?.("retry-after");
    throw upstreamError(response.status, body, retryAfter, secrets);
  }
  if (body == null || typeof body !== "object") {
    throw new AppError("Response was not JSON.", { code: "BAD_RESPONSE", status: response.status });
  }
  return body;
}

function parseAllowedUrl(url, allowedHosts) {
  let parsed;
  try {
    parsed = url instanceof URL ? url : new URL(String(url));
  } catch {
    throw new AppError("Invalid URL.", { code: "INVALID_URL" });
  }
  if (parsed.protocol !== "https:") {
    throw new AppError("Only https URLs are requested.", { code: "INVALID_URL" });
  }
  if (parsed.username || parsed.password) {
    throw new AppError("URLs with credentials are refused.", { code: "INVALID_URL" });
  }
  if (!allowedHosts.has(parsed.hostname)) {
    throw new AppError("That host is not allowlisted.", { code: "INVALID_HOST" });
  }
  if (parsed.search.includes("x_cg_pro_api_key") || parsed.search.includes("x-cg-pro-api-key")) {
    throw new AppError("The API key is not sent in the query string.", { code: "INVALID_QUERY" });
  }
  return parsed;
}

async function readLimited(response, maxBytes) {
  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      total += chunk.length;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new AppError("Response exceeded the size limit.", { code: "TOO_LARGE", status: response.status });
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) {
    throw new AppError("Response exceeded the size limit.", { code: "TOO_LARGE", status: response.status });
  }
  return buffer;
}

function upstreamError(status, body, retryAfter, secrets) {
  let detail = extractMessage(body);
  detail = redactSecrets(detail, secrets).replace(/\s+/g, " ").trim().slice(0, 240);
  if (status === 401 || status === 403) {
    return new AppError(detail || "CoinGecko rejected the API key.", { code: "UNAUTHORIZED", status });
  }
  if (status === 404) {
    return new AppError(detail || "Not found.", { code: "NOT_FOUND", status });
  }
  if (status === 429) {
    const wait = typeof retryAfter === "string" && /^\d{1,6}$/.test(retryAfter) ? retryAfter : null;
    const message = wait
      ? `Rate limit. Retry after ${wait} seconds.`
      : "Rate limit.";
    return new AppError(detail ? `${message} ${detail}`.slice(0, 300) : message, {
      code: "RATE_LIMIT",
      status,
      retryAfter: wait,
    });
  }
  return new AppError(detail || `HTTP ${status}.`, { code: "UPSTREAM", status });
}

function extractMessage(body) {
  if (!body || typeof body !== "object") return "";
  if (typeof body.error === "string") return body.error;
  if (typeof body.message === "string") return body.message;
  const status = body.status;
  if (status && typeof status === "object" && typeof status.error_message === "string") {
    return status.error_message;
  }
  return "";
}
