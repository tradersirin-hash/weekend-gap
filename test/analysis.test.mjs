import test from "node:test";
import assert from "node:assert/strict";
import { series, priceAt, windowStats, measureBreak, aggregate, spreadBySession, primaryAt, robustnessPair } from "../src/analysis.mjs";
import { makeBreak, session } from "../site/lib/calendar.js";

const H = 3600;
// Build hourly candles from a price function over [fromIso, toIso)
function hourly(fromIso, toIso, priceOf, volOf = () => 1000) {
  const out = [];
  for (let t = Date.parse(fromIso) / 1000; t < Date.parse(toIso) / 1000; t += H) {
    const p = priceOf(t * 1000);
    const v = volOf(t * 1000);
    if (v === null) continue; // no trades this hour
    out.push([t, p, p * 1.001, p * 0.999, p, v]);
  }
  return out;
}

// Weekend of 28-29 Nov 2026: Fri 27 Nov early close 13:00 EST (18:00Z), call Sun 20:00 EST (Mon 01:00Z), ref Mon 10:00 EST (15:00Z)
const b = makeBreak("2026-11-27", "2026-11-30");

test("priceAt returns the close of the last finished hour and its age", () => {
  const s = series(hourly("2026-11-27T00:00:00Z", "2026-11-28T00:00:00Z", () => 100, (t) => (t < Date.parse("2026-11-27T12:00:00Z") ? 1 : null)));
  const p = priceAt(s, Date.parse("2026-11-27T18:00:00Z"));
  assert.equal(p.price, 100);
  assert.equal(p.ageH, 6); // last candle 11:00-12:00Z
  assert.equal(priceAt(s, Date.parse("2026-11-26T00:00:00Z")), null);
});

test("a weekend price that moves toward Monday's price scores a hit and positive skill", () => {
  // 100 until Friday close, drifts to 104 over the weekend, opens at 105 on Monday
  const price = (t) => (t < b.lastClose ? 100 : t < b.callAt ? 104 : 105);
  const s = series(hourly("2026-11-15T00:00:00Z", "2026-11-30T20:00:00Z", price));
  const row = measureBreak([{ key: "pool", s }], b, Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(row.status, "scored");
  assert.ok(Math.abs(row.gap - 0.05) < 1e-12);
  assert.ok(Math.abs(row.move - 0.04) < 1e-12);
  assert.equal(row.hit, true);
  assert.ok(row.errMove < row.errNaive);
  const agg = aggregate([row]);
  assert.equal(agg.hits, 1);
  assert.ok(Math.abs(agg.skill - 0.8) < 1e-9); // 1 - 0.01/0.05
});

test("a weekend price that moves the wrong way is a miss with negative skill", () => {
  const price = (t) => (t < b.lastClose ? 100 : t < b.callAt ? 98 : 103);
  const s = series(hourly("2026-11-15T00:00:00Z", "2026-11-30T20:00:00Z", price));
  const row = measureBreak([{ key: "pool", s }], b, Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(row.hit, false);
  assert.ok(aggregate([row]).skill < 0);
});

test("status: live during the weekend, pending before the reference, thin without trades", () => {
  const s = series(hourly("2026-11-15T00:00:00Z", "2026-11-30T20:00:00Z", () => 100));
  assert.equal(measureBreak([{ key: "p", s }], b, Date.parse("2026-11-29T12:00:00Z")).status, "live");
  assert.equal(measureBreak([{ key: "p", s }], b, Date.parse("2026-11-30T14:00:00Z")).status, "pending");
  const quiet = series(hourly("2026-11-15T00:00:00Z", "2026-11-30T20:00:00Z", () => 100, (t) => (t > Date.parse("2026-11-27T06:00:00Z") ? null : 5)));
  assert.equal(measureBreak([{ key: "p", s: quiet }], b, Date.parse("2026-12-01T00:00:00Z")).status, "thin");
  const flat = measureBreak([{ key: "p", s }], b, Date.parse("2026-12-01T00:00:00Z"));
  assert.equal(flat.status, "flat");
  assert.equal(flat.hit, null);
});

test("the main pool is the one with the most volume in the week before the close", () => {
  const big = series(hourly("2026-11-15T00:00:00Z", "2026-11-30T20:00:00Z", () => 100, () => 5000));
  const small = series(hourly("2026-11-15T00:00:00Z", "2026-11-30T20:00:00Z", () => 101, () => 10));
  assert.equal(primaryAt([{ key: "small", s: small }, { key: "big", s: big }], b.lastClose).key, "big");
});

test("windowStats counts only candles inside the window", () => {
  const s = series(hourly("2026-11-28T00:00:00Z", "2026-11-28T10:00:00Z", () => 50, () => 2));
  const w = windowStats(s, Date.parse("2026-11-28T02:00:00Z"), Date.parse("2026-11-28T05:00:00Z"));
  assert.equal(w.hours, 3);
  assert.equal(w.volume, 6);
});

test("spreads are split by session and use only hours where both traded", () => {
  const a = series(hourly("2026-11-27T00:00:00Z", "2026-11-30T00:00:00Z", () => 100));
  const bb = series(hourly("2026-11-27T00:00:00Z", "2026-11-30T00:00:00Z", (t) => (session(t + 1800e3) === "closed" ? 101 : 100.1)));
  const sp = spreadBySession(a, bb, session);
  assert.equal(sp.closed.medianAbsBps, 100);
  assert.equal(sp.open.medianAbsBps, 10);
});

test("robustnessPair scores a full re-measurement and skips rows without one", () => {
  const rows = [
    { status: "scored", cgPool: { move: 0.01, gap: 0.02 } },
    { status: "flat", cgPool: { move: 0, gap: 0.001 } },
    { status: "scored" },
    { status: "thin", cgPool: { move: 0.5, gap: -0.5 } },
  ];
  const r = robustnessPair(rows, "cgPool");
  assert.equal(r.n, 2);
  assert.ok(Math.abs(r.skill - (1 - 0.011 / 0.021)) < 1e-12);
});
