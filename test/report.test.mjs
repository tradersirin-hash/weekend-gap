import test from "node:test";
import assert from "node:assert/strict";
import { buildReport } from "../src/report.mjs";
import { session } from "../site/lib/calendar.js";

// Three weeks of synthetic hourly candles for two issuers of one stock. While the market is closed the price drifts
// up 1%, and the next session opens 2% above the last close.
function candles(fromIso, toIso, level) {
  const out = [];
  let base = 100 * level;
  let prevClosed = false;
  for (let t = Date.parse(fromIso); t < Date.parse(toIso); t += 3600e3) {
    const closed = session(t + 1800e3) === "closed";
    if (prevClosed && !closed) base *= 1.02; // reopen
    const p = closed ? base * 1.01 : base;
    prevClosed = closed;
    out.push([t / 1000, p, p, p, p, closed ? 500 : 5000]);
  }
  return out;
}

const fetchedAt = Date.parse("2026-12-01T20:00:00Z");
const dataset = {
  fetchedAt,
  mode: "keyless",
  analyst: false,
  historyFrom: Date.parse("2026-11-01T00:00:00Z"),
  universe: [
    {
      id: "examplecorp",
      symbol: "EXC",
      name: "Example Corp",
      type: "stock",
      image: null,
      tokenizedMarketCap: 1e8,
      issuersAllChains: 2,
      tokens: [
        { coinId: "exc-a", symbol: "EXCx", name: "Example xStock", mint: "MintA", issuer: "Issuer A", volume24h: 900000, reserve: 500000, pools: [{ address: "PoolA", dex: "DEX One", pairedWith: "USDC", reserve: 500000, volume24h: 900000 }] },
        { coinId: "exc-b", symbol: "EXC", name: "Example", mint: "MintB", issuer: "Issuer B", volume24h: 100000, reserve: 80000, pools: [{ address: "PoolB", dex: "DEX Two", pairedWith: "SOL", reserve: 80000, volume24h: 100000 }] },
      ],
    },
  ],
  candles: {
    PoolA: candles("2026-11-01T00:00:00Z", "2026-12-01T20:00:00Z", 1),
    PoolB: candles("2026-11-01T00:00:00Z", "2026-12-01T20:00:00Z", 1.001),
  },
  tokenSeries: { MintA: candles("2026-11-01T00:00:00Z", "2026-12-01T20:00:00Z", 1.002) },
  solana: {
    slot: 1,
    readAt: fetchedAt,
    rpc: "example",
    mints: { MintA: { program: "Token-2022", mintAuthority: "AuthA", scaledUiAmount: { multiplier: 1, newMultiplier: 1.01, newMultiplierEffective: Date.parse("2026-11-28T12:00:00Z") } }, MintB: null },
    authorities: [{ authority: "AuthA", issuers: ["Issuer A"], mints: 1, complete: true, failed: 0, times: [Date.parse("2026-11-27T16:00:00Z"), Date.parse("2026-11-30T16:00:00Z")] }],
  },
  calls: [{ endpoint: "/rwas/list", live: 1, cached: 0, skipped: 0 }],
};

test("buildReport produces editions, season and per-stock files", () => {
  const files = buildReport(dataset);
  const report = files["report.json"];
  assert.ok(report.editions.length >= 3);
  assert.ok(files["assets/examplecorp.json"]);

  const tg = files["editions/2026-11-30.json"]; // weekend after Thanksgiving
  assert.equal(tg.status, "complete");
  const row = tg.rows[0];
  assert.equal(row.token, "EXCx"); // the most traded pool is used
  assert.ok(Math.abs(row.move - 0.01) < 1e-6);
  assert.ok(Math.abs(row.gap - 0.02) < 1e-6);
  assert.equal(row.hit, true);
  assert.deepEqual(row.flags, ["multiplier-change"]);
  assert.equal(tg.issuerCalls.length, 1);
  assert.equal(tg.issuerActivity[0].closed, 0);
  assert.equal(tg.issuerActivity[0].lastSession, 1);

  assert.equal(report.season.agg.hits, report.season.agg.scored);
  assert.ok(Math.abs(report.season.agg.skill - 0.5) < 1e-6); // 1 - |2% - 1%| / 2%
  assert.ok(Math.abs(report.season.agg.pricedIn - 0.5) < 1e-6);
  // the same breaks re-measured on the token OHLCV series
  assert.equal(report.season.robustness.cgPool.n, report.season.agg.n);
  assert.ok(Math.abs(report.season.robustness.cgPool.skill - 0.5) < 1e-6);
  assert.equal(report.solana.authorities[0].counts.open, 2);
});
