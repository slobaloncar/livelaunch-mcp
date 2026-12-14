const state = {
  radar: null,
  poolKind: "trending",
};

const onCurve = document.querySelector("#on-curve");
const graduated = document.querySelector("#graduated");
const pools = document.querySelector("#pools");
const fees = document.querySelector("#fees");
const keyStatus = document.querySelector("#key-status");
const poolSource = document.querySelector("#pool-source");
const curveSource = document.querySelector("#curve-source");
const gradSource = document.querySelector("#grad-source");

document.querySelector("#refresh").addEventListener("click", () => loadRadar());
document.querySelector("#show-trending").addEventListener("click", () => setPoolKind("trending"));
document.querySelector("#show-new").addEventListener("click", () => setPoolKind("new"));
document.querySelector("#reserve-filter").addEventListener("input", () => renderPools());
document.querySelector("#market-form").addEventListener("submit", onMarket);
document.querySelector("#pretrade-form").addEventListener("submit", onPretrade);

loadRadar();

async function loadRadar() {
  keyStatus.textContent = "Loading…";
  const [health, radar] = await Promise.all([getJson("/api/health"), getJson("/api/radar")]);
  if (health.ok) {
    keyStatus.textContent = health.body.coingeckoConfigured
      ? "CoinGecko key is set on the server. It is not in this page."
      : "COINGECKO_API_KEY is not set. LiveLaunch rows still load. CoinGecko columns stay empty until you add the key to .env and restart.";
  } else {
    keyStatus.textContent = health.body?.error?.message || "Health check failed.";
  }
  if (!radar.ok) {
    onCurve.textContent = radar.body?.error?.message || "Radar request failed.";
    return;
  }
  state.radar = radar.body;
  renderFees();
  renderTokens();
  renderPools();
}

function renderFees() {
  fees.replaceChildren();
  const block = state.radar?.fees;
  if (!block || block.error) {
    fees.textContent = block?.error?.message || "The fees endpoint did not return a schedule.";
    return;
  }
  const data = block.fees || {};
  const ofTrade = data.split?.ofTrade || {};
  const graduatedTrade = data.graduated?.split?.ofTrade || {};
  fees.append(
    line(`Pool fee ${show(data.currentFeePct)}% (${show(data.currentFeeBps)} bps). Source endpoint below.`),
    line(`Of the trade, on the curve: creator ${show(ofTrade.creatorPct)}%, platform ${show(ofTrade.platformPct)}%, Meteora ${show(ofTrade.meteoraPct)}%.`),
    line(`After graduation, of the trade: creator ${show(graduatedTrade.creatorPct)}%, platform ${show(graduatedTrade.platformPct)}%, Meteora ${show(graduatedTrade.meteoraPct)}%.`),
    line(`Streamer fee on curve trades LiveLaunch builds: ${show(data.streamerFeePct)}%.`),
    sourceNode(block.source),
  );
}

function renderTokens() {
  const rows = state.radar?.livelaunch;
  const priceSource = state.radar?.coingecko?.priceSource;
  curveSource.textContent = tokenSourceText(rows?.sources, priceSource);
  gradSource.textContent = tokenSourceText(rows?.sources, priceSource);
  if (rows?.error) {
    onCurve.textContent = rows.error.message;
    graduated.textContent = rows.error.message;
    return;
  }
  fillTokenTable(onCurve, rows?.onCurve || [], "No LiveLaunch tokens are on the curve in this response.");
  fillTokenTable(graduated, rows?.graduated || [], "No graduated LiveLaunch tokens in this response.");
}

function fillTokenTable(host, rows, empty) {
  host.replaceChildren();
  if (!rows.length) {
    host.textContent = empty;
    return;
  }
  const table = document.createElement("table");
  table.append(rowEl("thead", ["Token", "curveProgress", "priceSol", "currentFeeBps", "CG price USD", "CG reserve USD", "CG 24h change %"]));
  const body = document.createElement("tbody");
  for (const token of rows) {
    const cg = state.radar?.coingecko?.prices?.[token.mint] || {};
    const cells = [
      tokenLink(token),
      show(token.curveProgress),
      show(token.priceSol),
      show(token.currentFeeBps),
      show(cg.priceUsd),
      show(cg.totalReserveUsd),
      show(cg.h24PriceChangePercentage),
    ];
    body.append(rowEl("tr", cells, true));
  }
  table.append(body);
  host.append(table);
}

function renderPools() {
  pools.replaceChildren();
  const cg = state.radar?.coingecko;
  if (!cg) return;
  if (cg.error && !cg[state.poolKind === "new" ? "newest" : "trending"]) {
    pools.textContent = cg.error.message;
    poolSource.textContent = "";
    return;
  }
  const block = state.poolKind === "new" ? cg.newest : cg.trending;
  const localFilter = document.querySelector("#reserve-filter").value.trim();
  poolSource.textContent = block?.source
    ? `Source: CoinGecko ${block.source.endpoint} at ${block.source.fetchedAt}.${localFilter ? " A typed reserve filter hides rows in the browser; it is not a new CoinGecko request." : ""}`
    : (cg.error?.message || "");
  const list = filterPools(block?.pools || []);
  if (!list.length) {
    pools.textContent = cg.error?.message || "CoinGecko returned no pools for this list.";
    return;
  }
  const table = document.createElement("table");
  table.append(rowEl("thead", ["Pool", "DEX", "Price USD", "Reserve USD", "Volume 24h USD", "Change 24h %", "Created"]));
  const body = document.createElement("tbody");
  for (const pool of list) {
    body.append(rowEl("tr", [
      poolLink(pool),
      pool.dex?.name || pool.dex?.id || "not returned",
      show(pool.priceUsd),
      show(pool.reserveUsd),
      show(pool.volumeUsd?.h24),
      show(pool.priceChangePercentage?.h24),
      show(pool.poolCreatedAt),
    ], true));
  }
  table.append(body);
  pools.append(table);
}

function filterPools(list) {
  const raw = document.querySelector("#reserve-filter").value.trim();
  if (!raw) return list;
  const threshold = Number(raw);
  if (!Number.isFinite(threshold)) return list;
  return list.filter((pool) => {
    const reserve = Number(pool.reserveUsd);
    if (!Number.isFinite(reserve)) return true;
    return reserve >= threshold;
  });
}

async function onMarket(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const host = document.querySelector("#market-result");
  host.textContent = "Reading…";
  const params = new URLSearchParams({
    mint: form.mint.value.trim(),
    includeInactive: form.includeInactive.checked ? "true" : "false",
  });
  const result = await getJson(`/api/market?${params}`);
  host.replaceChildren();
  if (!result.ok) {
    host.append(errorNode(result.body?.error?.message || "Request failed."));
    return;
  }
  renderMarket(host, result.body);
}

function renderMarket(host, data) {
  const token = data.coingecko?.token;
  const info = data.coingecko?.info;
  const pool = token?.topPool;
  const items = [
    ["Mint", data.mint],
    ["Name", token?.name],
    ["Symbol", token?.symbol],
    ["Price USD", token?.priceUsd],
    ["24h volume USD", token?.volumeUsd24h],
    ["Total reserve USD", token?.totalReserveUsd],
    ["Market cap USD", token?.marketCapUsd],
    ["FDV USD", token?.fdvUsd],
    ["Top pool", pool?.name],
    ["Pool reserve USD", pool?.reserveUsd],
    ["Pool 24h change %", pool?.priceChangePercentage?.h24],
    ["GT score", info?.gtScore],
    ["Mint authority active", info?.mintAuthority ? String(info.mintAuthority.active) : null],
    ["Mint authority raw", info?.mintAuthority?.raw],
    ["Freeze authority active", info?.freezeAuthority ? String(info.freezeAuthority.active) : null],
    ["Holders", info?.holders?.count],
    ["Holders note", info?.holdersNote],
    ["LiveLaunch migrated", data.livelaunch?.found ? String(data.livelaunch.token?.isMigrated) : "not on LiveLaunch"],
    ["LiveLaunch price SOL", data.livelaunch?.token?.priceSol],
    ["Curve progress", data.livelaunch?.token?.curveProgress],
    ["currentFeeBps", data.livelaunch?.token?.currentFeeBps],
    ["protectionEndsAt", data.livelaunch?.token?.protectionEndsAt],
  ];
  host.append(definition(items));
  if (data.geckoterminalUrl) host.append(anchor(data.geckoterminalUrl, "Open this mint on GeckoTerminal"));
  if (data.coingecko?.ohlcv?.candles?.length) {
    host.append(heading("Recent OHLCV"));
    host.append(candleTable(data.coingecko.ohlcv.candles));
    host.append(sourceNode(data.coingecko.ohlcv.source));
  }
  if (data.errors?.length) host.append(errorNode(data.errors.map((item) => `${item.call}: ${item.message}`).join(" ")));
  host.append(sourceList(data.coingecko?.sources));
}

async function onPretrade(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const host = document.querySelector("#pretrade-result");
  host.textContent = "Comparing…";
  const params = new URLSearchParams({
    mint: form.mint.value.trim(),
    side: form.side.value,
    amount: form.amount.value.trim(),
    maxGapPct: form.maxGapPct.value.trim(),
  });
  const result = await getJson(`/api/pretrade?${params}`);
  host.replaceChildren();
  if (!result.ok) {
    host.append(errorNode(result.body?.error?.message || "Request failed."));
    return;
  }
  renderPretrade(host, result.body);
}

function renderPretrade(host, data) {
  const pill = document.createElement("p");
  const verdict = document.createElement("span");
  verdict.className = `verdict ${data.verdict || ""}`;
  verdict.textContent = data.verdict || "no verdict";
  pill.append(verdict);
  host.append(pill, paragraph(data.nextStep));
  const comparison = data.comparison;
  host.append(definition([
    ["Amount", data.amount],
    ["Side", data.side],
    ["Caller max gap %", data.maxGapPct],
    ["CoinGecko price USD", comparison?.coingeckoPriceUsd ?? data.coingecko?.tokenPriceUsd],
    ["SOL price USD", comparison?.solPriceUsd ?? data.coingecko?.solPriceUsd],
    ["Execution price SOL", comparison?.executionPriceSol],
    ["Execution field", comparison?.executionPriceSolField],
    ["Execution price USD", comparison?.executionPriceUsd],
    ["Gap %", comparison?.gapPct],
    ["Direction", comparison?.direction],
    ["Quote expected out", data.quote?.expectedOutUi],
    ["Quote min out", data.quote?.minOutUi],
    ["Pool fee %", data.quote?.poolFee?.pct],
    ["protectionEndsAt", data.flags?.protectionEndsAt],
    ["CG reserve USD", data.coingecko?.totalReserveUsd],
    ["CG 24h volume USD", data.coingecko?.h24VolumeUsd],
    ["CG 24h change %", data.coingecko?.h24PriceChangePercentage],
    ["Formula", data.formula],
  ]));
  if (data.comparison?.note) host.append(paragraph(data.comparison.note));
  if (data.quote?.source) host.append(sourceNode(data.quote.source));
  host.append(sourceList(data.coingecko?.sources));
  if (data.errors?.length) host.append(errorNode(data.errors.map((item) => `${item.call}: ${item.message}`).join(" ")));
}

function setPoolKind(kind) {
  state.poolKind = kind;
  document.querySelector("#show-trending").setAttribute("aria-pressed", kind === "trending" ? "true" : "false");
  document.querySelector("#show-new").setAttribute("aria-pressed", kind === "new" ? "true" : "false");
  renderPools();
}

function tokenSourceText(sources, priceSource) {
  const live = sources?.[0]?.endpoint ? `LiveLaunch ${sources[0].endpoint}` : "LiveLaunch list unavailable";
  const cg = priceSource?.endpoint ? `CoinGecko ${priceSource.endpoint}` : "CoinGecko price was not requested";
  const when = priceSource?.fetchedAt || sources?.[0]?.fetchedAt || "";
  return `Sources: ${live}. ${cg}. ${when}`.trim();
}

function rowEl(tag, cells, asNodes) {
  const row = document.createElement(tag === "thead" ? "tr" : tag);
  const parent = tag === "thead" ? document.createElement("thead") : null;
  for (const cell of cells) {
    const item = document.createElement(tag === "thead" ? "th" : "td");
    if (asNodes && (cell instanceof Node)) item.append(cell);
    else item.textContent = String(cell);
    row.append(item);
  }
  if (parent) {
    parent.append(row);
    return parent;
  }
  return row;
}

function tokenLink(token) {
  const label = `${token.symbol || "token"} · ${(token.mint || "").slice(0, 4)}…`;
  if (typeof token.url === "string") return anchor(token.url, label);
  return document.createTextNode(label);
}

function poolLink(pool) {
  const label = pool.name || pool.poolAddress || "pool";
  if (pool.geckoterminalUrl) return anchor(pool.geckoterminalUrl, label);
  return document.createTextNode(label);
}

const LINK_HOSTS = new Set([
  "livelaunch.fun",
  "www.geckoterminal.com",
  "geckoterminal.com",
  "www.coingecko.com",
  "coingecko.com",
]);

function anchor(href, label) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return document.createTextNode(label);
  }
  if (url.protocol !== "https:" || !LINK_HOSTS.has(url.hostname)) {
    return document.createTextNode(label);
  }
  const link = document.createElement("a");
  link.href = url.toString();
  link.rel = "noopener noreferrer";
  link.textContent = label;
  return link;
}

function definition(pairs) {
  const list = document.createElement("dl");
  for (const [name, value] of pairs) {
    const term = document.createElement("dt");
    term.textContent = name;
    const detail = document.createElement("dd");
    detail.textContent = show(value);
    list.append(term, detail);
  }
  return list;
}

function candleTable(candles) {
  const table = document.createElement("table");
  table.append(rowEl("thead", ["timestamp", "open", "high", "low", "close", "volume"]));
  const body = document.createElement("tbody");
  for (const candle of candles.slice(0, 12)) {
    body.append(rowEl("tr", [candle.timestamp, candle.open, candle.high, candle.low, candle.close, candle.volume].map(show)));
  }
  table.append(body);
  return table;
}

function sourceList(sources) {
  const box = document.createElement("div");
  for (const source of sources || []) box.append(sourceNode(source));
  return box;
}

function sourceNode(source) {
  const p = document.createElement("p");
  p.className = "source-line";
  if (!source) {
    p.textContent = "Source was not returned.";
    return p;
  }
  p.textContent = `Source: ${source.provider} ${source.endpoint} at ${source.fetchedAt}${source.cached ? " (cached)" : ""}.`;
  return p;
}

function line(value) {
  const p = document.createElement("p");
  p.textContent = value;
  return p;
}

function paragraph(value) {
  return line(show(value));
}

function heading(value) {
  const h = document.createElement("h3");
  h.textContent = value;
  return h;
}

function errorNode(value) {
  const p = document.createElement("p");
  p.className = "error";
  p.textContent = value;
  return p;
}

function show(value) {
  if (value == null || value === "") return "not returned";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

async function getJson(url) {
  try {
    const response = await fetch(url);
    const body = await response.json();
    return { ok: response.ok, body };
  } catch {
    return { ok: false, body: { error: { message: "The demo server did not return JSON." } } };
  }
}
