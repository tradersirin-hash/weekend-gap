// Season: every measured break, pooled.
import { mountChrome, stamp, attribution, loadJSON, showError, callsPanel } from "../lib/layout.js";
import { esc, pct, share, usd, day, num } from "../lib/format.js";
import { columns, tipRows, segbar, segLegend } from "../lib/charts.js";

mountChrome("season.html");
const app = document.getElementById("app");

try {
  const report = await loadJSON("data/report.json");
  stamp(report);
  render(report);
} catch (err) {
  showError(app, err);
}

function render(r) {
  const s = r.season;
  const a = s.agg;
  const byBreak = s.byBreak;
  const assets = [...r.assets].filter((x) => x.season.n).sort((p, q) => q.season.n - p.season.n || (q.season.skill ?? -9) - (p.season.skill ?? -9));
  const span = s.from && s.to ? `${day(s.from)} to ${day(s.to)}` : "";

  app.innerHTML = `
    <h1>The season so far</h1>
    <p class="lede">${s.breaks} market breaks (${span}), ${num(a.n)} stock-weekends measured. ${a.scored ? `The Solana price set while Wall Street was closed pointed the right way <b>${share(a.hitRate)}</b> of the time and removed <b>${share(Math.max(0, a.skill))}</b> of the error of assuming Monday opens at the last close.` : ""}</p>
    ${r.analyst ? "" : `<p class="small muted">This build used ${r.mode === "demo" ? "a Demo key, which reaches back six months" : "public keyless access, which covers the 25 most traded tokens over 120 days"}. With an Analyst key the same build covers every liquid token back to the first weekend of tokenized stocks on Solana (July 2025).</p>`}
    <div class="hero">
      <div class="hero-fig"><div class="label">Direction called</div><div class="value">${share(a.hitRate)}</div><div class="label">${num(a.hits)} of ${num(a.scored)} stock-weekends with a gap of 0.25% or more</div></div>
      <div class="tiles">
        ${tile("Error removed vs the last close", share(a.skill), "pooled over every measured stock-weekend")}
        ${tile("Gap priced in by the evening before", share(a.pricedIn), "slope of weekend move on Monday gap")}
        ${tile("Weekend price closer than the last close", share(a.closer), "share of stock-weekends")}
        ${tile("Adding US overnight and pre-market", share(a.skillPre), "error removed by the 9:00 AM ET price")}
      </div>
    </div>

    <section class="card">
      <div class="card-head"><h2>Error removed, break by break</h2><span class="small muted">blue: the weekend price beat the last close · red: it did worse</span></div>
      <div class="chart" id="cols"></div>
      ${attribution("Solana pool prices from the onchain OHLCV endpoint")}
    </section>

    ${notableCard(s.notable)}

    <section class="card">
      <div class="card-head"><h2>By stock</h2><span class="small muted">over every break measured</span></div>
      <div class="table-scroll"><table>
        <thead><tr><th>Stock</th><th class="num">Breaks</th><th class="num">Direction called</th><th class="num">Error removed</th><th class="num">Gap priced in</th><th class="num">Median Monday gap</th><th class="num">Volume while closed</th><th class="num">Solana volume 24h</th></tr></thead>
        <tbody>${assets
          .map(
            (x) => `<tr>
          <td><a class="sym" href="asset.html?id=${encodeURIComponent(x.id)}">${esc(x.symbol)}</a><span class="sub">${esc(x.name)}${x.type === "etf" ? " · ETF" : ""}</span></td>
          <td class="num">${x.season.n}</td>
          <td class="num">${share(x.season.hitRate)}<span class="sub">${x.season.hits} of ${x.season.scored}</span></td>
          <td class="num">${share(x.season.skill)}</td>
          <td class="num">${share(x.season.pricedIn)}</td>
          <td class="num">${pct(x.season.medianAbsGap).replace(/^[+−]/, "")}</td>
          <td class="num">${share(x.volumeShare?.closed?.volume)}<span class="sub">of volume, ${share(x.volumeShare?.closed?.hours)} of hours</span></td>
          <td class="num">${usd(x.solanaVolume24h, { compact: true })}</td>
        </tr>`,
          )
          .join("")}</tbody>
      </table></div>
      ${attribution("issuers and tokens from the RWA endpoints")}
    </section>

    <div class="grid-2">
      <section class="card">
        <h3>Does the result hinge on our choices?</h3>
        <p class="small muted">The main score uses the price at 10:00 AM ET on the pool this report picks. The same breaks, scored other ways:</p>
        <div class="table-scroll"><table><thead><tr><th>Scored against</th><th class="num">Stock-weekends</th><th class="num">Error removed</th></tr></thead><tbody>
          <tr><td>10:00 AM ET (main)</td><td class="num">${num(a.n)}</td><td class="num">${share(a.skill)}</td></tr>
          ${[["11:00", "11:00 AM ET"], ["12:00", "Noon ET"], ["close", "Monday close"], ["allVenues", "All venues, 10:00 AM ET*"], ["cgPool", "Coingecko's pool choice†"], ["liquid", "Only pools with $50K+ volume in the week before"]]
            .filter(([k]) => s.robustness[k]?.n)
            .map(([k, l]) => `<tr><td>${l}</td><td class="num">${num(s.robustness[k]?.n)}</td><td class="num">${share(s.robustness[k]?.skill)}</td></tr>`)
            .join("")}
        </tbody></table></div>
        <p class="small muted">Later references also include news from the trading day itself, so some decline is expected.${s.robustness.allVenues?.n ? " *The gap measured on Coingecko's all-venue tokenized price (every issuer, every chain, CEX and DEX), independent of the Solana pool; last 90 days." : ""}${s.robustness.cgPool?.n ? " †Weekend move and gap both re-measured on the pool Coingecko's token OHLCV endpoint follows for each token (its most liquid pool), instead of the pool picked here." : ""}${s.excluded ? ` Not scored: ${num(s.excluded.thin)} stock-weekends with too little trading around the close or the reference, and ${num(s.excluded.outlier)} with a gap or weekend move above 25% (likely corporate actions or pool glitches).` : ""}</p>
      </section>
      <section class="card">
        <h3>Weekends vs holidays</h3>
        <div class="table-scroll"><table><thead><tr><th>Break</th><th class="num">Stock-weekends</th><th class="num">Called</th><th class="num">Error removed</th><th class="num">Median gap</th></tr></thead><tbody>
          ${[["Plain weekends", s.byKind.weekend], ["Holidays and long weekends", s.byKind.holiday]]
            .map(([l, k]) => `<tr><td>${l}</td><td class="num">${num(k.n)}</td><td class="num">${share(k.hitRate)}</td><td class="num">${share(k.skill)}</td><td class="num">${pct(k.medianAbsGap).replace(/^[+−]/, "")}</td></tr>`)
            .join("")}
        </tbody></table></div>
        ${attribution()}
      </section>
    </div>

    ${authoritiesCard(r.solana)}

    <section class="card">
      <h3>Every break</h3>
      <div class="table-scroll"><table><thead><tr><th>Break</th><th class="num">Stocks</th><th class="num">Called</th><th class="num">Error removed</th><th class="num">Median gap</th></tr></thead><tbody>
        ${[...byBreak]
          .reverse()
          .map((b) => `<tr><td><a href="index.html?e=${esc(b.id)}">${esc(b.label)}</a></td><td class="num">${b.n}</td><td class="num">${b.hits} of ${b.scored}</td><td class="num">${share(b.skill)}</td><td class="num">${pct(b.medianAbsGap).replace(/^[+−]/, "")}</td></tr>`)
          .join("")}
      </tbody></table></div>
      ${attribution()}
      ${callsPanel(r.calls)}
    </section>`;

  columns(
    document.getElementById("cols"),
    byBreak.map((b) => ({
      value: b.skill,
      label: day(b.id, true),
      tip: tipRows(b.label, [
        ["Error removed", share(b.skill)],
        ["Direction called", `${b.hits} of ${b.scored}`],
        ["Median Monday gap", pct(b.medianAbsGap).replace(/^[+−]/, "")],
      ]),
    })),
    { ariaLabel: `Error removed by the weekend price for each of ${byBreak.length} breaks`, floor: -0.8 },
  );
}

function notableCard(n) {
  if (!n || (!n.best.length && !n.worst.length)) return "";
  const table = (list) => `<div class="table-scroll"><table><thead><tr><th>Stock</th><th>Break</th><th class="num">Weekend move</th><th class="num">Gap at the open</th><th class="num">Volume while closed</th></tr></thead><tbody>${list
    .map(
      (r) => `<tr><td><a class="sym" href="asset.html?id=${encodeURIComponent(r.asset)}">${esc(r.symbol)}</a><span class="sub">${esc(r.token)}</span></td>
      <td><a href="index.html?e=${esc(r.break)}">${esc((r.label || r.break).replace(/^Weekend of /, "").replace(/, \d{4}/, ""))}</a></td>
      <td class="num ${r.move > 0 ? "up" : r.move < 0 ? "down" : ""}">${pct(r.move)}</td>
      <td class="num ${r.gap > 0 ? "up" : r.gap < 0 ? "down" : ""}">${pct(r.gap)}</td>
      <td class="num">${usd(r.weekendVolume, { compact: true })}</td></tr>`,
    )
    .join("")}</tbody></table></div>`;
  const note = "Only breaks with at least $25K of Solana volume while the market was shut.";
  return `<section class="card"><h2>Best weekend calls</h2><p class="small muted">The weekends where the Solana price had already covered the most of the gap when US venues reopened. ${note}</p>${table(n.best)}${attribution()}</section>
    <section class="card"><h2>Weekends Solana got wrong</h2><p class="small muted">Weekend moves that left the price further from the next open than the last close was. ${note}</p>${table(n.worst)}${attribution()}</section>`;
}

function authoritiesCard(sol) {
  const list = (sol?.authorities || []).filter((a) => a.total);
  if (!list.length) return "";
  const hs = sol.hourShare || {};
  const parts = (x) => [
    { label: "Regular session", value: x.open || 0, color: "var(--series-1)", text: share(x.open, x.open < 0.1 ? 1 : 0) },
    { label: "Weeknights and extended hours", value: x.weeknight || 0, color: "var(--series-2)", text: share(x.weeknight, x.weeknight < 0.1 ? 1 : 0) },
    { label: "Weekends and holidays", value: x.closed || 0, color: "var(--series-3)", text: share(x.closed, x.closed < 0.1 ? 1 : 0) },
  ];
  return `<section class="card">
    <div class="card-head"><h2>When issuers create supply on Solana</h2><span class="small muted">read from Solana</span></div>
    <p class="small muted">Transactions signed by each issuer's mint authorities (the Solana accounts that create new tokens), by US market session, against the share of all hours in each session. Issuers are active on Solana while the listed market or its extended hours are open, and almost silent while it is shut, so the weekend price is left to the pools.</p>
    <h3>All hours <span class="muted small" style="font-weight:500">for comparison: weekends and holidays are ${share(hs.closed)} of the clock</span></h3>
    ${segbar(parts(hs), "Share of all hours by US market session", { legend: false })}
    ${list
      .map(
        (a) => `<h3 style="margin-top:14px">${a.issuers.map(esc).join(", ")} <span class="muted small" style="font-weight:500">${share(a.share.closed, 1)} of ${num(a.total)} transactions while closed · ${a.keys} mint ${a.keys === 1 ? "authority" : "authorities"}${a.complete ? "" : " (latest only)"}${a.unread ? `, ${a.unread} not readable` : ""}</span></h3>
        ${segbar(parts(a.share), `Share of ${a.issuers.join(", ")} mint-authority transactions by session`, { legend: false })}`,
      )
      .join("")}
    ${segLegend(parts(hs))}
    <p class="attr">Solana JSON-RPC getSignaturesForAddress on each mint authority, failed transactions excluded</p>
  </section>`;
}

function tile(label, value, sub) {
  return `<div class="tile"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${esc(sub)}</div></div>`;
}
