# LiveLaunch MCP

Remote MCP server for [LiveLaunch](https://livelaunch.fun), a Solana token launchpad on [Meteora Dynamic Bonding Curve](https://livelaunch.fun). Tokens graduate to Meteora DAMM v2.

This repository holds **connection info and docs only**. It does not contain the LiveLaunch app, private keys, or API secrets. The live server runs at the URL below.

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

LiveLaunch MCP is **non-custodial**.

- Transaction tools return **unsigned** transactions only. The agent signs locally with its own wallet and submits the transaction itself.
- Never send a private key, seed phrase, secret key, or signed transaction. Those fields are rejected.
- The server does not accept, store, or broadcast private keys or signed transactions.
- Rate limits are shared with the REST API: 120 reads/min and 30 transaction builds/min per IP. REST sends (not available on MCP) are 20/min. HTTP 429 with `Retry-After` when exceeded.
- If `protectionEndsAt` is in the future, wait. New launches currently have launch protection off and `protectionEndsAt` is null.
- Only LiveLaunch bonding curves are in scope. Graduated tokens trade elsewhere (for example Jupiter).

## Fees

Figures below match a live `GET https://livelaunch.fun/api/v1/fees` on 29 November 2026. Before trading a specific token, read that token's `currentFeeBps` and `protectionEndsAt` with `get_token`. The agent packs load the same wording from [`examples/prompts/system.md`](./examples/prompts/system.md).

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
