// Builds the report data in site/data from the Coingecko API and Solana.
//
//   npm run data                       fetch (cached in cache/) and rebuild the report
//   npm run data -- --offline          rebuild the report from the last fetched dataset, no network
//   npm run data -- --refresh-solana   re-read only the Solana side (mints, issuer activity), then rebuild
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { loadEnv } from "../src/env.mjs";
import { CoingeckoClient } from "../src/coingecko.mjs";
import { buildUniverse } from "../src/universe.mjs";
import { poolCandles, tokenCandles } from "../src/candles.mjs";
import { readMints, signerActivity } from "../src/solana.mjs";
import { buildReport } from "../src/report.mjs";
import { pageMeta, applyMeta, SITE_URL } from "../src/pagemeta.mjs";

const DAY = 86400e3;
// xStocks went live on Solana on 30 June 2025; Analyst history reaches back past it.
const ANALYST_HISTORY_FROM = Date.parse("2025-06-27T00:00:00Z");
const DATASET = "cache/dataset.json";
const UNIVERSE = "cache/universe.json"; // the last build's stocks, tokens and pools, read back by the next build

loadEnv();
const offline = process.argv.includes("--offline");
const refreshSolana = process.argv.includes("--refresh-solana");
const log = (...a) => console.log(...a);
const rpcUrl = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

let dataset;
if (offline || refreshSolana) {
  if (!existsSync(DATASET)) {
    console.error(`No fetched dataset yet (${DATASET}). Run "npm run data" once with network access; --offline then rebuilds from it.`);
    console.error("site/data is unchanged: the built report in the repository still works with \"npm run serve\".");
    process.exit(1);
  }
  dataset = JSON.parse(readFileSync(DATASET, "utf8"));
  log(`Using the dataset fetched at ${new Date(dataset.fetchedAt).toISOString()}`);
  if (refreshSolana) {
    dataset.solana = await readSolana(dataset.universe, dataset.historyFrom);
    writeFileSync(DATASET, JSON.stringify(dataset));
  }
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

// Put the newest finding into each page's link-preview tags and lead, so a shared link shows it.
// A failure here leaves the previous tags in place and does not stop the build.
try {
  for (const [file, meta] of Object.entries(pageMeta(out, process.env.SITE_URL || SITE_URL))) {
    const path = `site/${file}`;
    writeFileSync(path, applyMeta(readFileSync(path, "utf8"), meta));
  }
  log("Updated the link-preview tags in site/*.html");
} catch (err) {
  log(`Could not update the link-preview tags: ${err.message}`);
}

async function fetchDataset() {
  const cg = new CoingeckoClient({
    apiKey: process.env.COINGECKO_API_KEY || "",
    plan: (process.env.COINGECKO_PLAN || "pro").toLowerCase(),
    log,
  });
  // Keyless access is rate limited hard, so the keyless build is smaller: the 25 most traded tokens, two pools
  // each, 120 days. A Demo key gets six months; an Analyst key the full universe since July 2025.
  const keyless = cg.mode === "keyless";
  const historyFrom = cg.analyst ? ANALYST_HISTORY_FROM : Date.now() - (keyless ? 120 : 178) * DAY;
  log(`Coingecko API mode: ${cg.mode}${cg.analyst ? "" : keyless ? " (reduced build: 25 tokens, 120 days, Analyst-only endpoints skipped)" : " (6 months of history, Analyst-only endpoints skipped)"}`);

  // Check the key before anything else. A rejected or expired key stops the build here, so site/data and any
  // published report keep the last good build instead of a partial one.
  if (!keyless) {
    try {
      const k = await cg.keyInfo();
      if (k.plan || k.perMin) log(`  key accepted: plan ${k.plan ?? "?"}, ${k.perMin ?? "?"} requests/min, ${k.remainingThisMonth ?? "?"} of ${k.monthlyCredits ?? "?"} monthly call credits left`);
      else log("  key accepted");
    } catch (err) {
      console.error(`The Coingecko API key was not accepted (${err.status ?? err.message}). ${err.hint || ""}`.trim());
      console.error("Nothing was rebuilt: site/data still holds the last good build.");
      process.exit(1);
    }
  }

  log("1/3 Universe: issuers, Solana tokens, liquidity, pools");
  const previous = previousUniverse();
  if (previous.length) log(`  the last build covered ${previous.length} stocks and ETFs; they stay while their Solana liquidity holds`);
  const universe = await buildUniverse(cg, { log, previous, ...(keyless ? { maxTokens: 25, maxPools: 2 } : {}) });
  mkdirSync("cache", { recursive: true });
  writeFileSync(UNIVERSE, JSON.stringify(universe));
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

  // Analyst plan: hourly all-venue tokenized price per stock (all issuers, all chains, CEX and DEX), last 90 days.
  // Used as an independent reference for the Monday gap.
  const rwaCharts = {};
  if (cg.analyst) {
    log("   All-venue tokenized price per stock (/rwas/{id}/market_chart)");
    for (const a of universe) {
      try {
        const d = await cg.get(`/rwas/${a.id}/market_chart`, { days: 90, interval: "hourly" }, { tpl: "/rwas/{id}/market_chart", ttl: 3600e3, paid: true });
        if (d?.tokenized_prices?.length) rwaCharts[a.id] = d.tokenized_prices;
      } catch (err) {
        log(`  no market chart for ${a.id}: ${err.message}`);
      }
    }
  } else {
    cg.count("/rwas/{id}/market_chart", "skipped");
  }

  // Analyst plan: token OHLCV, which follows Coingecko's own choice of the token's most liquid pool. The report
  // re-measures every break on it, to show the result does not hinge on how this report picks its pool.
  const tokenSeries = {};
  if (cg.analyst) {
    log("   Token OHLCV per Solana token (/onchain/networks/solana/tokens/{address}/ohlcv/hour)");
    for (const t of tokens) {
      try {
        const c = await tokenCandles(cg, t.mint, { fromMs: historyFrom });
        if (c.length) tokenSeries[t.mint] = c;
      } catch (err) {
        log(`  no token OHLCV for ${t.symbol}: ${err.message}`);
      }
    }
    log(`  ${Object.keys(tokenSeries).length}/${tokens.length} tokens`);
  } else {
    cg.count("/onchain/networks/{network}/tokens/{token_address}/ohlcv/{timeframe}", "skipped");
  }

  const live = cg.callLog().reduce((t, c) => t + c.live, 0);
  log(`  ${live} live Coingecko API calls in this build (the rest came from cache/)`);

  log("3/3 Solana: mint accounts and issuer mint-authority activity");
  const solana = await readSolana(universe, historyFrom);

  return {
    fetchedAt: Date.now(),
    mode: cg.mode,
    analyst: cg.analyst,
    historyFrom,
    universe,
    candles,
    rwaCharts,
    tokenSeries,
    solana,
    calls: cg.callLog(),
  };
}

// The universe of the last build: cache/universe.json, or the one inside an older cache/dataset.json.
function previousUniverse() {
  for (const [file, pick] of [[UNIVERSE, (d) => d], [DATASET, (d) => d.universe]]) {
    try {
      if (!existsSync(file)) continue;
      const u = pick(JSON.parse(readFileSync(file, "utf8")));
      if (Array.isArray(u)) return u;
    } catch {
      // unreadable: try the next source
    }
  }
  return [];
}

async function readSolana(universe, historyFrom) {
  const tokens = universe.flatMap((a) => a.tokens);
  const solana = await readMints(rpcUrl, tokens.map((t) => t.mint));
  solana.rpc = new URL(rpcUrl).host;

  // one entry per mint authority (an issuer usually signs every one of its mints with one key)
  const authorities = new Map();
  for (const t of tokens) {
    const auth = solana.mints[t.mint]?.mintAuthority;
    if (!auth) continue;
    const a = authorities.get(auth) || { authority: auth, issuers: new Set(), mints: 0 };
    a.issuers.add(t.issuer);
    a.mints++;
    authorities.set(auth, a);
  }
  solana.authorities = [];
  for (const a of authorities.values()) {
    try {
      const act = await signerActivity(rpcUrl, a.authority, historyFrom);
      solana.authorities.push({ authority: a.authority, issuers: [...a.issuers], mints: a.mints, ...act });
      log(`  ${[...a.issuers].join(", ")}: ${act.times.length} transactions by the mint authority${act.complete ? "" : " (partial)"}`);
    } catch (err) {
      solana.authorities.push({ authority: a.authority, issuers: [...a.issuers], mints: a.mints, error: err.message });
      log(`  could not read activity of ${a.authority}: ${err.message}`);
    }
  }
  return solana;
}
