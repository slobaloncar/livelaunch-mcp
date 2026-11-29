/**
 * LiveLaunch end-to-end example.
 *
 *   launch (POST /api/v1/tx/launch, with initialBuySol as the creator first buy)
 *   -> set creator links (signed "LiveLaunch update token links" message)
 *   -> read unclaimed creator fees (GET /api/v1/tokens/{mint})
 *   -> claim them (POST /api/v1/tx/claim-creator-fees)
 *
 * Dry-run is the default: unsigned transactions are built and printed, and
 * nothing is broadcast. Pass --send to sign and submit through your own RPC.
 *
 * There is no platform launch fee. Launching costs about 0.035 SOL in Solana
 * network rent, plus the first buy and a small reserve (~0.006 SOL).
 *
 * A 0.20% streamer fee (streamerFeePct) is added on trades LiveLaunch builds
 * while a token is on the bonding curve. It goes to the live streamer. It is
 * not part of the post-graduation fees, and trades routed via other apps do
 * not pay it.
 *
 * Wallet: SOLANA_KEYPAIR (path to a Solana CLI JSON keypair) or
 * SOLANA_SECRET_KEY (that JSON array, or base58). Never commit either.
 * Optional: SOLANA_RPC_URL, LIVELAUNCH_REFERRER (public key).
 *
 * Referral: the API field is `referrer` on /tx/launch, /tx/buy, and /tx/sell.
 * The website uses ?ref=<wallet> and stores it as that same `referrer`.
 * The referrer is saved when the transaction is built, so broadcasting with
 * your own RPC still credits the referrer. This script never calls /tx/send.
 */

import { readFileSync } from "node:fs";
import bs58 from "bs58";
import nacl from "tweetnacl";
import {
  Connection,
  Keypair,
  PublicKey,
  VersionedTransaction,
} from "@solana/web3.js";

const API = "https://livelaunch.fun/api/v1";
const LINK_DOMAIN = "livelaunch.fun";
const RENT_SOL = 0.035;
const RESERVE_SOL = 0.006;

type Json = Record<string, unknown>;

interface BuiltTx {
  transaction?: string;
  transactions?: unknown[];
  blockhash?: string;
  lastValidBlockHeight?: number;
  requiredSigners?: string[];
  simulation?: { ok?: boolean; error?: string | null; unitsConsumed?: number | null };
  mint?: string;
  pool?: string;
  url?: string;
  metadataUri?: string;
  note?: string;
  encoding?: string;
}

function usage(): string {
  return `LiveLaunch dry-run: launch, first buy, links, fee check, claim.

Default is dry-run. Transactions are built and printed. Nothing is sent.
  --send                 Sign and broadcast through SOLANA_RPC_URL. Off by default.

Wallet (public actions need one of these; reads do not):
  --keypair <path>       Solana CLI JSON keypair. Or SOLANA_KEYPAIR.
  SOLANA_SECRET_KEY      JSON array or base58 secret. Do not pass the secret as a flag.

Launch (skipped when --mint is set):
  --name <text>          Default: Example Agent Coin
  --symbol <TEXT>        1-10 letters or digits. Default: EXAGENT
  --description <text>
  --initial-buy <sol>    Creator first buy inside the launch transaction. Default: 0.01
  --mint-out <path>      Write the new mint keypair JSON. Otherwise it stays in memory.

Existing token:
  --mint <pubkey>        Skip launch. Check fees, and build buy / links / claim for this mint.
  --buy-sol <sol>        Build POST /api/v1/tx/buy. Used with --mint, or after --send confirms a launch.

Links (signed message, POST /api/v1/tokens/{mint}/links). https only.
  --website <url>        Not x.com, twitter.com, or t.me
  --x <url>              https://x.com/<handle> or https://twitter.com/<handle>
  --telegram <url>       https://t.me/...
  --telegram-stream <url>

Referral and RPC:
  --referrer <pubkey>    Or LIVELAUNCH_REFERRER. Sent as JSON "referrer", not as a query string.
  --rpc <url>            Or SOLANA_RPC_URL. Default: https://api.mainnet-beta.solana.com

No platform launch fee. About 0.035 SOL Solana network rent, plus the first buy and a small reserve (~0.006 SOL).
Creator fee on the bonding curve is 0.549% per trade. After graduation, new launches (95/5 config) pay creators ~0.76% of each trade.
A 0.20% streamer fee is added on trades LiveLaunch builds while a token is on the bonding curve. It goes to the live streamer. It is not part of the post-graduation fees, and trades routed via other apps do not pay it.
Referrers earn 30% of the platform fee for life (~0.105% of curve volume). Tracking works with your own RPC.
`;
}

function parseArgs(argv: string[]): { send: boolean; help: boolean; opt: Map<string, string> } {
  const opt = new Map<string, string>();
  let send = false;
  let help = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--send") send = true;
    else if (arg === "--help" || arg === "-h") help = true;
    else if (arg.startsWith("--")) {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) throw new Error(`${arg} needs a value`);
      opt.set(arg, value);
      i += 1;
    } else {
      throw new Error(`Unknown argument ${arg}`);
    }
  }
  return { send, help, opt };
}

function keypairFromText(text: string): Keypair {
  const trimmed = text.trim();
  if (trimmed.startsWith("[")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed) || parsed.some((n) => typeof n !== "number")) {
      throw new Error("Keypair JSON must be an array of numbers (Solana CLI format).");
    }
    const bytes = Uint8Array.from(parsed);
    if (bytes.length !== 64) throw new Error(`Expected a 64-byte secret key, got ${bytes.length}.`);
    return Keypair.fromSecretKey(bytes);
  }
  const bytes = bs58.decode(trimmed);
  if (bytes.length !== 64) throw new Error(`Expected a 64-byte secret key, got ${bytes.length}.`);
  return Keypair.fromSecretKey(bytes);
}

function loadWallet(opt: Map<string, string>): Keypair | null {
  const path = opt.get("--keypair") ?? process.env.SOLANA_KEYPAIR;
  if (path) return keypairFromText(readFileSync(path, "utf8"));
  const secret = process.env.SOLANA_SECRET_KEY;
  if (secret) return keypairFromText(secret);
  return null;
}

function pubkey(label: string, value: string): PublicKey {
  try {
    return new PublicKey(value);
  } catch {
    throw new Error(`${label} is not a Solana public key.`);
  }
}

async function api(method: "GET" | "POST", path: string, body?: Json): Promise<Json> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      accept: "application/json",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    const detail = err ? `${err.code ?? ""} ${err.message ?? ""}`.trim() : text.slice(0, 400);
    throw new Error(`HTTP ${res.status} ${path} ${detail}`.trim());
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`${path} did not return a JSON object`);
  }
  return data as Json;
}

function dash(value: string | undefined): string {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : "-";
}

/** Exact message the server checks. Domain must be an allowed LiveLaunch host. */
function buildLinkMessage(input: {
  wallet: string;
  mint: string;
  website?: string;
  x?: string;
  telegram?: string;
  telegramStream?: string;
  issuedAt: string;
}): string {
  return [
    "LiveLaunch update token links",
    "",
    "Sign this free message to set the public links for a token you created. It does not send a transaction.",
    "",
    `Wallet: ${input.wallet}`,
    `Mint: ${input.mint}`,
    `Website: ${dash(input.website)}`,
    `X: ${dash(input.x)}`,
    `Telegram: ${dash(input.telegram)}`,
    `Telegram stream: ${dash(input.telegramStream)}`,
    `Domain: ${LINK_DOMAIN}`,
    `Issued At: ${input.issuedAt}`,
  ].join("\n");
}

function signMessage(wallet: Keypair, message: string): string {
  const sig = nacl.sign.detached(new TextEncoder().encode(message), wallet.secretKey);
  const ok = nacl.sign.detached.verify(new TextEncoder().encode(message), sig, wallet.publicKey.toBytes());
  if (!ok) throw new Error("Local signature check failed.");
  return Buffer.from(sig).toString("base64");
}

function txList(built: BuiltTx): BuiltTx[] {
  const many = built.transactions;
  if (Array.isArray(many) && many.length > 0) {
    return many.map((item) => {
      if (typeof item === "string") return { transaction: item, blockhash: built.blockhash, lastValidBlockHeight: built.lastValidBlockHeight };
      if (item && typeof item === "object") return item as BuiltTx;
      return {};
    });
  }
  return [built];
}

function printBuilt(label: string, built: BuiltTx): void {
  const txs = txList(built);
  console.log(`\n${label}`);
  if (built.mint) console.log(`  mint: ${built.mint}`);
  if (built.pool) console.log(`  pool: ${built.pool}`);
  if (built.url) console.log(`  url: ${built.url}`);
  if (built.metadataUri) console.log(`  metadataUri: ${built.metadataUri}`);
  if (built.simulation) {
    console.log(`  simulation.ok: ${String(built.simulation.ok)} error: ${built.simulation.error ?? "null"}`);
  }
  console.log(`  transactions: ${txs.length}`);
  txs.forEach((tx, i) => {
    const raw = tx.transaction ?? "";
    console.log(`  [${i}] encoding=${built.encoding ?? tx.encoding ?? "base64"} bytes=${raw.length} blockhash=${tx.blockhash ?? built.blockhash ?? ""}`);
    console.log(`      lastValidBlockHeight=${tx.lastValidBlockHeight ?? built.lastValidBlockHeight ?? ""}`);
    console.log(`      requiredSigners=${(tx.requiredSigners ?? built.requiredSigners ?? []).join(",")}`);
    console.log(`      transaction=${raw}`);
  });
  if (built.note) console.log(`  note: ${built.note}`);
}

async function sendBuilt(connection: Connection, tx: BuiltTx, signers: Keypair[]): Promise<string> {
  if (!tx.transaction) throw new Error("Response had no transaction to sign.");
  const vtx = VersionedTransaction.deserialize(Buffer.from(tx.transaction, "base64"));
  vtx.sign(signers);
  const signature = await connection.sendRawTransaction(vtx.serialize(), { skipPreflight: false, maxRetries: 3 });
  const blockhash = tx.blockhash;
  const lastValidBlockHeight = tx.lastValidBlockHeight;
  if (blockhash && typeof lastValidBlockHeight === "number") {
    const confirmed = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
    if (confirmed.value.err) throw new Error(`Transaction ${signature} failed: ${JSON.stringify(confirmed.value.err)}`);
  } else {
    const confirmed = await connection.confirmTransaction(signature, "confirmed");
    if (confirmed.value.err) throw new Error(`Transaction ${signature} failed: ${JSON.stringify(confirmed.value.err)}`);
  }
  console.log(`  sent ${signature}`);
  console.log(`  https://solscan.io/tx/${signature}`);
  return signature;
}

function feeLine(fees: Json): void {
  const split = fees.split as Json | undefined;
  const ofTrade = split?.ofTrade as Json | undefined;
  const graduated = fees.graduated as Json | undefined;
  const gSplit = graduated?.split as Json | undefined;
  const gTrade = gSplit?.ofTrade as Json | undefined;
  console.log("Live GET /api/v1/fees");
  console.log(`  config: ${String(fees.config ?? "")}`);
  console.log(`  bonding-curve pool fee: ${String(fees.currentFeePct)}%  creator of trade: ${String(ofTrade?.creatorPct)}%  platform: ${String(ofTrade?.platformPct)}%`);
  console.log(
    `  streamer fee: ${String(fees.streamerFeePct)}% on trades LiveLaunch builds while the token is on the bonding curve. It goes to the live streamer. It is not part of the post-graduation fees, and trades routed via other apps do not pay it.`,
  );
  console.log(`  after graduation, creator of trade: ${String(gTrade?.creatorPct)}%  platform: ${String(gTrade?.platformPct)}%  (this config's locked LP)`);
  console.log(`  protectionEndsAt: ${String(fees.protectionEndsAt)}`);
}

function referrerOf(opt: Map<string, string>, self: string | null): string | undefined {
  const raw = opt.get("--referrer") ?? process.env.LIVELAUNCH_REFERRER;
  if (!raw) return undefined;
  const key = pubkey("referrer", raw).toBase58();
  if (self && key === self) {
    console.log("Referrer matches the creator wallet. The API ignores self-referral, so it is omitted.");
    return undefined;
  }
  return key;
}

async function tokenOnChain(mint: string): Promise<Json | null> {
  try {
    return await api("GET", `/tokens/${mint}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("HTTP 404")) return null;
    throw error;
  }
}

async function main(): Promise<void> {
  const { send, help, opt } = parseArgs(process.argv.slice(2));
  if (help) {
    console.log(usage());
    return;
  }

  console.log(send ? "Mode: SEND. Transactions will be broadcast to mainnet." : "Mode: dry-run. Transactions are printed and not sent.");
  console.log("No platform launch fee. About 0.035 SOL Solana network rent, plus the first buy and a small reserve (~0.006 SOL).");
  console.log("Referrers earn 30% of the platform fee for life (~0.105% of curve volume). Pass referrer on the build. Your own RPC is fine.");

  const fees = await api("GET", "/fees");
  feeLine(fees);
  const listed = await api("GET", "/tokens?limit=5&sort=new");
  const tokens = Array.isArray(listed.tokens) ? listed.tokens : [];
  console.log(`\nGET /tokens total=${String(listed.total)} showing=${tokens.length}`);
  for (const row of tokens) {
    if (!row || typeof row !== "object") continue;
    const token = row as Json;
    console.log(`  ${String(token.symbol)}  ${String(token.mint)}  mcap=${String(token.marketCapSol)} SOL  feeBps=${String(token.currentFeeBps)}`);
  }

  const wallet = loadWallet(opt);
  if (!wallet) {
    console.log("\nNo wallet set. Read-only stop. Set SOLANA_KEYPAIR or SOLANA_SECRET_KEY to build transactions.");
    console.log(usage());
    return;
  }

  const creator = wallet.publicKey.toBase58();
  console.log(`\nCreator: ${creator}`);
  const referrer = referrerOf(opt, creator);
  if (referrer) console.log(`Referrer: ${referrer} (stored when the tx is built; own-RPC send still counts)`);

  const rpc = opt.get("--rpc") ?? process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
  const connection = send ? new Connection(rpc, "confirmed") : null;
  if (send) console.log(`RPC: ${rpc}`);

  let mint = opt.get("--mint");
  let mintKey: Keypair | null = null;

  if (!mint) {
    const initialBuy = Number(opt.get("--initial-buy") ?? "0.01");
    if (!Number.isFinite(initialBuy) || initialBuy < 0 || initialBuy > 100) {
      throw new Error("--initial-buy must be a SOL amount from 0 to 100.");
    }
    const name = opt.get("--name") ?? "Example Agent Coin";
    const symbol = (opt.get("--symbol") ?? "EXAGENT").replace(/^\$/, "");
    if (name.length < 1 || name.length > 32) throw new Error("--name must be 1-32 characters.");
    if (!/^[A-Za-z0-9]{1,10}$/.test(symbol)) throw new Error("--symbol must be 1-10 letters or digits.");
    mintKey = Keypair.generate();
    mint = mintKey.publicKey.toBase58();
    console.log(`\nStep 1-2: launch + creator first buy`);
    console.log(`  name=${name} symbol=${symbol} initialBuySol=${initialBuy}`);
    const reserve = initialBuy > 0 ? RESERVE_SOL : 0;
    console.log(
      `  rent ~${RENT_SOL} SOL + first buy ${initialBuy} SOL + reserve ~${reserve} SOL => about ${(RENT_SOL + initialBuy + reserve).toFixed(3)} SOL`,
    );
    console.log(`  mint keypair public key: ${mint}`);
    const mintOut = opt.get("--mint-out");
    if (mintOut) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(mintOut, JSON.stringify(Array.from(mintKey.secretKey)));
      console.log(`  wrote mint keypair to ${mintOut}. Do not commit it.`);
    } else if (!send) {
      console.log("  dry-run keeps the mint secret in this process only. Pass --mint-out to save it, or --send to sign now.");
    }

    const body: Json = {
      creator,
      name,
      symbol,
      description: opt.get("--description") ?? "Dry-run example from the LiveLaunch docs. Not a promise of anything.",
      initialBuySol: initialBuy,
      mint,
      slippageBps: 300,
      skipSimulationCheck: !send,
    };
    if (referrer) body.referrer = referrer;
    const built = (await api("POST", "/tx/launch", body)) as BuiltTx;
    printBuilt("Unsigned launch (includes the creator first buy when initialBuySol > 0)", built);
    if (send && connection) {
      const signers = [wallet];
      if (mintKey) signers.push(mintKey);
      await sendBuilt(connection, built, signers);
    }
  } else {
    pubkey("mint", mint);
    console.log(`\nUsing existing mint ${mint}. Launch step skipped.`);
  }

  const website = opt.get("--website");
  const x = opt.get("--x");
  const telegram = opt.get("--telegram");
  const telegramStream = opt.get("--telegram-stream");
  const userSetLinks = Boolean(website || x || telegram || telegramStream);
  const issuedAt = new Date().toISOString();
  const sample = userSetLinks
    ? { website, x, telegram, telegramStream }
    : {
        website: "https://example.com",
        x: "https://x.com/example",
        telegram: "https://t.me/example",
        telegramStream: "https://t.me/example",
      };
  const message = buildLinkMessage({ wallet: creator, mint, issuedAt, ...sample });
  const signature = signMessage(wallet, message);
  console.log("\nStep 3: creator links (signed message, not a Solana transaction)");
  console.log(userSetLinks ? "  using the link flags you passed" : "  sample links only (example.com / x.com/example / t.me/example). Not posted.");
  console.log(message);
  console.log(`  signature (base64, local check passed): ${signature}`);
  if (send && userSetLinks) {
    const stored = await api("POST", `/tokens/${mint}/links`, { wallet: creator, message, signature });
    console.log(`  POST /tokens/${mint}/links -> ${JSON.stringify(stored)}`);
  } else if (send) {
    console.log("  --send is set but no link flags were passed, so the links endpoint was not called.");
  } else {
    console.log("  dry-run: did not POST /tokens/{mint}/links. The pool must exist, and only the creator's signature is accepted.");
  }

  console.log("\nStep 4: creator fees");
  const detail = await tokenOnChain(mint);
  if (!detail) {
    console.log(`  GET /tokens/${mint} is 404. The pool is not on-chain yet, so unclaimed fees and the claim transaction wait until after a confirmed launch.`);
  } else {
    console.log(`  unclaimed: ${JSON.stringify(detail.unclaimed)}`);
    console.log(`  lifetime: ${JSON.stringify(detail.lifetime)}`);
    console.log(`  currentFeeBps: ${String(detail.currentFeeBps)} protectionEndsAt: ${String(detail.protectionEndsAt)}`);
    const claimBody: Json = { creator, mint, skipSimulationCheck: !send };
    const claim = (await api("POST", "/tx/claim-creator-fees", claimBody)) as BuiltTx;
    printBuilt("Unsigned creator-fee claim", claim);
    if (send && connection) {
      for (const tx of txList(claim)) {
        await sendBuilt(connection, { ...claim, ...tx, transaction: tx.transaction }, [wallet]);
      }
    }
  }

  const buySol = opt.get("--buy-sol");
  if (buySol) {
    const amount = Number(buySol);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("--buy-sol must be a positive SOL amount.");
    console.log("\nExtra buy (POST /api/v1/tx/buy). The creator first buy is initialBuySol on the launch.");
    if (!detail && !send) {
      console.log("  skipped: the mint is not on-chain, so a separate buy cannot be built yet.");
    } else if (detail) {
      const body: Json = {
        mint,
        wallet: creator,
        solAmount: amount,
        slippageBps: 300,
        skipSimulationCheck: !send,
      };
      if (referrer) body.referrer = referrer;
      const buy = (await api("POST", "/tx/buy", body)) as BuiltTx;
      printBuilt("Unsigned buy", buy);
      if (send && connection) await sendBuilt(connection, buy, [wallet]);
    }
  }

  if (!send) console.log("\nDry-run finished. Re-run with --send to sign and broadcast. No transaction was sent.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
