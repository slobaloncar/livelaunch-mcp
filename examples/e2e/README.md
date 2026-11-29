# Launch, first buy, links, and claim

`launch-buy-links-claim.ts` walks the public REST API with a wallet you hold locally.

1. `POST /api/v1/tx/launch` with `initialBuySol`. That amount is the creator's first buy, in the same unsigned transaction as the pool.
2. Sign the fixed "LiveLaunch update token links" message and, only with `--send`, `POST /api/v1/tokens/{mint}/links`.
3. `GET /api/v1/tokens/{mint}` and print `unclaimed` and `lifetime`.
4. `POST /api/v1/tx/claim-creator-fees`. Sign every entry in `transactions`.

Dry-run is the default. The script prints the unsigned transactions and does not broadcast. `--send` signs and submits them with `@solana/web3.js` through `SOLANA_RPC_URL` (default `https://api.mainnet-beta.solana.com`). It does not call `POST /api/v1/tx/send`.

There is no platform launch fee. Launching costs about 0.035 SOL in Solana network rent, plus the first buy and a small reserve (~0.006 SOL).

## Referral tracking with your own RPC

Pass the referrer's public key as `--referrer` or `LIVELAUNCH_REFERRER`. The script puts it in the JSON body as `referrer`. That is the API parameter. The website's `?ref=<wallet>` query is only the browser cookie: the site stores it and sends the same wallet as `referrer` when that visitor launches or trades.

The server records the referrer when it builds the transaction, not when the transaction lands. Broadcasting through your own RPC still credits the referrer. The first referrer wins. A referrer equal to the creator is omitted, because the API ignores self-referral.

A later buy, after the pool exists, is `--buy-sol` (`POST /api/v1/tx/buy`). The creator first buy on a new launch is `--initial-buy`.

## Run

```bash
cd examples/e2e
npm install
npx tsc --noEmit
npx tsx launch-buy-links-claim.ts
```

With no wallet, the script only calls `GET /api/v1/fees` and `GET /api/v1/tokens` and exits.

```bash
export SOLANA_KEYPAIR=/path/to/keypair.json   # Solana CLI JSON array. Outside the repo.
export LIVELAUNCH_REFERRER=<REFERRER_PUBLIC_KEY>
npx tsx launch-buy-links-claim.ts --name "Example Agent Coin" --symbol EXAGENT --initial-buy 0.01
npx tsx launch-buy-links-claim.ts --send --website https://example.com --x https://x.com/example --telegram https://t.me/example
```

`--send` spends mainnet SOL. Trading these tokens can lose the funds you use. Nothing here is a promise of profit.

Link URLs have to match the server rules: https only, no query string; X is `x.com` or `twitter.com` with a single handle; Telegram is `t.me`. The `Domain` line is `livelaunch.fun`, which is on the server's allowlist. The message text is fixed. The words in that message are what the signature covers. They are not a second description of the launch cost.

Creator fees on the bonding curve are 0.549% per trade. After graduation, new launches (95/5 config) pay creators ~0.76% of each trade. A 0.20% streamer fee (`streamerFeePct`) is added on trades LiveLaunch builds while a token is on the bonding curve. It goes to the live streamer. It is not part of the post-graduation fees, and trades routed via other apps do not pay it. The live `GET /fees` line in the script output is the config the server is using right now.
