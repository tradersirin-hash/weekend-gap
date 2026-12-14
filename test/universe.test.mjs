import { test } from "node:test";
import assert from "node:assert/strict";
import { buildUniverse } from "../src/universe.mjs";

// token mint -> [24h volume, liquidity], and the listed stock each one tracks
const MARKET = {
  MintA: [100000, 200000], // qualifies
  MintB: [8000, 60000], // volume too low for a newcomer, enough to stay
  MintC: [0, 200000], // no volume at all (a weekend): too little for a newcomer, enough to stay
  MintD: [30000, 40000], // liquidity too low for a newcomer, enough to stay
  MintE: [50000, 20000], // liquidity too low even to stay
};
const STOCK = { MintA: "aaa", MintB: "bbb", MintC: "ccc", MintD: "ddd", MintE: "eee" };
const POOLS = {
  MintA: [["P1", 500000], ["P2", 300000], ["P3", 100000], ["P4", 50000], ["P5", 15000], ["P6", 5000]],
  MintB: [["B1", 60000]],
  MintC: [["C1", 200000]],
  MintD: [["D1", 40000]],
  MintE: [["E1", 20000]],
};

function fakeCg() {
  const mintOf = Object.fromEntries(Object.entries(STOCK).map(([m, s]) => [s, m]));
  return {
    mode: "pro",
    analyst: true,
    async get(path, params = {}) {
      if (path === "/rwas/issuers/list") return [{ id: "xstocks-ecosystem" }];
      if (path.startsWith("/rwas/issuers/")) {
        return { name: "xStocks", tokens: Object.keys(MARKET).map((m) => ({ id: `${STOCK[m]}-x`, symbol: `${STOCK[m].toUpperCase()}x`, name: `${STOCK[m]} xStock`, platforms: { solana: m } })) };
      }
      if (path.startsWith("/onchain/networks/solana/tokens/multi/")) {
        const mints = path.split("/").pop().split(",");
        return { data: mints.map((m) => ({ attributes: { address: m, volume_usd: { h24: String(MARKET[m][0]) }, total_reserve_in_usd: String(MARKET[m][1]), price_usd: "1" } })) };
      }
      if (path === "/rwas/markets") {
        return params.symbols.split(",").filter((s) => mintOf[s]).map((s) => ({ id: s, symbol: s, name: `${s} Inc`, asset_type: "stock", tokenized_market_data: {} }));
      }
      if (path.endsWith("/pools")) {
        const mint = path.split("/")[5];
        return {
          data: POOLS[mint].map(([address, reserve]) => ({
            attributes: { address, name: address, reserve_in_usd: String(reserve), volume_usd: { h24: "1" } },
            relationships: { base_token: { data: { id: `solana_${mint}` } }, quote_token: { data: { id: "solana_USDC" } }, dex: { data: { id: "raydium" } } },
          })),
          included: [],
        };
      }
      if (path.startsWith("/rwas/")) {
        const id = path.split("/")[2];
        return { tokens: [{ platforms: { solana: mintOf[id] }, issuer_details: { name: "xStocks" } }] };
      }
      throw new Error(`unexpected call ${path}`);
    },
  };
}

const mints = (u) => u.flatMap((a) => a.tokens.map((t) => t.mint)).sort();
const pools = (u, mint) => u.flatMap((a) => a.tokens).find((t) => t.mint === mint).pools.map((p) => p.address);
const prev = (spec) => Object.entries(spec).map(([mint, ps]) => ({ id: STOCK[mint], tokens: [{ mint, pools: ps.map((address) => ({ address })) }] }));

test("a first build takes only tokens over both bars, and the largest pools", async () => {
  const u = await buildUniverse(fakeCg(), { log: () => {} });
  assert.deepEqual(mints(u), ["MintA"]);
  assert.deepEqual(pools(u, "MintA"), ["P1", "P2", "P3"]);
});

test("tokens from the last build stay while their liquidity holds, whatever the day's volume, and leave when it falls", async () => {
  const u = await buildUniverse(fakeCg(), { log: () => {}, previous: prev({ MintB: ["B1"], MintC: ["C1"], MintD: ["D1"], MintE: ["E1"] }) });
  assert.deepEqual(mints(u), ["MintA", "MintB", "MintC", "MintD"]);
});

test("pools from the last build stay while still listed with some liquidity", async () => {
  const u = await buildUniverse(fakeCg(), { log: () => {}, previous: prev({ MintA: ["P4", "P5", "P6", "Gone"] }) });
  assert.deepEqual(pools(u, "MintA"), ["P1", "P2", "P3", "P4", "P5"]);
});

test("the token cap never pushes out a token the last build covered", async () => {
  const u = await buildUniverse(fakeCg(), { log: () => {}, maxTokens: 1, previous: prev({ MintB: ["B1"] }) });
  assert.deepEqual(mints(u), ["MintB"]);
});
