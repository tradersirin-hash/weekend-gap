// Embeddable card for one stock: <iframe src=".../embed.html?id=nvidia" width="520" height="330"></iframe>
// Shows the latest break (live or scored) and the stock's season record, with a small price chart.
import { loadJSON, CG_API } from "../lib/layout.js";
import { esc, pct, share, etTimeShort, signClass } from "../lib/format.js";
import { lineChart } from "../lib/charts.js";
import { session } from "../lib/calendar.js";

const app = document.getElementById("app");
const params = new URLSearchParams(location.search);
if (params.get("theme") === "light" || params.get("theme") === "dark") document.documentElement.dataset.theme = params.get("theme");

try {
  const report = await loadJSON("data/report.json");
  const asset = report.assets.find((a) => a.id === params.get("id")) || report.assets[0];
  const detail = await loadJSON(`data/assets/${encodeURIComponent(asset.id)}.json`);
  const latest = report.editions[0];
  const edition = await loadJSON(`data/editions/${latest.id}.json`);
  const row = edition.rows.find((r) => r.asset === asset.id);
  const page = new URL(`asset.html?id=${encodeURIComponent(asset.id)}`, location.href).href;
  const s = asset.season;

  const now =
    !row
      ? `<div><span class="muted small">Latest break</span><b>–</b><span class="small muted">not measured</span></div>`
      : edition.status === "complete"
        ? `<div><span class="muted small">Weekend move</span><b class="${signClass(row.move)}">${pct(row.move)}</b><span class="small muted">by ${esc(etTimeShort(edition.times.callAt))}</span></div>
           <div><span class="muted small">Gap at the open</span><b class="${signClass(row.gap)}">${pct(row.gap)}</b><span class="small muted">${row.status === "scored" ? (row.hit ? "direction called" : "direction missed") : "not scored"}</span></div>`
        : `<div><span class="muted small">${edition.status === "live" ? "Moving on Solana now" : "Weekend move"}</span><b class="${signClass(row.move)}">${pct(row.move)}</b><span class="small muted">since the last close</span></div>`;

  app.innerHTML = `
    <h1><a href="${esc(page)}" target="_blank" rel="noopener">${esc(asset.symbol)}</a> <span class="muted" style="font-weight:500">on Solana while Wall Street is closed</span></h1>
    <div class="small muted">${esc(edition.label)}${edition.status !== "complete" ? " (in progress)" : ""}</div>
    <div class="row">
      ${now}
      <div><span class="muted small">Season record</span><b>${s.scored ? `${s.hits} of ${s.scored}` : "–"}</b><span class="small muted">${share(s.skill)} of the error removed</span></div>
    </div>
    <div class="chart" id="c"></div>
    <p class="attr">Weekend Gap · Data by <a href="${CG_API}" target="_blank" rel="noopener">Coingecko API</a></p>`;

  const main = detail.chart[0];
  if (main) {
    const cut = Date.now() / 1000 - 14 * 86400;
    const pts = main.points.filter((p) => p[0] >= cut).map((p) => [p[0], p[1]]);
    const bands = [];
    let cur = null;
    for (const [t] of pts) {
      const closed = session(t * 1000 + 1800e3) === "closed";
      if (closed && !cur) cur = { from: t * 1000, to: t * 1000 + 3600e3 };
      else if (closed) cur.to = t * 1000 + 3600e3;
      else if (cur) bands.push(cur), (cur = null);
    }
    if (cur) bands.push(cur);
    lineChart(document.getElementById("c"), [{ name: main.token, color: "var(--series-1)", points: pts }], {
      bands,
      height: 150,
      ariaLabel: `${asset.symbol} Solana price over two weeks, market-closed periods shaded`,
      timeLabel: (ms) => new Date(ms).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" }) + " ET",
      yFmt: (v) => "$" + v.toFixed(v >= 100 ? 0 : 2),
    });
  }
} catch (err) {
  app.innerHTML = `<p class="muted">Weekend Gap data is not available (${esc(err.message)}).</p>`;
}
