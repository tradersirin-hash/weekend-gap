import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CoingeckoClient } from "../src/coingecko.mjs";

const KEY = "TEST-KEY-0123456789";
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function client(plan) {
  return new CoingeckoClient({ apiKey: KEY, plan, cacheDir: mkdtempSync(join(tmpdir(), "wg-cg-")), log: () => {} });
}

function mock(status, body, seen = []) {
  globalThis.fetch = async (url, opts) => {
    seen.push({ url: String(url), headers: opts.headers });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return seen;
}

test("keyInfo reads plan and limits from /key and stays under the key's rate limit", async () => {
  const seen = mock(200, { plan: "Analyst", rate_limit_request_per_minute: 30, monthly_call_credit: 500000, current_total_monthly_calls: 120, current_remaining_monthly_calls: 499880 });
  const cg = client("pro");
  const info = await cg.keyInfo();
  assert.equal(seen[0].url, "https://pro-api.coingecko.com/api/v3/key");
  assert.equal(seen[0].headers["x-cg-pro-api-key"], KEY);
  assert.deepEqual(info, { mode: "pro", plan: "Analyst", perMin: 30, monthlyCredits: 500000, usedThisMonth: 120, remainingThisMonth: 499880 });
  assert.ok(cg.rate("pro", { perMin: 400 }) <= 27);
});

test("a Demo key sent as pro gets a plain hint and the error never contains the key", async () => {
  mock(400, { status: { error_code: 10011, error_message: "If you are using Demo API key, please change your root URL from pro-api.coingecko.com to api.coingecko.com" } });
  await assert.rejects(client("pro").keyInfo(), (err) => {
    assert.equal(err.status, 400);
    assert.match(err.hint, /COINGECKO_PLAN=demo/);
    assert.ok(!err.message.includes(KEY));
    return true;
  });
});

test("a rejected key is reported as rejected", async () => {
  mock(401, { status: { error_code: 10002, error_message: "Invalid API key" } });
  await assert.rejects(client("pro").keyInfo(), (err) => err.status === 401 && /rejected/.test(err.hint));
});

test("demo keys are checked with /ping on the public root", async () => {
  const seen = mock(200, { gecko_says: "(V3) To the Moon!" });
  const info = await client("demo").keyInfo();
  assert.equal(seen[0].url, "https://api.coingecko.com/api/v3/ping");
  assert.equal(seen[0].headers["x-cg-demo-api-key"], KEY);
  assert.deepEqual(info, { mode: "demo" });
});

test("keyless mode makes no call", async () => {
  const seen = mock(500, {});
  const cg = new CoingeckoClient({ apiKey: "", cacheDir: mkdtempSync(join(tmpdir(), "wg-cg-")), log: () => {} });
  assert.deepEqual(await cg.keyInfo(), { mode: "keyless" });
  assert.equal(seen.length, 0);
});
