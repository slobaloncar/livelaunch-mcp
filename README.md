# LiveLaunch MCP

**Demo video (2 min 15 s, captions, no audio):** [docs/demo/livelaunch-coingecko-demo.mp4](https://github.com/slobaloncar/livelaunch-mcp/blob/main/docs/demo/livelaunch-coingecko-demo.mp4). It shows the Curve radar with real CoinGecko trending and new Solana pools, a mint lookup with real data, the price check, and an MCP client listing and calling the 3 tools. Recorded 8 December 2026 with a CoinGecko key that is not shown anywhere in the video. Jump to [For judges](#for-judges).

Remote MCP server for [LiveLaunch](https://livelaunch.fun), a Solana token launchpad on [Meteora Dynamic Bonding Curve](https://livelaunch.fun). Tokens graduate to Meteora DAMM v2.

The live server at the URL below is unchanged: 11 tools, no API key, unsigned transactions only. This repository does not contain the LiveLaunch app or private keys.

From 1 December 2026 the clone also runs a local CoinGecko companion. Setup is the next section. The remote server at `https://livelaunch.fun/mcp` is still the 11-tool MCP described under [Tools](#tools).

## For judges

Quickstart, in order of effort:

1. **No key needed.** The remote LiveLaunch MCP at `https://livelaunch.fun/mcp` (11 tools) has no auth. In a clone, `npm install && npm test` runs 24 tests with a mock `fetch`. They do not call CoinGecko and do not read a key.
2. **The 3 CoinGecko tools and the demo need a CoinGecko key.** A free Analyst key (the Long Tail hackathon access form) is enough. Run `cp .env.example .env`, put the key in `COINGECKO_API_KEY`, then `npm run demo` and open http://127.0.0.1:8787, or `npm start` for the stdio MCP (`get_solana_market`, `list_solana_pools`, `check_price_before_trade`). Never commit `.env`.
3. **Without a key** the demo still starts and loads LiveLaunch's fees and tokens. Every CoinGecko panel and tool fails with `MISSING_API_KEY`. There is no mock or canned CoinGecko data in the demo; that is deliberate.

Why `check_price_before_trade` can return `cannot_compare` for a LiveLaunch curve token: the gap needs a CoinGecko USD price for the mint, and a token still on the bonding curve may not have one. On 8 December 2026 CoinGecko's on-chain price endpoint returned no USD price for either listed LiveLaunch token (EAC and STA), although it lists a reserve for them. The tool then says `cannot_compare` and explains that the mint has no CoinGecko USD price. It shows the LiveLaunch quote, the CoinGecko SOL price, any other CoinGecko fields that were returned (such as reserve or 24h volume), and the curve execution price in USD when that SOL price is present. That USD figure is the curve quote times the CoinGecko SOL price. It is not a CoinGecko price for the mint, and `gapPct` stays unset. It builds no transaction. It does not invent a token price. When a mint has both a LiveLaunch quote and a CoinGecko price, it computes `gapPct` and returns `within_gap` or `gap_too_wide`. The test `price check flags a wide gap` shows that math with mock fixture numbers, not live data, and the video shows it. A mint CoinGecko prices but LiveLaunch does not list (for example JUP) returns `not_on_livelaunch`.

## Try it in 60 seconds

No CoinGecko key is required for this path.

```bash
git clone https://github.com/slobaloncar/livelaunch-mcp.git
cd livelaunch-mcp
npm install
npm test
npm run demo
```

Open http://127.0.0.1:8787. LiveLaunch fees and on-curve tokens load from the public API. CoinGecko panels say `MISSING_API_KEY` until you set `COINGECKO_API_KEY` in `.env` (see [Setup](#setup)) and restart.

## What was built from 1 December 2026

Before this date the repository was connection docs for the remote LiveLaunch MCP (the 11 tools, the DeepSeek Harness bundle, and the registry file `server.json`). That remote server is not modified here. `server.json` still points at `https://livelaunch.fun/mcp`. Merging this work does not publish a new registry entry.

The new work is a local companion an agent can run beside that server:

- `src/coingecko.js` calls the CoinGecko Pro API for Solana on-chain data. The key stays in the process.
- `src/livelaunch.js` reads the public LiveLaunch API (no key) for curve status, quotes, and the fee schedule.
- Three stdio MCP tools in `src/mcp.js`: `get_solana_market`, `list_solana_pools`, and `check_price_before_trade`.
- A local demo at `npm run demo` (Curve radar) that uses the same functions and shows CoinGecko and GeckoTerminal attribution.
- Mock-HTTP tests in `test/`. They do not call CoinGecko and do not read a real key.

`check_price_before_trade` is the step before `build_buy_tx` or `build_sell_tx` on the remote MCP. It does not build, sign, or broadcast.

## Setup

Node.js 20 or newer.

```bash
git clone https://github.com/slobaloncar/livelaunch-mcp.git
cd livelaunch-mcp
npm install
cp .env.example .env
```

Edit `.env` so `COINGECKO_API_KEY` is your Pro or Analyst key. Do not commit `.env`. The demo API host rejects a Pro key; this server always uses `https://pro-api.coingecko.com`.

```bash
npm test
npm run demo
```

Open http://127.0.0.1:8787 . The page binds to loopback and does not send the key to the browser.

The stdio MCP for Cursor, Claude Desktop, or any client that can spawn a process:

```bash
npm start
```

That is `node src/cli.js mcp`. It reads `.env` from the repository root even if the client starts the process elsewhere. Keep the remote LiveLaunch server configured as well. A copy of both entries is in [`examples/cursor-coingecko.json`](./examples/cursor-coingecko.json). Use an absolute path to `src/cli.js` in the client config. Do not put the key in that JSON file; leave it in `.env`.

```json
{
  "mcpServers": {
    "livelaunch": {
      "url": "https://livelaunch.fun/mcp"
    },
    "livelaunch-coingecko": {
      "command": "node",
      "args": ["/absolute/path/to/livelaunch-mcp/src/cli.js", "mcp"]
    }
  }
}
```

`npm test` and GitHub Actions do not need `COINGECKO_API_KEY`. The tests pass a mock `fetch`.

The DeepSeek Harness bundle in this repo still mounts only the remote 11-tool server. It does not start the CoinGecko process, because that process needs the key on your machine.

## How Coingecko API is used

The companion is a server-side client. `COINGECKO_API_KEY` is sent only as the header `x-cg-pro-api-key` to `https://pro-api.coingecko.com/api/v3`. It is not a query parameter, not written to logs, and not included in tool or demo JSON. Requests are https GET, with a 12 second timeout, a 2 MB body cap, and no redirect following. Paths are built by this code. A mint or pool must match a Solana base58 address before it is placed in a path.

Network id for every on-chain call is `solana`. Endpoints:

| Tool or page | CoinGecko path |
| --- | --- |
| `get_solana_market`, demo mint lookup | `/onchain/networks/solana/tokens/{mint}?include=top_pools` |
| same | `/onchain/networks/solana/tokens/{mint}/info` |
| same, for the top pool | `/onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=5&currency=usd` |
| same | `/onchain/networks/solana/pools/{pool}/trades` (`per_page=8`; if that parameter is rejected the client retries without it and keeps 8 trades) |
| `list_solana_pools` kind `trending`, demo | `/onchain/networks/solana/trending_pools?include=base_token,quote_token,dex&duration=1h\|6h\|24h` |
| `list_solana_pools` kind `new`, demo | `/onchain/networks/solana/new_pools?include=base_token,quote_token,dex` |
| `check_price_before_trade`, demo prices | `/onchain/simple/networks/solana/token_price/{addresses}` with market cap, 24h volume, 24h change, and total reserve |

Responses are cached in memory: prices and trades 15 seconds, token and pool lists 30 seconds, OHLCV 60 seconds, token info 5 minutes. A missing key fails the tool with `MISSING_API_KEY` before any request. `401` and `403` fail the tool. A mint CoinGecko does not index is returned as an empty field plus the error for that call, not as a made-up price.

Tool JSON includes `attribution` with "Data provided by Coingecko", "On-chain data provided by GeckoTerminal", and "Powered by Coingecko API", plus the endpoint and `fetchedAt` for each call. The demo shows the official CoinGecko and GeckoTerminal lockups, unmodified, next to those phrases. Guidance: [CoinGecko attribution](https://brand.coingecko.com/resources/attribution-guide).

## How Solana is used

Solana is the chain the tools query. CoinGecko's on-chain network id is `solana` (not an asset-platform id). Mints and pools are Solana addresses. Pool and token links point at `geckoterminal.com/solana/...`.

LiveLaunch is the Solana launchpad on Meteora Dynamic Bonding Curve. The companion reads `https://livelaunch.fun/api/v1/tokens`, `/tokens/{mint}`, `/quote`, and `/fees` with no key. Those fields (curve progress, `isMigrated`, `priceSol`, `currentFeeBps`, `protectionEndsAt`, quote `expectedOutUi` and `executionPriceSol`) are labeled `provider: "livelaunch"`.

`check_price_before_trade` is the gate in front of the remote tools `build_buy_tx` and `build_sell_tx`:

- Buy `amount` is SOL. Sell `amount` is tokens.
- The gap is `(executionPriceSol × CoinGecko SOL price − CoinGecko token price) / CoinGecko token price × 100`. SOL is the wrapped SOL mint `So11111111111111111111111111111111111111112`. The formula and both inputs are in the tool result.
- `wait_for_protection` when `protectionEndsAt` is a unix time in the future.
- `graduated_off_curve` when LiveLaunch reports `isMigrated`. Those build tools only trade the bonding curve. The CoinGecko pool price is the on-chain figure for a graduated mint.
- `gap_too_wide` when the absolute gap exceeds the caller threshold (`maxGapPct`, default 5). The threshold is the caller's, not a CoinGecko score.
- The tool never builds a transaction and never asks for a private key. Signing stays on the existing LiveLaunch flow.

Launch cost, when this repo mentions it: no platform launch fee; about 0.035 SOL network costs. Fee percents on the demo come from `GET /api/v1/fees` at request time. They are not hardcoded in the page.

## Screenshots

Captured 6 December 2026 from `npm run demo` with a CoinGecko Pro key. LiveLaunch rows and the fee schedule are from the public API. CoinGecko panels show live on-chain Solana data from the Pro API. Attribution stays along the bottom of each frame.

![Curve radar: LiveLaunch fee schedule and on-curve tokens, CoinGecko reserve figures on those rows, ten trending 24h Solana pools, attribution along the bottom](docs/screenshots/radar.png)

The radar shows the live fee schedule (pool fee 1.125%, or 112.5 bps; on the curve, creator 0.549%, platform 0.351%, Meteora 0.225%; after graduation, creator 0.76%, platform 0.04%, Meteora 0.2%; streamer fee 0.2%), the two tokens then on the curve (EAC and STA), and CoinGecko's trending 24h Solana pools with USD price, reserve, 24h volume and 24h change. CoinGecko returned a reserve USD for both LiveLaunch mints but not a USD price or 24h change, so those two columns read "not returned". There were no graduated LiveLaunch tokens in this response.

![Mint lookup for Jupiter (JUP) with live CoinGecko market data, the JUP/SOL top pool, holder count, and recent OHLCV candles](docs/screenshots/due-diligence.png)

The due-diligence shot is a mint lookup for Jupiter (`JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN`). LiveLaunch had no graduated token with a CoinGecko pool, and the two on-curve mints returned no CoinGecko USD price or top pool, so this frame uses JUP. It shows name, symbol, price USD, 24h volume, reserve, market cap, FDV, the JUP/SOL top pool, GT score, holders, mint and freeze authority, a GeckoTerminal link, recent OHLCV, and CoinGecko source lines.

![Price check of a 0.1 SOL buy on the LiveLaunch STA curve token, with the cannot_compare verdict, LiveLaunch quote, SOL USD price, and gap formula](docs/screenshots/price-check.png)

The price-check shot is a 0.1 SOL buy on StreamAgent (STA, `DC7kKZ3WWZHQ7Lhsx259exFuMJ9N8SdDT8Gp3XT3aA1V`) with a 5% max gap. The LiveLaunch quote returns an expected out, a min out, and a 1.125% pool fee, and CoinGecko returns a SOL price USD. Because CoinGecko did not return a USD price for the STA mint, the verdict is `cannot_compare`, Gap % is "not returned", and the gap formula is still shown. This page does not build a transaction.

To capture your own: run `npm run demo` with `COINGECKO_API_KEY` set, open http://127.0.0.1:8787, submit a mint and a buy amount, and save the radar, the due-diligence result, and the price-check verdict.

## Connect

| | |
| --- | --- |
| Endpoint | `https://livelaunch.fun/mcp` |
| Transport | Streamable HTTP, stateless |
| Auth | None. No API key. |
| Protocol | MCP (`2025-06-18` advertised; also `2025-11-25`, `2025-03-26`) |

`https://livelaunch.vercel.app` is the same deployment and remains a working alias.

Discovery files on the live site:

- [Agents guide](https://livelaunch.fun/agents)
- [REST docs](https://livelaunch.fun/developers)
- [OpenAPI](https://livelaunch.fun/openapi.json)
- [llms.txt](https://livelaunch.fun/llms.txt)
- [MCP server card](https://livelaunch.fun/mcp/server-card)
- [`.well-known/mcp.json`](https://livelaunch.fun/.well-known/mcp.json)

### Cursor, Claude Desktop, VS Code

Cursor:

```json
{
  "mcpServers": {
    "livelaunch": {
      "url": "https://livelaunch.fun/mcp"
    }
  }
}
```

Claude Desktop / clients that want an explicit HTTP type:

```json
{
  "mcpServers": {
    "livelaunch": {
      "type": "http",
      "url": "https://livelaunch.fun/mcp"
    }
  }
}
```

Copies of these configs are in [`examples/`](./examples).

### stdio fallback

If a client only speaks stdio, use [`mcp-remote`](https://www.npmjs.com/package/mcp-remote):

```bash
npx mcp-remote https://livelaunch.fun/mcp
```

```json
{
  "mcpServers": {
    "livelaunch": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://livelaunch.fun/mcp"]
    }
  }
}
```

### DeepSeek Harness

LiveLaunch is a remote MCP server. In [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) there is no separate `mcp.json` for the official client: each server is one `@deepseek-ai/dsh-mcp-client` row in the profile patch.

1. Install the official MCP client into your profile. Pin it to your `dsh` version — the npm `latest` tag can lag behind the harness:

```bash
dsh --version
dsh plugin --profile web add @deepseek-ai/dsh-mcp-client@<your-dsh-version>
```

2. Add this to `~/.dsh/cordis.patch.yml` (or the project's `.dsh/cordis.patch.yml`). A copy lives at [`cordis.patch.yml`](./cordis.patch.yml):

```yaml
- insert:
    - id: mcp-livelaunch
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: livelaunch
        transport: streamable-http
        url: https://livelaunch.fun/mcp
        failOnStartupError: false
```

3. Restart `dsh web` (or your profile). Tools appear as `mcp__livelaunch__*`. The live server has 11 tools; the names, titles, and descriptions are in [Tools](#tools). Confirm the row with `dsh --profile web --dump-config`. Swap `web` for your profile name if you use another one.

This repository is also a config-only DSH bundle (`dsh.bundle` in `package.json`). After the official MCP client is installed in the profile, you can add the same row with:

```bash
dsh plugin --profile web add github:slobaloncar/livelaunch-mcp
```

There is no build script, so a GitHub install does not need a `prepare` allowlist. LiveLaunch never takes a private key; transaction tools return unsigned transactions only.

## Tools

11 tools, in the order returned by a live `tools/list` on 29 November 2026. Titles and descriptions are the server's strings. Read tools return data only. `upload_image` stores an image and does not build a transaction. The `build_*` tools return an **unsigned** transaction; they do not broadcast.

| Tool | Title | Kind | Description |
| --- | --- | --- | --- |
| `get_health` | Health | Read | API and Solana RPC health: slot, version, and the LiveLaunch config addresses. No transaction is built. |
| `list_tokens` | List tokens | Read | Publicly listed LiveLaunch tokens. Mainnet test tokens and admin-hidden tokens are omitted. Each row includes mint, pool, price, market cap, curve progress, currentFeeBps, and protectionEndsAt. A hidden token is still available from get_token. |
| `get_token` | Get token | Read | One LiveLaunch token, including a test token that is hidden from lists. Price, market cap, curve progress, current fee, launch protection, creator links, and unclaimed creator fees. testToken is true when it is off public lists. Read currentFeeBps and protectionEndsAt before trading. |
| `get_fees` | Fee schedule | Read | Fee model read from the live new-launch config, including the bonding-curve fee, launch protection, the Meteora / creator / platform split, streamerFeePct, and graduated (that config's locked LP). A config created from /admin locks graduated LP 95% creator / 5% platform: of the 1% DAMM v2 fee, Meteora keeps 0.20%, and of the 0.80% LP fee the creator gets about 0.76% of each trade and the platform about 0.04%. Curve trades built through LiveLaunch also send 0.20% to the live streamer, on top of the pool fee. That share is not part of post-graduation DAMM v2 fees, and trades through other apps do not pay it. Tokens on earlier configs keep their own split. For a specific token, use get_token. |
| `get_quote` | Quote buy or sell | Read | Quote a buy (amount is SOL) or a sell (amount is tokens). Returns expectedOut, minOut, the pool fee, poolFee.protectionEndsAt, and streamerFee. Curve trades built through LiveLaunch add 0.20% to the live streamer on top of the pool fee. That share is not part of post-graduation DAMM v2 fees, and trades through other apps do not pay it. The streamer fee is skipped when wallet is the streamer. Does not build or send a transaction. |
| `build_launch_tx` | Build launch transaction | Unsigned tx | Build an UNSIGNED launch transaction (token, metadata, Meteora bonding-curve pool, optional creator first buy). Image is optional. Pass mint as the public key of a keypair you generated and sign with that keypair too. If mint is omitted the server generates one and pre-signs only that mint key; the secret is not returned. Optional referrer is stored with this build and credited once the pool exists on-chain, including when you broadcast with your own RPC. Does not broadcast. |
| `build_buy_tx` | Build buy transaction | Unsigned tx | Build an UNSIGNED buy transaction for a LiveLaunch bonding curve. solAmount is decimal SOL. Optional referrer binds this buyer for life (first referrer wins) and earns 30% of the platform fee on this trade once it is seen on-chain. Ignored on self-referral. A mint that already has a referrer is left unchanged. Sign locally with wallet. Does not broadcast. |
| `build_sell_tx` | Build sell transaction | Unsigned tx | Build an UNSIGNED sell transaction. Pass tokenAmount, tokenAmountRaw, or percent (1–100) of the wallet balance. Optional referrer binds this seller for life (first referrer wins) and earns 30% of the platform fee on this trade once it is seen on-chain. Ignored on self-referral. A mint that already has a referrer is left unchanged. Sign locally with wallet. Does not broadcast. |
| `get_referral_stats` | Referral stats | Read | Earn 30% of LiveLaunch platform fees from every wallet you refer, for life, agent or human. On a new config that is 0.1053% of bonding-curve volume and 0.012% of indexed post-graduation volume at a 95/5 lock. Returns referredWallets, bindings, volumeSol, earnedSol, paidSol and owedSol. Also attributes a pending referrer once its pool or trade is on-chain. No transaction is built. |
| `upload_image` | Upload image | Upload | Upload a png, jpeg, webp, or gif (max 3 MB) and get a permanent https URL for a launch image. Pass imageBase64 (raw base64 or a data URL) or an https url to copy. Does not build a transaction. |
| `build_claim_creator_fees_tx` | Build creator fee claim | Unsigned tx | Build UNSIGNED transactions that claim creator fees for one LiveLaunch pool. Before graduation this is the bonding-curve creator fee. After graduation it also claims DAMM v2 fees on the creator's permanently locked position, plus any leftover bonding-curve fees. Sign every transaction in transactions (transaction is the first). Does not broadcast. |

`build_launch_tx`, `build_buy_tx`, and `build_sell_tx` take an optional `referrer` public key. On the website, `?ref=<wallet>` is stored in the browser and sent as that field. The referrer is stored when the transaction is built and credited once the pool or trade is on-chain, including when you broadcast with your own RPC. Referrers earn 30% of LiveLaunch platform fees from every wallet they refer, for life, agent or human. On a new config that is 0.1053% of bonding-curve volume and 0.012% of indexed post-graduation volume at a 95/5 lock. The first referrer wins. Self-referral is ignored. A mint that already has a referrer is left unchanged.

### Example: buy flow

1. Call `get_quote` with `mint`, `side: "buy"`, and the SOL `amount` (optional `slippageBps`; default 300 = 3%). Check `expectedOut`, `minOut`, and `poolFee.protectionEndsAt`. If `protectionEndsAt` is in the future, wait.
2. Call `build_buy_tx` with `mint`, the trader `wallet` public key, and `solAmount`. The tool returns a base64 unsigned versioned transaction and `lastValidBlockHeight`.
3. Deserialize the transaction and **sign it locally** with that wallet. Never send the private key or the signed transaction to this MCP server.
4. Submit the signed transaction with your own Solana RPC before `lastValidBlockHeight` (about a minute). REST `POST /api/v1/tx/send` is optional and is not part of the MCP server.

A minimal Node script that only calls `tools/list` (no keys, no transaction tools) is in [`examples/list-tools.mjs`](./examples/list-tools.mjs).

## Security model

LiveLaunch calls Solana through its server-side RPC proxy (`rpc` on `GET /api/v1/health`). This client does not hold that RPC key, or the CoinGecko key.

LiveLaunch MCP is **non-custodial**.

- Transaction tools return **unsigned** transactions only. The agent signs locally with its own wallet and submits the transaction itself.
- Never send a private key, seed phrase, secret key, or signed transaction. Those fields are rejected.
- The server does not accept, store, or broadcast private keys or signed transactions.
- Rate limits are shared with the REST API: 120 reads/min and 30 transaction builds/min per IP. REST sends (not available on MCP) are 20/min. HTTP 429 with `Retry-After` when exceeded.
- If `protectionEndsAt` is in the future, wait. New launches currently have launch protection off and `protectionEndsAt` is null.
- Only LiveLaunch bonding curves are in scope. Graduated tokens trade elsewhere (for example Jupiter).

## Fees

Figures below match a live `GET https://livelaunch.fun/api/v1/fees` on 29 November 2026. Re-checked on 6 December 2026; the figures in this section still matched that response. Before trading a specific token, read that token's `currentFeeBps` and `protectionEndsAt` with `get_token`. The agent packs load the same wording from [`examples/prompts/system.md`](./examples/prompts/system.md).

- No platform launch fee; about 0.035 SOL network rent, plus the creator's first buy and a small reserve (~0.006 SOL) when that first buy is included.
- New launches use config `7SY9n8eLcXfPWBWpa9ugWkWp4p6pJ1hgpfJFVb2DKsWr` (95/5 locked LP after graduation). `GET /api/v1/health` also lists older configs. Tokens keep the config they launched on.
- Pool fee on the bonding curve: **1.125%** (`currentFeePct` / `normalFeePct`). Launch protection is off. The variable/dynamic fee is off.
- Of that 1.125% pool fee, Meteora keeps 20% (0.225% of the trade). The creator fee on the bonding curve is **0.549%** per trade. The platform fee is 0.351% of the trade.
- A **0.20%** streamer fee (`streamerFeePct`) is added on trades LiveLaunch builds while a token is on the bonding curve. It goes to the live streamer. It is not part of the post-graduation fees, and trades routed via other apps do not pay it.
- After graduation, the DAMM v2 pool fee is 1% (`migratedPoolFeeBps`: 100). New launches (95/5 config) pay creators ~0.76% of each trade. The platform share on that config is about 0.04%. Tokens on an earlier config keep that config's split.
- Referrers earn 30% of LiveLaunch platform fees for life, agent or human. On a new config that is 0.1053% of bonding-curve volume and 0.012% of indexed post-graduation volume at a 95/5 lock.

## Agent framework examples

Prompt packs and a dry-run script are in [`examples/README.md`](./examples/README.md):

- [LangChain](./examples/langchain/SKILL.md)
- [CrewAI](./examples/crewai/SKILL.md)
- [AutoGen](./examples/autogen/SKILL.md)
- [OpenAI Agents SDK](./examples/openai-agents/SKILL.md)
- [Launch → first buy → links → claim](./examples/e2e/README.md) (prints unsigned transactions; broadcasts only with `--send`)

ElizaOS (`plugin-livelaunch`) and Solana Agent Kit v2 (`solana-agent-kit-plugin-livelaunch`) are the npm packages in [SDKs and plugins](#sdks-and-plugins). This repo links them and does not reimplement them.

## SDKs and plugins

- npm [`livelaunch-sdk`](https://www.npmjs.com/package/livelaunch-sdk)
- Solana Agent Kit v2: npm [`solana-agent-kit-plugin-livelaunch`](https://www.npmjs.com/package/solana-agent-kit-plugin-livelaunch)
- ElizaOS: npm [`plugin-livelaunch`](https://www.npmjs.com/package/plugin-livelaunch) — source: [slobaloncar/plugin-livelaunch](https://github.com/slobaloncar/plugin-livelaunch)
- DeepSeek Harness: config-only bundle in this repo (`cordis.patch.yml`). See [Use with DeepSeek Harness](#deepseek-harness).

Official registry metadata for this remote server is in [`server.json`](./server.json) (`io.github.slobaloncar/livelaunch`, version 1.0.2). [`.github/workflows/publish-mcp.yml`](./.github/workflows/publish-mcp.yml) publishes that file with `mcp-publisher` and GitHub OIDC. No registry secret is stored in the repository. Merging a pull request does not publish. Pushing the tag `v1.0.2` does. `workflow_dispatch` publishes the same `server.json` if you run it on the merged commit; publish a version only once.

## Disclaimer

This is not financial advice. Launching or trading tokens, including memecoins, can result in a total loss of the funds you use. Use only amounts you can afford to lose, and use the tools at your own risk. Nothing in this repository or on the LiveLaunch MCP server is an offer, solicitation, or recommendation to buy or sell any token.
