import { createCache } from "./cache.js";
import { createCoinGeckoClient } from "./coingecko.js";
import { coingeckoApiKey } from "./env.js";
import { createLiveLaunchClient } from "./livelaunch.js";
import { checkPriceBeforeTrade, getRadar, getSolanaMarket, listSolanaPools } from "./market.js";

export function createServices({
  fetchImpl = globalThis.fetch,
  apiKey = coingeckoApiKey(),
  now = () => Date.now(),
  cache = createCache({ now }),
} = {}) {
  const coingecko = createCoinGeckoClient({ fetchImpl, cache, apiKey, now });
  const livelaunch = createLiveLaunchClient({ fetchImpl, cache, now });
  const deps = { coingecko, livelaunch, now };
  return {
    coingecko,
    livelaunch,
    getSolanaMarket: (input) => getSolanaMarket(deps, input),
    listSolanaPools: (input) => listSolanaPools(deps, input),
    checkPriceBeforeTrade: (input) => checkPriceBeforeTrade(deps, input),
    getRadar: () => getRadar(deps),
  };
}
