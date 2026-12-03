// Coingecko API client for the data build (Node only; the site never sees a key).
//
// Three modes, picked from .env:
//   pro      COINGECKO_API_KEY + COINGECKO_PLAN=pro   -> pro-api.coingecko.com (Analyst and paid plans)
//   demo     COINGECKO_API_KEY + COINGECKO_PLAN=demo  -> api.coingecko.com with a Demo key
//   keyless  no key                                   -> api.coingecko.com without a key, and onchain
//            paths through the public GeckoTerminal API (api.geckoterminal.com/api/v2), which serves the
//            same onchain data as /onchain/... for free at a low rate.
//
// Every response is cached on disk (cache/cg). Calls are paced per host, 429s are retried, and every
// endpoint used is counted so the site can show exactly which calls produced the report.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const HOSTS = {
  pro: { base: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key", perMin: 400 },
  demo: { base: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key", perMin: 28 },
  keyless: { base: "https://api.coingecko.com/api/v3", header: null, perMin: 5 },
  gtPublic: { base: "https://api.geckoterminal.com/api/v2", header: null, perMin: 25 },
};

export class CoingeckoClient {
  constructor({ apiKey = "", plan = "pro", cacheDir = "cache/cg", log = console.log } = {}) {
    this.apiKey = apiKey.trim();
    this.mode = this.apiKey ? (plan === "demo" ? "demo" : "pro") : "keyless";
    this.cacheDir = cacheDir;
    this.log = log;
    this.nextAt = new Map(); // host -> earliest time of next request
    this.rates = new Map(); // host -> current requests per minute
    this.caps = new Map(); // host -> rate limit reported for this key (see keyInfo)
    this.calls = new Map(); // endpoint template -> { live, cached, skipped }
    mkdirSync(cacheDir, { recursive: true });
  }

  /** True when Analyst-only endpoints (token OHLCV, RWA charts and tickers, deep history) are available. */
  get analyst() {
    return this.mode === "pro";
  }

  route(path) {
    if (this.mode === "keyless" && path.startsWith("/onchain/")) {
      return { host: HOSTS.gtPublic, hostKey: "gtPublic", url: HOSTS.gtPublic.base + path.slice("/onchain".length) };
    }
    const host = HOSTS[this.mode];
    return { host, hostKey: this.mode, url: host.base + path };
  }

  count(tpl, kind) {
    const c = this.calls.get(tpl) || { live: 0, cached: 0, skipped: 0 };
    c[kind]++;
    this.calls.set(tpl, c);
  }

  /**
   * GET a Coingecko API v3 path.
   * @param {string} path   e.g. "/rwas/list" or "/onchain/networks/solana/pools/<addr>/ohlcv/hour"
   * @param {object} params query parameters
   * @param {object} opts
   * @param {string} opts.tpl      endpoint template for the call log, e.g. "/onchain/networks/solana/pools/{address}/ohlcv/{timeframe}"
   * @param {number} [opts.ttl]    cache lifetime in ms (Infinity = never refetch); default 6 hours
   * @param {boolean} [opts.paid]  Analyst-only endpoint: skipped (returns null) without a paid key
   */
  async get(path, params = {}, { tpl = path, ttl = 6 * 3600e3, paid = false } = {}) {
    if (paid && !this.analyst) {
      this.count(tpl, "skipped");
      return null;
    }
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")).toString();
    const { host, hostKey, url: base } = this.route(path);
    const url = qs ? `${base}?${qs}` : base;
    const file = join(this.cacheDir, createHash("sha1").update(`${this.mode}|${url}`).digest("hex") + ".json");

    if (existsSync(file)) {
      try {
        const hit = JSON.parse(readFileSync(file, "utf8"));
        if (Date.now() - hit.fetchedAt < ttl) {
          this.count(tpl, "cached");
          return hit.data;
        }
      } catch {
        /* corrupt cache entry: refetch */
      }
    }

    const data = await this.fetchJson(url, host, hostKey);
    writeFileSync(file, JSON.stringify({ fetchedAt: Date.now(), url, data }));
    this.count(tpl, "live");
    return data;
  }

  /**
   * Checks the key without revealing it. Pro: GET /key (plan, rate limit, monthly call credits). Demo: GET /ping.
   * A rejected key throws an error with .status and a plain-language .hint.
   */
  async keyInfo() {
    if (this.mode === "keyless") return { mode: "keyless" };
    const { host, hostKey, url } = this.route(this.mode === "pro" ? "/key" : "/ping");
    let data;
    try {
      data = await this.fetchJson(url, host, hostKey);
    } catch (err) {
      err.hint = keyHint(this.mode, err);
      throw err;
    }
    const info = { mode: this.mode };
    if (this.mode === "pro") {
      info.plan = typeof data?.plan === "string" ? data.plan : null;
      info.perMin = num(data?.rate_limit_request_per_minute);
      info.monthlyCredits = num(data?.monthly_call_credit);
      info.usedThisMonth = num(data?.current_total_monthly_calls);
      info.remainingThisMonth = num(data?.current_remaining_monthly_calls);
      if (info.perMin) {
        // stay a little under the key's own limit
        const cap = Math.max(1, Math.min(host.perMin, Math.floor(info.perMin * 0.9)));
        this.caps.set(hostKey, cap);
        this.rates.set(hostKey, Math.min(this.rate(hostKey, host), cap));
      }
    }
    return info;
  }

  // Adaptive pacing: start at the plan's rate, slow down on every 429, creep back up after successes.
  cap(hostKey, host) {
    return this.caps.get(hostKey) ?? host.perMin;
  }

  rate(hostKey, host) {
    if (!this.rates.has(hostKey)) this.rates.set(hostKey, this.cap(hostKey, host));
    return this.rates.get(hostKey);
  }

  async pace(hostKey, host) {
    const gap = 60000 / this.rate(hostKey, host);
    const now = Date.now();
    const at = Math.max(now, this.nextAt.get(hostKey) || 0);
    this.nextAt.set(hostKey, at + gap);
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  }

  async fetchJson(url, host, hostKey, attempt = 0) {
    await this.pace(hostKey, host);
    const headers = { accept: "application/json", "user-agent": "weekend-gap/0.1" };
    if (host.header) headers[host.header] = this.apiKey;
    let res;
    try {
      res = await fetch(url, { headers, signal: AbortSignal.timeout(45000) });
    } catch (err) {
      if (attempt < 4) {
        await sleep(3000 * (attempt + 1));
        return this.fetchJson(url, host, hostKey, attempt + 1);
      }
      throw new Error(`Network error for ${redact(url)}: ${err.message}`);
    }
    if (res.status === 429 || res.status >= 500) {
      if (attempt < 8) {
        let wait;
        if (res.status === 429) {
          const r = Math.max(2, this.rate(hostKey, host) * 0.6);
          this.rates.set(hostKey, r);
          wait = Number(res.headers.get("retry-after")) * 1000 || Math.max(10000, 120000 / r);
          this.log(`  rate limited by ${new URL(url).host}: now ${r.toFixed(1)} requests/min, retrying in ${Math.round(wait / 1000)} s`);
        } else {
          wait = Math.min(60000, 5000 * 2 ** attempt);
          this.log(`  ${res.status} from ${new URL(url).host}, retrying in ${Math.round(wait / 1000)} s`);
        }
        this.nextAt.set(hostKey, Date.now() + wait);
        return this.fetchJson(url, host, hostKey, attempt + 1);
      }
    }
    if (res.ok) this.rates.set(hostKey, Math.min(this.cap(hostKey, host), this.rate(hostKey, host) + 0.2));
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const err = new Error(`Coingecko API ${res.status} for ${redact(url)}: ${body.slice(0, 200)}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  /** Endpoint usage for the site's "calls behind this report" panel. */
  callLog() {
    return [...this.calls.entries()]
      .map(([endpoint, c]) => ({ endpoint, ...c }))
      .sort((a, b) => a.endpoint.localeCompare(b.endpoint));
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Coingecko answers a key sent to the wrong root URL with a message naming the right one.
function keyHint(mode, err) {
  const msg = String(err.message || "");
  if (mode === "pro" && /demo api key|10011/i.test(msg)) return "This looks like a Demo key: set COINGECKO_PLAN=demo in .env.";
  if (mode === "demo" && /pro api key|10010/i.test(msg)) return "This looks like a paid (Analyst) key: set COINGECKO_PLAN=pro in .env.";
  if (err.status === 401 || err.status === 403) return "The key was rejected: check it is pasted in full, with no quotes or spaces, and has not expired.";
  return "";
}

function redact(url) {
  return url.replace(/(x_cg_(pro|demo)_api_key=)[^&]+/g, "$1***");
}
