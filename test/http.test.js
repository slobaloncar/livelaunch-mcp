import assert from "node:assert/strict";
import test from "node:test";
import { AppError } from "../src/errors.js";
import { fetchJson } from "../src/http.js";
import { captureFetch, jsonResponse } from "./mock-http.js";

const KEY = "cg-test-key-0123456789";

test("fetchJson refuses non-https, other hosts, and query-string keys before calling fetch", async () => {
  const { fetchImpl, calls } = captureFetch(() => {
    throw new Error("fetch should not run");
  });
  await assert.rejects(
    fetchJson("http://pro-api.coingecko.com/api/v3/ping", { fetchImpl }),
    (error) => error.code === "INVALID_URL",
  );
  await assert.rejects(
    fetchJson("https://evil.example/secret", { fetchImpl }),
    (error) => error.code === "INVALID_HOST",
  );
  await assert.rejects(
    fetchJson("https://pro-api.coingecko.com/api/v3/ping?x_cg_pro_api_key=abc", { fetchImpl }),
    (error) => error.code === "INVALID_QUERY",
  );
  assert.equal(calls.length, 0);
});

test("fetchJson does not follow redirects", async () => {
  const { fetchImpl, calls } = captureFetch(() => jsonResponse(302, "", { location: "https://evil.example" }));
  await assert.rejects(
    fetchJson("https://pro-api.coingecko.com/api/v3/ping", { fetchImpl }),
    (error) => error instanceof AppError && error.code === "REDIRECT",
  );
  assert.equal(calls.length, 1);
});

test("fetchJson redacts the API key from an error body and sends it only as a header", async () => {
  const { fetchImpl, calls } = captureFetch((_url, init) => jsonResponse(500, { error: `bad ${KEY}` }));
  await assert.rejects(
    fetchJson("https://pro-api.coingecko.com/api/v3/ping", {
      fetchImpl,
      redact: [KEY],
      headers: { "x-cg-pro-api-key": KEY },
    }),
    (error) => {
      assert.equal(error.code, "UPSTREAM");
      assert.equal(error.message.includes(KEY), false);
      assert.match(error.message, /\[redacted\]/);
      return true;
    },
  );
  assert.equal(calls[0].init.headers["x-cg-pro-api-key"], KEY);
  assert.equal(String(calls[0].url).includes(KEY), false);
});

test("fetchJson stops when the body exceeds the size limit", async () => {
  const { fetchImpl } = captureFetch(() => jsonResponse(200, { padding: "x".repeat(80) }));
  await assert.rejects(
    fetchJson("https://livelaunch.fun/api/v1/fees", { fetchImpl, maxBytes: 20 }),
    (error) => error.code === "TOO_LARGE",
  );
});

test("fetchJson times out", async () => {
  const fetchImpl = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => {
      const error = new Error("timed out");
      error.name = "TimeoutError";
      reject(error);
    });
  });
  await assert.rejects(
    fetchJson("https://livelaunch.fun/api/v1/fees", { fetchImpl, timeoutMs: 20 }),
    (error) => error.code === "TIMEOUT",
  );
});
