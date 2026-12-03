// Builds the report data in site/data from the Coingecko API and Solana.
//
//   npm run data                 fetch (cached in cache/) and rebuild the report
//   npm run data -- --offline    rebuild the report from the last fetched dataset, no network
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { loadEnv } from "../src/env.mjs";
import { CoingeckoClient } from "../src/coingecko.mjs";
import { buildUniverse } from "../src/universe.mjs";
import { poolCandles } from "../src/candles.mjs";
import { readMints } from "../src/solana.mjs";
import { buildReport } from "../src/report.mjs";

const DAY = 86400e3;
// xStocks went live on Solana on 30 June 2025; Analyst history reaches back past it.
const ANALYST_HISTORY_FROM = Date.parse("2025-06-27T00:00:00Z");
const DATASET = "cache/dataset.json";

loadEnv();
const offline = process.argv.includes("--offline");
const log = (...a) => console.log(...a);

let dataset;
if (offline) {
  if (!existsSync(DATASET)) throw new Error(`${DATASET} not found: run "npm run data" once with network access`);
  dataset = JSON.parse(readFileSync(DATASET, "utf8"));
  log(`Offline: using the dataset fetched at ${new Date(dataset.fetchedAt).toISOString()}`);
} else {
  dataset = await fetchDataset();
  mkdirSync("cache", { recursive: true });
  writeFileSync(DATASET, JSON.stringify(dataset));
}

const out = buildReport(dataset);
rmSync("site/data", { recursive: true, force: true });
for (const [file, data] of Object.entries(out)) {
  mkdirSync(dirname(`site/data/${file}`), { recursive: true });
  writeFileSync(`site/data/${file}`, JSON.stringify(data));
}
log(`Wrote ${Object.keys(out).length} files to site/data`);

async function fetchDataset() {
  const cg = new CoingeckoClient({
    apiKey: process.env.COINGECKO_API_KEY || "",
    plan: (process.env.COINGECKO_PLAN || "pro").toLowerCase(),
    log,
  });
  const historyFrom = cg.analyst ? ANALYST_HISTORY_FROM : Date.now() - 178 * DAY;
  log(`Coingecko API mode: ${cg.mode}${cg.analyst ? "" : " (Analyst-only endpoints skipped, 6 months of history)"}`);

  log("1/3 Universe: issuers, Solana tokens, liquidity, pools");
  const universe = await buildUniverse(cg, { log });
  const tokens = universe.flatMap((a) => a.tokens);
  const pools = tokens.flatMap((t) => t.pools.map((p) => ({ ...p, mint: t.mint, symbol: t.symbol })));
  log(`  ${universe.length} stocks and ETFs, ${tokens.length} Solana tokens, ${pools.length} pools`);

  log("2/3 Hourly OHLCV per pool");
  const candles = {};
  let n = 0;
  for (const p of pools) {
    candles[p.address] = await poolCandles(cg, p, p.mint, { fromMs: historyFrom });
    n++;
    if (n % 10 === 0 || n === pools.length) log(`  ${n}/${pools.length} pools (${p.symbol} on ${p.dex}: ${candles[p.address].length} hours)`);
  }

  log("3/3 Solana mint accounts");
  const rpcUrl = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
  const solana = await readMints(rpcUrl, tokens.map((t) => t.mint));
  solana.rpc = new URL(rpcUrl).host;

  return {
    fetchedAt: Date.now(),
    mode: cg.mode,
    analyst: cg.analyst,
    historyFrom,
    universe,
    candles,
    solana,
    calls: cg.callLog(),
  };
}
