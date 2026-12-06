import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { ATTRIBUTION } from "../src/attribution.js";
import { AppError, MISSING_KEY_MESSAGE } from "../src/errors.js";
import { createDemoServer } from "../src/demo/server.js";

const SECRET = "cg-test-key-0123456789";

test("the demo serves attribution and does not echo a key", async () => {
  const services = {
    coingecko: { configured: false },
    getRadar: async () => ({
      attribution: ATTRIBUTION,
      generatedAt: "2026-12-06T12:00:00.000Z",
      launchCost: "No platform launch fee; about 0.035 SOL network costs. That network cost is not a field on GET /api/v1/fees.",
      livelaunch: {
        tokens: [],
        onCurve: [],
        graduated: [],
        sources: [],
        error: null,
      },
      fees: { fees: null, source: null, error: null },
      coingecko: {
        configured: false,
        error: { code: "MISSING_API_KEY", message: MISSING_KEY_MESSAGE, status: null },
        prices: {},
        trending: null,
        newest: null,
        priceSource: null,
      },
    }),
    getSolanaMarket: async () => {
      throw new AppError(MISSING_KEY_MESSAGE, { code: "MISSING_API_KEY" });
    },
    listSolanaPools: async () => {
      throw new AppError(MISSING_KEY_MESSAGE, { code: "MISSING_API_KEY" });
    },
    checkPriceBeforeTrade: async () => {
      throw new AppError(MISSING_KEY_MESSAGE, { code: "MISSING_API_KEY" });
    },
  };
  const server = createDemoServer(services);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    const icon = await fetch(`http://127.0.0.1:${port}/favicon.ico`);
    assert.equal(icon.status, 204);

    const page = await fetch(`http://127.0.0.1:${port}/`);
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.match(html, /Data provided by Coingecko/);
    assert.match(html, /On-chain data provided by GeckoTerminal/);
    assert.match(html, /Powered by Coingecko API/);
    assert.match(html, /\/brand\/CG-Lockup-2\.svg/);
    assert.match(html, /\/brand\/GT-Lockup\.svg/);
    assert.match(html, /no platform launch fee; about 0\.035 SOL network costs/);
    assert.equal(html.toLowerCase().includes("pump.fun"), false);

    const logo = await fetch(`http://127.0.0.1:${port}/brand/CG-Lockup-2.svg`);
    assert.equal(logo.status, 200);
    assert.match(logo.headers.get("content-type"), /image\/svg\+xml/);

    const escaped = await rawGet(port, "/brand/../../package.json");
    assert.equal(escaped.status, 404);
    assert.equal(escaped.body.includes("\"dependencies\""), false);

    const radar = await fetch(`http://127.0.0.1:${port}/api/radar?COINGECKO_API_KEY=${SECRET}`);
    const radarText = await radar.text();
    assert.equal(radar.status, 200);
    assert.equal(radarText.includes(SECRET), false);
    assert.match(radarText, /MISSING_API_KEY/);

    const market = await fetch(`http://127.0.0.1:${port}/api/market?mint=${"So11111111111111111111111111111111111111112"}`);
    const marketBody = await market.json();
    assert.equal(market.status, 503);
    assert.equal(marketBody.error.code, "MISSING_API_KEY");
    assert.equal(JSON.stringify(marketBody).includes(SECRET), false);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

function rawGet(port, path) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port, path, method: "GET" }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
}
