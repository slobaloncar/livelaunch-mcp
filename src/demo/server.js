/**
 * Local demo page. CoinGecko is called only from this process.
 * Binds to 127.0.0.1 and does not send CORS headers.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { demoPort } from "../env.js";
import { createServices } from "../services.js";

const PUBLIC_DIR = path.resolve(import.meta.dirname, "public");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

export function createDemoServer(services = createServices()) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (req.method !== "GET" && req.method !== "HEAD") {
        sendJson(res, 405, { error: { code: "METHOD", message: "GET only." } });
        return;
      }
      if (url.pathname === "/api/health") {
        sendJson(res, 200, { ok: true, coingeckoConfigured: Boolean(services.coingecko.configured) });
        return;
      }
      if (url.pathname === "/api/radar") {
        sendJson(res, 200, await services.getRadar());
        return;
      }
      if (url.pathname === "/api/market") {
        sendJson(res, 200, await services.getSolanaMarket({
          mint: url.searchParams.get("mint") ?? "",
          ohlcvLimit: url.searchParams.get("ohlcvLimit") ?? "",
          includeInactive: url.searchParams.get("includeInactive") ?? "",
        }));
        return;
      }
      if (url.pathname === "/api/pools") {
        sendJson(res, 200, await services.listSolanaPools({
          kind: url.searchParams.get("kind") ?? "",
          duration: url.searchParams.get("duration") ?? "",
          limit: url.searchParams.get("limit") ?? "",
          minReserveUsd: url.searchParams.get("minReserveUsd") ?? "",
        }));
        return;
      }
      if (url.pathname === "/api/pretrade") {
        sendJson(res, 200, await services.checkPriceBeforeTrade({
          mint: url.searchParams.get("mint") ?? "",
          side: url.searchParams.get("side") ?? "",
          amount: url.searchParams.get("amount") ?? "",
          slippageBps: url.searchParams.get("slippageBps") ?? "",
          maxGapPct: url.searchParams.get("maxGapPct") ?? "",
          includeInactive: url.searchParams.get("includeInactive") ?? "",
        }));
        return;
      }
      if (url.pathname === "/favicon.ico") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (url.pathname.startsWith("/api/")) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Unknown API path." } });
        return;
      }
      serveStatic(res, url.pathname, req.method === "HEAD");
    } catch (error) {
      const status = statusFor(error);
      sendJson(res, status, {
        error: {
          code: error?.code || "ERROR",
          message: typeof error?.message === "string" ? error.message.slice(0, 300) : "Request failed.",
        },
      });
    }
  });
}

export function startDemo(services = createServices(), port = demoPort()) {
  const server = createDemoServer(services);
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      const bound = typeof address === "object" && address ? address.port : port;
      console.log(`Curve radar demo at http://127.0.0.1:${bound}`);
      resolve(server);
    });
  });
}

function serveStatic(res, pathname, head) {
  const file = resolvePublic(pathname);
  if (!file) {
    sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Not found." } });
    return;
  }
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Not found." } });
    return;
  }
  if (!stat.isFile()) {
    sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Not found." } });
    return;
  }
  const ext = path.extname(file);
  const type = TYPES[ext] ?? "application/octet-stream";
  const headers = {
    "content-type": type,
    "content-length": stat.size,
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'self'; img-src 'self' https:; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  };
  res.writeHead(200, headers);
  if (head) {
    res.end();
    return;
  }
  fs.createReadStream(file).pipe(res);
}

function resolvePublic(pathname) {
  const requested = pathname === "/" ? "/index.html" : pathname;
  if (!requested.startsWith("/") || requested.includes("\0")) return null;
  const file = path.resolve(PUBLIC_DIR, `.${requested}`);
  if (file !== PUBLIC_DIR && !file.startsWith(`${PUBLIC_DIR}${path.sep}`)) return null;
  return file;
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
  });
  res.end(payload);
}

function statusFor(error) {
  switch (error?.code) {
    case "MISSING_API_KEY":
      return 503;
    case "INVALID_ADDRESS":
    case "INVALID_INPUT":
    case "INVALID_PATH":
    case "INVALID_QUERY":
    case "INVALID_URL":
      return 400;
    case "NOT_FOUND":
      return 404;
    case "RATE_LIMIT":
      return 429;
    case "TIMEOUT":
      return 504;
    case "UNAUTHORIZED":
      return 502;
    default:
      return error?.status && error.status >= 400 && error.status < 500 ? 400 : 502;
  }
}
