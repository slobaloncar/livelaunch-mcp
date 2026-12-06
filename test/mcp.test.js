import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { SOL_MINT } from "../src/addresses.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("the local MCP lists the CoinGecko tools and fails clearly without a key", async () => {
  const transport = new StdioClientTransport({
    command: "node",
    args: ["src/cli.js", "mcp"],
    cwd: ROOT,
    stderr: "pipe",
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME ?? "/tmp",
      COINGECKO_API_KEY: "",
    },
  });
  const client = new Client({ name: "livelaunch-test", version: "0.0.0" });
  try {
    await client.connect(transport);
    const listed = await client.listTools();
    assert.deepEqual(listed.tools.map((tool) => tool.name), [
      "get_solana_market",
      "list_solana_pools",
      "check_price_before_trade",
    ]);
    const missing = await client.callTool({
      name: "get_solana_market",
      arguments: { mint: SOL_MINT },
    });
    assert.equal(missing.isError, true);
    const text = missing.content?.map((part) => part.text).join("\n") ?? "";
    assert.match(text, /COINGECKO_API_KEY/);
    assert.equal(text.includes("x-cg-pro-api-key"), false);

    const bad = await client.callTool({
      name: "list_solana_pools",
      arguments: { kind: "nope" },
    });
    assert.equal(bad.isError, true);
  } finally {
    await client.close();
  }
});
