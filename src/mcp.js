/**
 * Local stdio MCP. The remote LiveLaunch server at https://livelaunch.fun/mcp
 * is a separate process and is not modified here.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createServices } from "./services.js";

const INSTRUCTIONS = [
  "LiveLaunch CoinGecko companion for Solana on-chain data.",
  "get_solana_market and list_solana_pools read CoinGecko on-chain endpoints for network id solana.",
  "Call check_price_before_trade before build_buy_tx or build_sell_tx on the separate LiveLaunch MCP at https://livelaunch.fun/mcp.",
  "Quote every number from the tool source fields. If a field is null, say that API did not return it.",
  "Do not invent prices, volumes, or fees.",
  "Do not send a private key, seed phrase, or signed transaction.",
  "Launching on LiveLaunch has no platform launch fee; about 0.035 SOL network costs.",
  "This is not financial advice.",
].join(" ");

const address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Expected a Solana base58 address.");
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

export function createMcpServer(services = createServices()) {
  const server = new McpServer(
    { name: "livelaunch-coingecko", version: "0.1.0" },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    "get_solana_market",
    {
      title: "Solana market due diligence",
      description: "CoinGecko on-chain due diligence for one Solana mint: token price, 24h volume, total reserve, top pool, 5-minute OHLCV, recent trades, and token info (GT score, holders, mint authority, freeze authority) when CoinGecko returns those fields. Attaches the LiveLaunch public token when the mint is listed there (priceSol, curve progress, isMigrated, currentFeeBps, protectionEndsAt). Every figure has a source endpoint. Does not build a transaction. Data provided by Coingecko. On-chain data provided by GeckoTerminal.",
      inputSchema: z.object({
        mint: address.describe("Solana token mint."),
        ohlcvLimit: z.number().int().min(1).max(48).optional().describe("Candles from the top pool. Default 12."),
        includeInactive: z.boolean().optional().describe("Pass include_inactive_source=true to CoinGecko. Default false."),
      }),
      annotations: readOnly,
    },
    async (args) => run(() => services.getSolanaMarket(args)),
  );

  server.registerTool(
    "list_solana_pools",
    {
      title: "Scout Solana pools",
      description: "CoinGecko Solana pool scout. kind=trending calls /onchain/networks/solana/trending_pools (duration 1h, 6h, or 24h). kind=new calls /onchain/networks/solana/new_pools. Optional minReserveUsd drops pools whose reserve_in_usd is below that caller threshold. Order is CoinGecko's order. On-chain data provided by GeckoTerminal.",
      inputSchema: z.object({
        kind: z.enum(["trending", "new"]).optional().describe("Default trending."),
        duration: z.enum(["1h", "6h", "24h"]).optional().describe("Trending window. Ignored for kind=new. Default 24h."),
        limit: z.number().int().min(1).max(20).optional().describe("Rows to return after the optional reserve filter. Default 10."),
        minReserveUsd: z.number().nonnegative().optional().describe("Caller threshold for reserve_in_usd. Pools below it are omitted."),
      }),
      annotations: readOnly,
    },
    async (args) => run(() => services.listSolanaPools(args)),
  );

  server.registerTool(
    "check_price_before_trade",
    {
      title: "Price check before a LiveLaunch trade",
      description: "Call before build_buy_tx or build_sell_tx on https://livelaunch.fun/mcp. Compares the LiveLaunch bonding-curve quote with the CoinGecko on-chain USD price. Buy amount is SOL. Sell amount is tokens. Verdict wait_for_protection when protectionEndsAt is in the future. Verdict graduated_off_curve when LiveLaunch reports isMigrated. Verdict cannot_compare when CoinGecko has no positive USD price for the mint: the result explains that, returns whatever CoinGecko fields did come back, and if a SOL price came back includes the curve execution price in USD (quote times that SOL price, not a CoinGecko mint price). Does not build, sign, or broadcast. Data provided by Coingecko. On-chain data provided by GeckoTerminal.",
      inputSchema: z.object({
        mint: address.describe("Solana token mint."),
        side: z.enum(["buy", "sell"]),
        amount: z.number().positive().max(1e12).describe("SOL in for a buy. Token amount for a sell."),
        slippageBps: z.number().int().min(0).max(10_000).optional().describe("Passed to the LiveLaunch quote. Omit to use that API's default."),
        maxGapPct: z.number().min(0).max(100).optional().describe("Caller threshold for the absolute gap percent. Default 5."),
        includeInactive: z.boolean().optional().describe("Pass include_inactive_source=true to CoinGecko. Default false."),
      }),
      annotations: readOnly,
    },
    async (args) => run(() => services.checkPriceBeforeTrade(args)),
  );

  return server;
}

export async function startMcp(services = createServices()) {
  const server = createMcpServer(services);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}

async function run(fn) {
  try {
    const data = await fn();
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
  } catch (error) {
    const payload = {
      error: {
        code: error?.code || "ERROR",
        message: typeof error?.message === "string" ? error.message.slice(0, 300) : "Request failed.",
      },
    };
    return {
      isError: true,
      content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    };
  }
}
