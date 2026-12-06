import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..");

test("the README and env example document the December 2026 CoinGecko work without a key", () => {
  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  assert.match(readme, /## What was built from 1 December 2026/);
  assert.match(readme, /## How Coingecko API is used/);
  assert.match(readme, /## How Solana is used/);
  assert.match(readme, /COINGECKO_API_KEY/);
  assert.match(readme, /no platform launch fee; about 0\.035 SOL network costs/);
  assert.equal(/\bpump\.fun\b/i.test(readme), false);
  assert.equal(/\bNo\.1\b/.test(readme), false);

  const example = fs.readFileSync(path.join(ROOT, ".env.example"), "utf8");
  assert.match(example, /^COINGECKO_API_KEY=$/m);
  assert.equal(/COINGECKO_API_KEY=.+/.test(example), false);
});
