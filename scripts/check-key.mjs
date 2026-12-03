// Checks the Coingecko API key in .env without printing it.
//
//   npm run key
//
// Reports whether the key is accepted, its plan, rate limit and monthly call credits left, and whether an
// Analyst-only endpoint answers. Uses three API calls at most.
import { execFileSync } from "node:child_process";
import { loadEnv } from "../src/env.mjs";
import { CoingeckoClient } from "../src/coingecko.mjs";

loadEnv();
const key = (process.env.COINGECKO_API_KEY || "").trim();
const plan = (process.env.COINGECKO_PLAN || "pro").toLowerCase();

try {
  execFileSync("git", ["check-ignore", "-q", ".env"], { stdio: "ignore" });
  console.log(".env is ignored by git.");
} catch {
  console.log("WARNING: git does not ignore .env here. Never commit it.");
  process.exitCode = 1;
}

if (!key) {
  console.log("No COINGECKO_API_KEY in .env: `npm run data` runs keyless (25 tokens, 120 days).");
  process.exit();
}
console.log(`Key found (${key.length} characters, not shown). COINGECKO_PLAN=${plan}.`);

const cg = new CoingeckoClient({ apiKey: key, plan, log: () => {} });
let info;
try {
  info = await cg.keyInfo();
} catch (err) {
  console.log(`Not accepted (${err.status ?? "network error"}). ${err.hint || err.message}`);
  process.exit(1);
}
console.log(`Accepted on ${cg.mode === "pro" ? "pro-api.coingecko.com" : "api.coingecko.com"}.`);
if (cg.mode === "pro") {
  const n = (v) => (v == null ? "?" : v.toLocaleString("en-US"));
  console.log(`Plan: ${info.plan ?? "?"} · ${n(info.perMin)} requests/min · ${n(info.remainingThisMonth)} of ${n(info.monthlyCredits)} monthly call credits left`);

  // One Analyst-only endpoint: the all-venue tokenized price behind the second reference.
  try {
    const list = await cg.get("/rwas/markets", { per_page: 1, order: "volume_desc" }, { ttl: 0 });
    const id = Array.isArray(list) ? list[0]?.id : list?.data?.[0]?.id;
    if (!id) throw new Error("no RWA id in /rwas/markets");
    const d = await cg.get(`/rwas/${id}/market_chart`, { days: 1, interval: "hourly" }, { ttl: 0 });
    console.log(d?.tokenized_prices?.length ? "Analyst endpoints: available (/rwas/{id}/market_chart answered)." : "Analyst endpoints: answered, but with no data.");
  } catch (err) {
    console.log(`Analyst endpoints: not available with this key (${err.status ?? err.message}). The build will skip them.`);
  }
}
