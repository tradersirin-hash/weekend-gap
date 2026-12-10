import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pageMeta, applyMeta, editionSentence, weekday } from "../src/pagemeta.mjs";

const edition = (over = {}) => ({
  id: "2026-12-07",
  label: "Weekend of Dec 5–6, 2026",
  nextSession: "2026-12-07",
  agg: { scored: 47, hits: 27, skill: 0.0899 },
  ...over,
});

const files = (e = edition()) => ({
  "report.json": {
    editions: [
      { id: "2026-12-14", status: "live" },
      { id: e.id, status: "complete" },
    ],
    season: { from: "2025-07-07", breaks: 79, agg: { scored: 1502, hitRate: 0.6358, skill: 0.063, skillPre: 0.381 } },
  },
  [`editions/${e.id}.json`]: e,
});

test("the index page leads with the newest scored edition, not the live one", () => {
  const p = pageMeta(files())["index.html"];
  assert.equal(p.title, "Weekend Gap · Weekend of Dec 5–6, 2026: 27 of 47 called");
  assert.match(p.description, /pointed the same way as Monday's opening gap for 27 of them, and removed 9% of the error/);
  assert.match(p.description, /Since July 2025, across 79 weekends and holidays, .* 64% of 1,502 stock-weekends\./);
  assert.match(p.description, /Data by Coingecko API\.$/);
  assert.equal(p.url, "https://tradersirin-hash.github.io/weekend-gap/");
  assert.equal(p.image, "https://tradersirin-hash.github.io/weekend-gap/assets/og.png");
});

test("the season page carries the season scores", () => {
  const p = pageMeta(files(), "https://example.org/wg/")["season.html"];
  assert.equal(p.title, "Weekend Gap · Season: 79 market breaks");
  assert.match(p.description, /removed 6% .* by 9:00 AM ET, after US overnight trading, 38%\./);
  assert.equal(p.url, "https://example.org/wg/season.html");
});

test("a holiday names the day the market reopens, and a worse-than-naive break says so", () => {
  assert.equal(weekday("2026-11-27"), "Friday");
  const s = editionSentence(edition({ label: "Nov 26, 2026 (Thanksgiving)", nextSession: "2026-11-27", agg: { scored: 20, hits: 9, skill: -0.12 } }));
  assert.match(s, /Friday's opening gap for 9 of them, but did worse than assuming/);
  assert.match(editionSentence(edition({ agg: { scored: 0, hits: 0, skill: null } })), /no direction to call/);
});

test("the tags are escaped and the lead replaces the loading line", () => {
  const html = readFileSync("site/index.html", "utf8");
  const out = applyMeta(html, { title: 'A "quoted" <title>', description: "x & y", url: "u", image: "i", lead: "Lead <b>text</b>" });
  assert.match(out, /<title>A &quot;quoted&quot; &lt;title&gt;<\/title>/);
  assert.match(out, /<meta property="og:description" content="x &amp; y" \/>/);
  assert.match(out, /<meta name="twitter:card" content="summary_large_image" \/>/);
  assert.match(out, /<!-- lead --><p class="loading">Lead &lt;b&gt;text&lt;\/b&gt;<\/p><!-- \/lead -->/);
  assert.equal(applyMeta(out, { title: "t", description: "d", url: "u", image: "i" }).match(/page-meta: written/g).length, 1);
  assert.throws(() => applyMeta("<html></html>", { title: "t" }), /page-meta/);
});

test("every page the build rewrites has the marker block", () => {
  for (const file of Object.keys(pageMeta(files()))) {
    assert.match(readFileSync(`site/${file}`, "utf8"), /<!-- page-meta[\s\S]*<!-- \/page-meta -->/, file);
  }
});
