// The measurements behind the report. Pure functions over hourly candles; no network.
//
// For every market break (weekend or holiday) and every asset:
//   close  Solana price at the last regular close before the break ("Friday close")
//   call   Solana price at 20:00 ET the evening before the next session, when US overnight venues reopen.
//          Between the end of after-hours and this moment no US venue trades the stock: this price was set on
//          Solana (and other 24/7 venues) alone.
//   pre    Solana price at 9:00 ET on the next session day, after the US overnight and pre-market sessions
//   ref    Solana price at 10:00 ET, 30 minutes after the opening bell, when issuers and market makers can
//          hedge in the listed market again: "the answer"
//
//   gap  = ref / close - 1    how far the stock moved across the break
//   move = call / close - 1   how far Solana had moved it by the time US venues reopened
//
// A naive forecaster would say "Monday opens where Friday closed" (error |gap|). The weekend price is useful if
// it lands closer to Monday's price (error |gap - move|). The report counts direction hits and the share of the
// naive error the weekend price removed (skill = 1 - sum|gap - move| / sum|gap|).
const H = 3600e3;

export const THRESHOLDS = {
  flatGap: 0.0025, // |gap| below 0.25%: no direction to call
  noMove: 0.0005, // |move| below 0.05%: the weekend price did not move
  outlier: 0.25, // |gap| or |weekend move| above 25%: almost surely a corporate action or a pool glitch, excluded
  maxCloseAgeH: 6, // no trade within 6 h before the close: too thin
  maxRefAgeH: 3, // no trade within 3 h before the reference: too thin
  primaryLookbackH: 168, // the main pool is the one with the most volume in the 7 days before the close
};

/** Index candles [tsSeconds, o, h, l, c, v] for fast lookups. */
export function series(candles) {
  const ts = new Float64Array(candles.length);
  const close = new Float64Array(candles.length);
  const vol = new Float64Array(candles.length);
  const high = new Float64Array(candles.length);
  const low = new Float64Array(candles.length);
  candles.forEach((c, i) => {
    ts[i] = c[0] * 1000;
    high[i] = c[2];
    low[i] = c[3];
    close[i] = c[4];
    vol[i] = c[5];
  });
  return { ts, close, vol, high, low, n: candles.length };
}

/** Index of the last candle that ended at or before t (candle i covers [ts, ts + 1 h)). -1 if none. */
function lastEndedBy(s, t) {
  let lo = 0;
  let hi = s.n - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s.ts[mid] + H <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Last traded price at time t (close of the last hourly candle that ended by t) and its age in hours. */
export function priceAt(s, t) {
  const i = lastEndedBy(s, t);
  if (i < 0) return null;
  return { price: s.close[i], ageH: (t - (s.ts[i] + H)) / H };
}

/** Volume, hours with trades, high and low of candles fully inside [a, b). */
export function windowStats(s, a, b) {
  let volume = 0;
  let hours = 0;
  let high = -Infinity;
  let low = Infinity;
  for (let i = Math.max(0, lastEndedBy(s, a)); i < s.n && s.ts[i] + H <= b; i++) {
    if (s.ts[i] < a) continue;
    volume += s.vol[i];
    if (s.vol[i] > 0) hours++;
    if (s.high[i] > high) high = s.high[i];
    if (s.low[i] < low) low = s.low[i];
  }
  return { volume, hours, high: hours ? high : null, low: hours ? low : null };
}

/** The pool with the most volume in the lookback window before t, among [{key, s}]. */
export function primaryAt(pools, t, lookbackH = THRESHOLDS.primaryLookbackH) {
  let best = null;
  let bestVol = 0;
  for (const p of pools) {
    const v = windowStats(p.s, t - lookbackH * H, t).volume;
    if (v > bestVol) {
      bestVol = v;
      best = p;
    }
  }
  return best ? { ...best, lookbackVolume: bestVol } : null;
}

/**
 * Measure one break for one token's pools (or one asset's pools across tokens).
 * @param {{key:string, s:object}[]} pools
 * @param {object} b    break from calendar.makeBreak
 * @param {number} now  data cut-off (ms)
 */
export function measureBreak(pools, b, now, extraRefs = {}) {
  const primary = primaryAt(pools, b.lastClose);
  if (!primary) return { status: "no-data" };
  const s = primary.s;
  const close = priceAt(s, b.lastClose);
  if (!close) return { status: "no-data", pool: primary.key };
  const callT = Math.min(b.callAt, now);
  const call = priceAt(s, callT);
  const pre = b.preOpenAt <= now ? priceAt(s, b.preOpenAt) : null;
  const ref = b.refAt <= now ? priceAt(s, b.refAt) : null;
  const weekend = windowStats(s, b.closedStart, callT);

  const row = {
    pool: primary.key,
    lookbackVolume: round(primary.lookbackVolume, 0),
    closePx: close.price,
    closeAgeH: round(close.ageH, 1),
    callPx: call?.price ?? null,
    callAgeH: call ? round(call.ageH, 1) : null,
    prePx: pre?.price ?? null,
    refPx: ref?.price ?? null,
    refAgeH: ref ? round(ref.ageH, 1) : null,
    move: call ? call.price / close.price - 1 : null,
    pre: pre ? pre.price / close.price - 1 : null,
    gap: ref ? ref.price / close.price - 1 : null,
    weekendVolume: round(weekend.volume, 0),
    weekendHours: weekend.hours,
    weekendHigh: weekend.high,
    weekendLow: weekend.low,
  };
  row.alt = {};
  for (const [name, t] of Object.entries(extraRefs)) {
    if (t > now) continue;
    const p = priceAt(s, t);
    if (p && p.ageH <= THRESHOLDS.maxRefAgeH) row.alt[name] = p.price / close.price - 1;
  }

  if (b.callAt > now) row.status = "live";
  else if (b.refAt > now) row.status = "pending";
  else if (close.ageH > THRESHOLDS.maxCloseAgeH || ref.ageH > THRESHOLDS.maxRefAgeH) row.status = "thin";
  else if (Math.abs(row.gap) > THRESHOLDS.outlier || Math.abs(row.move) > THRESHOLDS.outlier) row.status = "outlier";
  else row.status = Math.abs(row.gap) < THRESHOLDS.flatGap ? "flat" : "scored";

  if (row.status === "scored" || row.status === "flat") {
    row.hit = row.status === "scored" ? Math.abs(row.move) >= THRESHOLDS.noMove && Math.sign(row.move) === Math.sign(row.gap) : null;
    row.errNaive = Math.abs(row.gap);
    row.errMove = Math.abs(row.gap - row.move);
    row.errPre = row.pre === null ? null : Math.abs(row.gap - row.pre);
  }
  return row;
}

/** Aggregate measured rows (only "scored" and "flat" rows count). */
export function aggregate(rows) {
  const r = rows.filter((x) => x.status === "scored" || x.status === "flat");
  const scored = r.filter((x) => x.status === "scored");
  const hits = scored.filter((x) => x.hit).length;
  const sum = (f) => r.reduce((a, x) => a + f(x), 0);
  const naive = sum((x) => x.errNaive);
  const withPre = r.filter((x) => x.errPre !== null);
  const gg = sum((x) => x.gap * x.gap);
  return {
    n: r.length,
    scored: scored.length,
    hits,
    hitRate: scored.length ? hits / scored.length : null,
    skill: naive > 0 ? 1 - sum((x) => x.errMove) / naive : null,
    skillPre: withPre.length ? 1 - withPre.reduce((a, x) => a + x.errPre, 0) / withPre.reduce((a, x) => a + x.errNaive, 0) : null,
    closer: r.length ? r.filter((x) => x.errMove < x.errNaive).length / r.length : null,
    // share of the gap already in the weekend price: least-squares slope of move on gap, through the origin
    pricedIn: gg > 0 ? sum((x) => x.move * x.gap) / gg : null,
    medianAbsGap: median(r.map((x) => Math.abs(x.gap))),
    medianAbsMove: median(r.map((x) => Math.abs(x.move))),
    excluded: rows.filter((x) => ["thin", "outlier", "no-data"].includes(x.status)).length,
  };
}

/** Skill against alternative reference times, to show the result does not hinge on 10:00 ET. */
export function robustness(rows, names) {
  const out = {};
  for (const name of names) {
    const r = rows.filter((x) => (x.status === "scored" || x.status === "flat") && x.alt?.[name] !== undefined);
    const naive = r.reduce((a, x) => a + Math.abs(x.alt[name]), 0);
    const err = r.reduce((a, x) => a + Math.abs(x.alt[name] - x.move), 0);
    out[name] = { n: r.length, skill: naive > 0 ? 1 - err / naive : null };
  }
  return out;
}

/** Skill of a full re-measurement (its own weekend move and gap) stored on each row under `key`, e.g. another pool. */
export function robustnessPair(rows, key) {
  const r = rows.filter((x) => (x.status === "scored" || x.status === "flat") && x[key] && Number.isFinite(x[key].gap) && Number.isFinite(x[key].move));
  const naive = r.reduce((a, x) => a + Math.abs(x[key].gap), 0);
  const err = r.reduce((a, x) => a + Math.abs(x[key].gap - x[key].move), 0);
  return { n: r.length, skill: naive > 0 ? 1 - err / naive : null };
}

/**
 * Hourly price spread between two series, split by session. Only hours in which both traded count.
 * @returns {Record<string, {hours:number, medianAbsBps:number, medianBps:number}>}
 */
export function spreadBySession(a, b, sessionOf, fromMs = -Infinity) {
  const bByTs = new Map();
  for (let i = 0; i < b.n; i++) if (b.vol[i] > 0) bByTs.set(b.ts[i], b.close[i]);
  const buckets = {};
  for (let i = 0; i < a.n; i++) {
    if (a.ts[i] < fromMs || !(a.vol[i] > 0)) continue;
    const pb = bByTs.get(a.ts[i]);
    if (pb === undefined) continue;
    const bps = (pb / a.close[i] - 1) * 1e4;
    const key = sessionGroup(sessionOf(a.ts[i] + H / 2));
    (buckets[key] ||= []).push(bps);
  }
  const out = {};
  for (const [k, v] of Object.entries(buckets)) {
    out[k] = { hours: v.length, medianAbsBps: round(median(v.map(Math.abs)), 1), medianBps: round(median(v), 1) };
  }
  return out;
}

export function sessionGroup(s) {
  return s === "open" ? "open" : s === "closed" ? "closed" : "weeknight";
}

/** Volume share by session group vs share of hours, for one series. */
export function volumeBySession(s, sessionOf, fromMs = -Infinity) {
  const v = { open: 0, weeknight: 0, closed: 0 };
  for (let i = 0; i < s.n; i++) {
    if (s.ts[i] < fromMs) continue;
    v[sessionGroup(sessionOf(s.ts[i] + H / 2))] += s.vol[i];
  }
  const total = v.open + v.weeknight + v.closed;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, total ? x / total : null]));
}

export function median(xs) {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function round(x, d = 4) {
  if (x === null || x === undefined || !Number.isFinite(x)) return x ?? null;
  const f = 10 ** d;
  return Math.round(x * f) / f;
}
