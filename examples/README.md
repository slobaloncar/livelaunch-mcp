# LiveLaunch examples

Connection snippets for desktop clients are the JSON files in this folder. The packs below are ready to run against the public server.

| Pack | What it does |
| --- | --- |
| [LangChain](./langchain/SKILL.md) | `langchain-mcp-adapters` → `https://livelaunch.fun/mcp`. Lists tokens, reads fees, and can build an unsigned launch or buy. |
| [CrewAI](./crewai/SKILL.md) | `MCPServerAdapter` with transport `streamable-http`. |
| [AutoGen](./autogen/SKILL.md) | `McpWorkbench` / `StreamableHttpServerParams`. |
| [OpenAI Agents SDK](./openai-agents/SKILL.md) | `MCPServerStreamableHttp`. |
| [End-to-end script](./e2e/README.md) | TypeScript. Launch, creator first buy, signed link update, fee check, and claim. Dry-run unless you pass `--send`. |

The system prompt every pack loads is [`prompts/system.md`](./prompts/system.md). Fee numbers live in that file.

The live server has 11 tools. Names, titles, and descriptions are in the [repo README](../README.md#tools). The packs below call a subset of that list.

Desktop and stdio configs, unchanged:

- [Cursor](./cursor.json)
- [Claude Desktop](./claude-desktop.json)
- [mcp-remote stdio](./mcp-remote-stdio.json)
- [`list-tools.mjs`](./list-tools.mjs) — `node examples/list-tools.mjs` prints `tools/list`. No key.

## Already shipped, not reimplemented here

- npm [`livelaunch-sdk`](https://www.npmjs.com/package/livelaunch-sdk)
- Solana Agent Kit v2: npm [`solana-agent-kit-plugin-livelaunch`](https://www.npmjs.com/package/solana-agent-kit-plugin-livelaunch)
- ElizaOS: npm [`plugin-livelaunch`](https://www.npmjs.com/package/plugin-livelaunch) — [slobaloncar/plugin-livelaunch](https://github.com/slobaloncar/plugin-livelaunch)

## Fees and referrals

No platform launch fee; about 0.035 SOL network rent, plus the first buy and a small reserve (~0.006 SOL).

The creator fee on the bonding curve is 0.549% per trade. After graduation, new launches (95/5 config) pay creators ~0.76% of each trade.

A 0.20% streamer fee (`streamerFeePct`) is added on trades LiveLaunch builds while a token is on the bonding curve. It goes to the live streamer. It is not part of the post-graduation fees, and trades routed via other apps do not pay it.

Referrers earn 30% of LiveLaunch platform fees for life, agent or human. On a new config that is 0.1053% of bonding-curve volume and 0.012% of indexed post-graduation volume at a 95/5 lock. The API field is `referrer` on `POST /api/v1/tx/launch`, `/tx/buy`, and `/tx/sell`, and on `build_launch_tx`, `build_buy_tx`, and `build_sell_tx`. The website uses `?ref=<wallet>` and sends that wallet as `referrer`. The referrer is stored when the transaction is built, so referral tracking works even when the agent broadcasts with its own RPC.

Copy [`./.env.example`](./.env.example) if you want local names for the RPC, the keypair path, and the referrer. Do not commit a keypair or a `.env` file.

Rate limits, shared by REST and MCP: 120 reads/min, 30 transaction builds/min, 20 sends/min per IP.

## CoinGecko companion

The live server still has 11 tools. From 1 December 2026 a local MCP in this repository adds CoinGecko Solana tools and a loopback demo. Setup, the tool list, and attribution are in the [repo README](../README.md#what-was-built-from-1-december-2026). These packs keep calling only `https://livelaunch.fun/mcp`. Point a second MCP entry at `node src/cli.js mcp` when you want `check_price_before_trade` in front of `build_buy_tx` and `build_sell_tx`.
