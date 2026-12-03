// Turns the fetched dataset into the JSON files the site reads (site/data).
import { breaksBetween, session, etParts, etTime, addDays, closeMinutes } from "../site/lib/calendar.js";
import { series, measureBreak, aggregate, robustness, robustnessPair, spreadBySession, sessionGroup, primaryAt, round } from "./analysis.mjs";

const DAY = 86400e3;
const H = 3600e3;
const CHART_DAYS = 42;

export function buildReport(ds) {
  const now = ds.fetchedAt;
  const sessionCache = new Map();
  const sessionOf = (ms) => {
    let s = sessionCache.get(ms);
    if (!s) sessionCache.set(ms, (s = session(ms)));
    return s;
  };

  const S = {};
  for (const [addr, c] of Object.entries(ds.candles)) S[addr] = series(c);
  // token OHLCV (Analyst): Coingecko's most liquid pool per token, an independent pool choice
  const T = {};
  for (const [mint, c] of Object.entries(ds.tokenSeries || {})) T[mint] = series(c);
  const mints = ds.solana?.mints || {};

  // breaks with at least a week of history before the close, up to the one in progress
  const breaks = breaksBetween(etParts(ds.historyFrom + 9 * DAY).date, addDays(etParts(now).date, 7)).filter((b) => b.lastClose <= now);

  const assetsOut = [];
  const assetFiles = {};
  const breakRows = new Map(breaks.map((b) => [b.id, []]));
  const tokenRowsByBreak = new Map(breaks.map((b) => [b.id, []]));

  for (const asset of ds.universe) {
    const tokens = asset.tokens.map((t) => ({
      ...t,
      ps: t.pools.filter((p) => S[p.address]?.n).map((p) => ({ key: p.address, s: S[p.address], mint: t.mint, dex: p.dex })),
    }));
    const allPools = tokens.flatMap((t) => t.ps);
    if (!allPools.length) continue;
    const tokenOfPool = new Map(tokens.flatMap((t) => t.ps.map((p) => [p.key, t])));
    const poolInfo = new Map(tokens.flatMap((t) => t.pools.map((p) => [p.address, p])));

    const assetRows = [];
    for (const b of breaks) {
      const extra = {
        "11:00": etTime(b.nextSession, 11 * 60),
        "12:00": etTime(b.nextSession, 12 * 60),
        close: etTime(b.nextSession, closeMinutes(b.nextSession)),
      };
      const row = measureBreak(allPools, b, now, extra);
      if (row.status === "no-data") continue;
      const allVenues = venueGap(ds.rwaCharts?.[asset.id], b, now);
      if (allVenues !== null) row.alt.allVenues = allVenues;
      const tok = tokenOfPool.get(row.pool);
      if (T[tok.mint]?.n) {
        const cg = measureBreak([{ key: `token:${tok.mint}`, s: T[tok.mint] }], b, now);
        if (cg.status === "scored" || cg.status === "flat") row.cgPool = { move: cg.move, gap: cg.gap };
      }
      const flags = [];
      const sc = mints[tok.mint]?.scaledUiAmount;
      if (sc?.newMultiplierEffective && sc.newMultiplierEffective > b.lastClose && sc.newMultiplierEffective <= b.refAt && sc.newMultiplier !== sc.multiplier) {
        flags.push("multiplier-change");
      }
      const out = {
        break: b.id,
        asset: asset.id,
        symbol: asset.symbol,
        name: asset.name,
        type: asset.type,
        token: tok.symbol,
        issuer: tok.issuer,
        dex: poolInfo.get(row.pool)?.dex,
        ...tidy(row),
        flags,
      };
      assetRows.push(out);
      breakRows.get(b.id).push(out);

      // the same break measured on each issuer's token separately
      if (tokens.length > 1) {
        for (const t of tokens) {
          if (!t.ps.length) continue;
          const tr = measureBreak(t.ps, b, now);
          if (tr.status === "no-data") continue;
          tokenRowsByBreak.get(b.id).push({ asset: asset.id, token: t.symbol, issuer: t.issuer, ...tidy(tr) });
        }
      }
    }

    // composite hourly series per token: each day, the pool with the most volume in the previous week
    const composite = new Map(tokens.map((t) => [t.mint, compositeSeries(t.ps, ds.historyFrom, now)]));
    const lead = [...tokens].sort((a, b) => b.volume24h - a.volume24h)[0];

    const issuerSpreads = tokens
      .filter((t) => t !== lead && composite.get(t.mint).n)
      .map((t) => ({
        token: t.symbol,
        issuer: t.issuer,
        vs: lead.symbol,
        vsIssuer: lead.issuer,
        bySession: spreadBySession(composite.get(lead.mint), composite.get(t.mint), sessionOf),
      }));

    const venueSpreads = [];
    for (const t of tokens) {
      if (t.ps.length < 2) continue;
      const main = primaryAt(t.ps, now, 24 * 30);
      if (!main) continue;
      for (const p of t.ps) {
        if (p.key === main.key) continue;
        venueSpreads.push({
          token: t.symbol,
          pool: p.key,
          dex: poolInfo.get(p.key)?.dex,
          pairedWith: poolInfo.get(p.key)?.pairedWith,
          vsPool: main.key,
          vsDex: poolInfo.get(main.key)?.dex,
          vsPairedWith: poolInfo.get(main.key)?.pairedWith,
          bySession: spreadBySession(main.s, p.s, sessionOf, now - 90 * DAY),
        });
      }
    }

    const volumeShare = volumeBySessionAll(allPools, sessionOf, now - 90 * DAY);

    const complete = assetRows.filter((r) => r.status === "scored" || r.status === "flat");
    const summary = {
      id: asset.id,
      symbol: asset.symbol,
      name: asset.name,
      type: asset.type,
      image: asset.image,
      tokenizedMarketCap: asset.tokenizedMarketCap,
      issuersAllChains: asset.issuersAllChains,
      solanaVolume24h: round(tokens.reduce((a, t) => a + t.volume24h, 0), 0),
      solanaLiquidity: round(tokens.reduce((a, t) => a + t.reserve, 0), 0),
      tokens: tokens.map((t) => ({
        symbol: t.symbol,
        name: t.name,
        issuer: t.issuer,
        mint: t.mint,
        coinId: t.coinId,
        volume24h: round(t.volume24h, 0),
        liquidity: round(t.reserve, 0),
        pools: t.pools.map((p) => ({ address: p.address, dex: p.dex, pairedWith: p.pairedWith, liquidity: round(p.reserve, 0), volume24h: round(p.volume24h, 0), createdAt: p.createdAt })),
        solana: mints[t.mint] || null,
      })),
      season: aggregate(complete),
      breaksMeasured: complete.length,
      volumeShare,
    };
    assetsOut.push(summary);

    assetFiles[`assets/${asset.id}.json`] = {
      id: asset.id,
      chart: tokens
        .map((t) => {
          const c = composite.get(t.mint);
          const pts = [];
          for (let i = 0; i < c.n; i++) if (c.ts[i] >= now - CHART_DAYS * DAY) pts.push([c.ts[i] / 1000, round(c.close[i], 4), round(c.vol[i], 0)]);
          return { token: t.symbol, issuer: t.issuer, points: pts };
        })
        .filter((x) => x.points.length),
      rows: assetRows.slice().reverse(),
      issuerSpreads,
      venueSpreads,
    };
  }

  // issuers' mint authorities on Solana: when do they sign transactions? Grouped per issuer (xStocks signs every
  // mint with one key; Backpack uses one key per token).
  const byIssuer = new Map();
  for (const a of ds.solana?.authorities || []) {
    const key = a.issuers.join(", ");
    const g = byIssuer.get(key) || { issuers: a.issuers, keys: 0, unread: 0, mints: 0, complete: true, times: [], from: ds.historyFrom };
    g.mints += a.mints;
    if (a.error || !a.times) g.unread++;
    else {
      g.keys++;
      g.times.push(...a.times);
      if (!a.complete) {
        g.complete = false;
        g.from = Math.max(g.from, a.times[0] ?? g.from);
      }
    }
    byIssuer.set(key, g);
  }
  const authorities = [...byIssuer.values()]
    .filter((g) => g.keys)
    .map((g) => {
      g.times.sort((x, y) => x - y);
      const counts = { open: 0, weeknight: 0, closed: 0 };
      for (const t of g.times) counts[sessionGroup(sessionOf(Math.floor(t / H) * H + H / 2))]++;
      return { ...g, total: g.times.length, counts };
    })
    .sort((x, y) => y.total - x.total);
  const hourShare = sessionHourShare(ds.historyFrom, now, sessionOf);

  // per-break editions, newest first
  const editions = breaks
    .map((b) => {
      const rows = breakRows.get(b.id);
      if (!rows.length) return null;
      const status = b.callAt > now ? "live" : b.refAt > now ? "pending" : "complete";
      const agg = aggregate(rows);
      const byAsset = new Map();
      for (const tr of tokenRowsByBreak.get(b.id)) {
        if (tr.move === null || tr.move === undefined) continue;
        (byAsset.get(tr.asset) || byAsset.set(tr.asset, []).get(tr.asset)).push(tr);
      }
      const issuerCalls = [...byAsset.entries()]
        .filter(([, v]) => v.length > 1)
        .map(([asset, v]) => ({
          asset,
          calls: v.map((x) => ({ token: x.token, issuer: x.issuer, move: x.move, gap: x.gap, status: x.status, weekendVolume: x.weekendVolume })),
          spread: round(Math.max(...v.map((x) => x.move)) - Math.min(...v.map((x) => x.move)), 5),
        }));
      return {
        id: b.id,
        label: b.label,
        kind: b.kind,
        status,
        lastSession: b.lastSession,
        nextSession: b.nextSession,
        holidays: b.holidays,
        earlyClose: b.earlyClose,
        closedHours: b.closedHours,
        times: { lastClose: b.lastClose, closedStart: b.closedStart, callAt: b.callAt, preOpenAt: b.preOpenAt, nextOpen: b.nextOpen, refAt: b.refAt },
        agg,
        rows: rows.sort((x, y) => (y.lookbackVolume || 0) - (x.lookbackVolume || 0)),
        issuerCalls,
        // transactions signed by each issuer's mint authority while no US venue traded the stocks
        issuerActivity: authorities
          .filter((a) => a.from === null || a.from <= b.closedStart)
          .map((a) => ({
            issuers: a.issuers,
            keys: a.keys,
            closed: a.times.filter((t) => t >= b.closedStart && t < Math.min(b.callAt, now)).length,
            lastSession: a.times.filter((t) => t >= b.lastClose - 7 * H && t < b.closedStart).length,
            nextSession: b.nextOpen <= now ? a.times.filter((t) => t >= b.nextOpen && t < Math.min(b.nextOpen + 7 * H, now)).length : null,
          })),
      };
    })
    .filter(Boolean)
    .reverse();

  const allRows = editions.flatMap((e) => e.rows);
  const done = allRows.filter((r) => r.status === "scored" || r.status === "flat");
  const season = {
    from: editions.length ? editions[editions.length - 1].id : null,
    to: editions.find((e) => e.status === "complete")?.id || null,
    breaks: editions.filter((e) => e.status === "complete").length,
    agg: aggregate(done),
    byKind: {
      weekend: aggregate(done.filter((r) => editionKind(editions, r.break) === "weekend")),
      holiday: aggregate(done.filter((r) => editionKind(editions, r.break) !== "weekend")),
    },
    robustness: {
      ...robustness(done, ["11:00", "12:00", "close", "allVenues"]),
      cgPool: robustnessPair(done, "cgPool"),
      liquid: pick(aggregate(done.filter((r) => r.lookbackVolume >= 50000)), ["n", "skill"]),
    },
    excluded: {
      thin: allRows.filter((r) => r.status === "thin").length,
      outlier: allRows.filter((r) => r.status === "outlier").length,
    },
    notable: notable(done, editions),
    byBreak: editions
      .filter((e) => e.status === "complete")
      .map((e) => ({ id: e.id, label: e.label, kind: e.kind, ...pick(e.agg, ["n", "scored", "hits", "hitRate", "skill", "pricedIn", "medianAbsGap"]) }))
      .reverse(),
  };

  const report = {
    generatedAt: now,
    mode: ds.mode,
    analyst: ds.analyst,
    historyFrom: ds.historyFrom,
    solana: {
      slot: ds.solana?.slot ?? null,
      readAt: ds.solana?.readAt ?? null,
      rpc: ds.solana?.rpc ?? null,
      hourShare,
      authorities: authorities.map(({ times, ...a }) => ({
        ...a,
        share: Object.fromEntries(Object.entries(a.counts).map(([k, v]) => [k, a.total ? round(v / a.total, 4) : null])),
        byWeekday: weekdayCounts(times),
      })),
    },
    calls: ds.calls,
    season,
    assets: assetsOut,
    editions: editions.map((e) => ({ id: e.id, label: e.label, kind: e.kind, status: e.status, n: e.agg.n, hitRate: e.agg.hitRate, skill: e.agg.skill })),
  };

  const files = { "report.json": report, ...assetFiles };
  for (const e of editions) files[`editions/${e.id}.json`] = e;
  return files;
}

/**
 * Gap measured on the all-venue tokenized price (/rwas/{id}/market_chart, hourly): from the last close to
 * 10:00 AM ET. Independent of the Solana pool used for the weekend move. null when the chart does not cover it.
 */
function venueGap(points, b, now) {
  if (!points?.length || b.refAt > now) return null;
  const at = (t) => {
    let best = null;
    for (const [ms, p] of points) {
      if (ms > t) break;
      best = [ms, p];
    }
    return best && t - best[0] <= 90 * 60e3 ? best[1] : null;
  };
  const c = at(b.lastClose);
  const r = at(b.refAt);
  return c && r ? r / c - 1 : null;
}

/** The breaks where the weekend price was most right and most wrong, measured against the last close. */
function notable(rows, editions) {
  const label = new Map(editions.map((e) => [e.id, e.label]));
  const pick = (r) => ({
    break: r.break,
    label: label.get(r.break),
    asset: r.asset,
    symbol: r.symbol,
    token: r.token,
    move: r.move,
    gap: r.gap,
    weekendVolume: r.weekendVolume,
  });
  // only breaks with real trading on Solana while the market was shut
  const scored = rows.filter((r) => r.status === "scored" && r.weekendVolume >= 25000);
  const best = scored
    .filter((r) => r.hit)
    .sort((a, b) => b.errNaive - b.errMove - (a.errNaive - a.errMove))
    .slice(0, 6)
    .map(pick);
  const worst = scored
    .sort((a, b) => b.errMove - b.errNaive - (a.errMove - a.errNaive))
    .filter((r) => r.errMove > r.errNaive)
    .slice(0, 6)
    .map(pick);
  return { best, worst };
}

/** Share of all hours in [from, to) that fall in each session group. */
function sessionHourShare(from, to, sessionOf) {
  const c = { open: 0, weeknight: 0, closed: 0 };
  for (let t = Math.floor(from / H) * H; t < to; t += H) c[sessionGroup(sessionOf(t + H / 2))]++;
  const n = c.open + c.weeknight + c.closed;
  return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, n ? round(v / n, 4) : null]));
}

/** Transactions per US Eastern weekday, Monday first. */
function weekdayCounts(times) {
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const out = Object.fromEntries(names.map((n) => [n, 0]));
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" });
  for (const t of times) out[fmt.format(new Date(t))]++;
  return out;
}

function editionKind(editions, id) {
  return editions.find((e) => e.id === id)?.kind;
}

/** Hourly series stitched from a token's pools: each UTC day uses the pool with the most volume in the week before. */
function compositeSeries(ps, from, to) {
  const candles = [];
  if (!ps.length) return series(candles);
  for (let d = Math.floor(from / DAY) * DAY; d < to; d += DAY) {
    const main = primaryAt(ps, d) || { s: ps[0].s };
    const s = main.s;
    for (let i = 0; i < s.n; i++) {
      if (s.ts[i] < d || s.ts[i] >= d + DAY) continue;
      candles.push([s.ts[i] / 1000, s.close[i], s.high[i], s.low[i], s.close[i], s.vol[i]]);
    }
  }
  return series(candles);
}

function volumeBySessionAll(ps, sessionOf, fromMs) {
  const v = { open: 0, weeknight: 0, closed: 0 };
  const hours = { open: 0, weeknight: 0, closed: 0 };
  const seen = new Set();
  for (const p of ps) {
    const s = p.s;
    for (let i = 0; i < s.n; i++) {
      if (s.ts[i] < fromMs) continue;
      const g = sessionGroup(sessionOf(s.ts[i] + H / 2));
      v[g] += s.vol[i];
      if (!seen.has(s.ts[i])) {
        seen.add(s.ts[i]);
        hours[g]++;
      }
    }
  }
  const tv = v.open + v.weeknight + v.closed;
  const th = hours.open + hours.weeknight + hours.closed;
  return Object.fromEntries(Object.keys(v).map((k) => [k, { volume: tv ? round(v[k] / tv, 4) : null, hours: th ? round(hours[k] / th, 4) : null }]));
}

function tidy(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === "number") out[k] = /Px$|^weekend(High|Low)$/.test(k) ? round(v, 6) : round(v, 6);
    else if (k === "alt") out[k] = Object.fromEntries(Object.entries(v).map(([a, x]) => [a, round(x, 6)]));
    else if (k === "cgPool") out[k] = { move: round(v.move, 6), gap: round(v.gap, 6) };
    else out[k] = v;
  }
  return out;
}

function pick(o, keys) {
  return Object.fromEntries(keys.map((k) => [k, o[k]]));
}
