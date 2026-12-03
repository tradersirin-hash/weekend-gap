// One stock or ETF: price through recent weekends, every break measured, issuers, venues and Solana mints.
import { mountChrome, stamp, attribution, loadJSON, showError } from "../lib/layout.js";
import { esc, pct, share, usd, num, day, et, verdict, signClass, shortAddr, bps } from "../lib/format.js";
import { lineChart, segbar } from "../lib/charts.js";
import { session } from "../lib/calendar.js";

mountChrome("");
const app = document.getElementById("app");
const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];
const SESSION_LABEL = { open: "Regular session", weeknight: "Weeknights and extended hours", closed: "Weekends and holidays" };

try {
  const id = new URLSearchParams(location.search).get("id");
  const report = await loadJSON("data/report.json");
  stamp(report);
  const asset = report.assets.find((a) => a.id === id) || report.assets[0];
  const detail = await loadJSON(`data/assets/${encodeURIComponent(asset.id)}.json`);
  document.title = `Weekend Gap · ${asset.symbol}`;
  render(asset, detail);
} catch (err) {
  showError(app, err);
}

function render(a, d) {
  const s = a.season;
  const rows = d.rows.filter((r) => r.status !== "live" && r.status !== "pending");
  const vs = a.volumeShare || {};

  app.innerHTML = `
    <p class="small"><a href="season.html">← All stocks</a></p>
    <h1>${esc(a.symbol)} <span class="muted" style="font-weight:500">${esc(a.name)}</span></h1>
    <p class="lede">${a.type === "etf" ? "ETF" : "Stock"} listed in the US, traded on Solana as ${a.tokens.map((t) => `<b>${esc(t.symbol)}</b> (${esc(t.issuer)})`).join(", ")}. ${
      a.tokenizedMarketCap ? `Tokenized market cap on all chains: ${usd(a.tokenizedMarketCap, { compact: true })}${a.issuersAllChains ? ` across ${a.issuersAllChains} issuers` : ""}.` : ""
    }</p>
    <div class="hero">
      <div class="hero-fig"><div class="label">Direction called</div><div class="value">${s.scored ? `${s.hits} of ${s.scored}` : "–"}</div><div class="label">breaks where the weekend price pointed the same way as the next session's gap</div></div>
      <div class="tiles">
        ${tile("Error removed vs the last close", share(s.skill), `${s.n} breaks measured`)}
        ${tile("Gap priced in by the evening before", share(s.pricedIn), "slope of weekend move on gap")}
        ${tile("Volume on Solana, 24h", usd(a.solanaVolume24h, { compact: true }), `liquidity ${usd(a.solanaLiquidity, { compact: true })}`)}
        ${tile("Median gap", pct(s.medianAbsGap).replace(/^[+−]/, ""), "absolute, last close to 10:00 AM ET")}
      </div>
    </div>

    <section class="card">
      <div class="card-head"><h2>Solana price, last six weeks</h2><span class="small muted">shaded: US market closed (weekends and holidays)</span></div>
      ${d.chart.length > 1 ? `<div class="legend">${d.chart.map((c, i) => `<span><i style="background:${SERIES[i]}"></i>${esc(c.token)} (${esc(c.issuer)})</span>`).join("")}</div>` : `<p class="small muted">${esc(d.chart[0]?.token || "")} (${esc(d.chart[0]?.issuer || "")}), hourly close in USD on its most traded pool.</p>`}
      <div class="chart" id="price"></div>
      ${attribution("hourly OHLCV per pool, stitched from each day's most traded pool")}
    </section>

    <section class="card">
      <div class="card-head"><h2>Every break</h2><span class="small muted">newest first</span></div>
      <div class="table-scroll"><table>
        <thead><tr><th>Reopened</th><th>Token</th><th class="num">Last close</th><th class="num">Weekend move</th><th class="num">Gap</th><th>Called?</th><th class="num">Volume while closed</th></tr></thead>
        <tbody>${rows
          .map(
            (r) => `<tr><td><a href="index.html?e=${esc(r.break)}">${day(r.break)}</a>${r.flags?.includes("multiplier-change") ? `<span class="sub">Token multiplier changed during this break</span>` : ""}</td>
            <td>${esc(r.token)}<span class="sub">${esc(r.dex || "")}</span></td>
            <td class="num">${usd(r.closePx)}</td>
            <td class="num ${signClass(r.move)}">${pct(r.move)}</td>
            <td class="num ${signClass(r.gap)}">${pct(r.gap)}</td>
            <td>${verdict(r)}</td>
            <td class="num">${usd(r.weekendVolume, { compact: true })}<span class="sub">${r.weekendHours} h with trades</span></td></tr>`,
          )
          .join("")}</tbody>
      </table></div>
      ${attribution()}
    </section>

    <section class="card">
      <h2>When it trades on Solana</h2>
      <p class="small muted">Share of the last 90 days of Solana volume in each US market session. Weekends and holidays are ${share(vs.closed?.hours)} of all hours.</p>
      ${segbar(
        [
          { label: SESSION_LABEL.open, value: vs.open?.volume || 0, color: "var(--series-1)", text: share(vs.open?.volume) },
          { label: SESSION_LABEL.weeknight, value: vs.weeknight?.volume || 0, color: "var(--series-2)", text: share(vs.weeknight?.volume) },
          { label: SESSION_LABEL.closed, value: vs.closed?.volume || 0, color: "var(--series-3)", text: share(vs.closed?.volume) },
        ],
        "Share of Solana volume by US market session",
      )}
      ${attribution()}
    </section>

    ${spreadsCard(d)}

    <section class="card">
      <h2>On Solana</h2>
      ${a.tokens.map(tokenFacts).join("")}
      ${attribution("pools from /onchain/networks/solana/tokens/{address}/pools · mint accounts read from Solana")}
    </section>

    <section class="card">
      <h3>Embed this card</h3>
      <p class="small muted">A live card with ${esc(a.symbol)}'s latest weekend move and season record, for a blog or a dashboard:</p>
      <pre class="note mono small" style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(`<iframe src="${new URL(`embed.html?id=${encodeURIComponent(a.id)}`, location.href).href}" width="520" height="330" style="border:0" title="Weekend Gap: ${a.symbol}"></iframe>`)}</pre>
      <p class="small"><a href="embed.html?id=${encodeURIComponent(a.id)}" target="_blank" rel="noopener">Preview the card</a></p>
    </section>`;

  const bands = closedBands(d.chart);
  const jumps = splitMarks(d.chart);
  if (jumps.length) {
    document.getElementById("price").insertAdjacentHTML(
      "afterend",
      `<p class="small muted">Vertical line: the token price changed by more than 30% within an hour (${jumps.map((j) => esc(et(j.at))).join(", ")}), most likely a split passed on through the token's multiplier.</p>`,
    );
  }
  lineChart(
    document.getElementById("price"),
    d.chart.map((c, i) => ({ name: c.token, color: SERIES[i], points: c.points.map((p) => [p[0], p[1]]) })),
    {
      bands,
      marks: jumps,
      ariaLabel: `Hourly Solana price of ${a.symbol} over six weeks with market-closed periods shaded`,
      timeLabel: (ms) => `${et(ms)} · ${sessionName(session(ms))}`,
      yFmt: (v) => "$" + v.toFixed(v >= 100 ? 0 : 2),
    },
  );
}

/** Hour-to-hour price jumps above 30%: splits and similar corporate actions. */
function splitMarks(chart) {
  const out = [];
  for (const c of chart) {
    for (let i = 1; i < c.points.length; i++) {
      const r = c.points[i][1] / c.points[i - 1][1];
      if (r > 1.3 || r < 1 / 1.3) out.push({ at: c.points[i][0] * 1000 });
    }
  }
  return out.filter((m, i) => !out.slice(0, i).some((q) => Math.abs(q.at - m.at) < 48 * 3600e3));
}

function sessionName(s) {
  return s === "open" ? "market open" : s === "closed" ? "market closed" : s === "extended" ? "extended hours" : "overnight";
}

function closedBands(chart) {
  const ts = chart.flatMap((c) => c.points.map((p) => p[0] * 1000));
  if (!ts.length) return [];
  const from = Math.min(...ts);
  const to = Math.max(...ts) + 3600e3;
  const bands = [];
  let cur = null;
  for (let t = Math.floor(from / 3600e3) * 3600e3; t < to; t += 3600e3) {
    const closed = session(t + 1800e3) === "closed";
    if (closed && !cur) cur = { from: t, to: t + 3600e3 };
    else if (closed) cur.to = t + 3600e3;
    else if (cur) {
      bands.push(cur);
      cur = null;
    }
  }
  if (cur) bands.push(cur);
  return bands;
}

function spreadsCard(d) {
  const iss = d.issuerSpreads || [];
  const ven = d.venueSpreads || [];
  if (!iss.length && !ven.length) return "";
  const cell = (b, k) => (b?.[k] ? `${bps(b[k].medianAbsBps)}<span class="sub">${num(b[k].hours)} h</span>` : "–");
  const row = (label, sub, x) => `<tr><td>${label}<span class="sub">${sub}</span></td><td class="num">${cell(x.bySession, "open")}</td><td class="num">${cell(x.bySession, "weeknight")}</td><td class="num">${cell(x.bySession, "closed")}</td></tr>`;
  return `<section class="card">
    <h2>Same stock, different prices</h2>
    <p class="small muted">Median gap between two hourly prices, counting only hours in which both traded. 1 bp = 0.01%.</p>
    <div class="table-scroll"><table>
      <thead><tr><th>Compared</th><th class="num">Market open</th><th class="num">Weeknights</th><th class="num">Weekends and holidays</th></tr></thead>
      <tbody>
        ${iss.map((x) => row(`${esc(x.token)} vs ${esc(x.vs)}`, `issuers: ${esc(x.issuer)} vs ${esc(x.vsIssuer)}`, x)).join("")}
        ${ven.map((x) => row(`${esc(x.token)}: ${esc(x.dex)} vs ${esc(x.vsDex)}`, `pools ${esc(x.token)}/${esc(x.pairedWith)} vs ${esc(x.token)}/${esc(x.vsPairedWith)}, last 90 days`, x)).join("")}
      </tbody>
    </table></div>
    ${attribution()}
  </section>`;
}

function tokenFacts(t) {
  const m = t.solana;
  const sc = m?.scaledUiAmount;
  const pending = sc && sc.newMultiplierEffective && sc.newMultiplier !== sc.multiplier;
  const future = pending && sc.newMultiplierEffective > Date.now();
  return `<h3>${esc(t.symbol)} <span class="muted" style="font-weight:500">${esc(t.issuer)}</span></h3>
    <dl class="kv">
      <dt>Mint</dt><dd><a class="mono" href="https://explorer.solana.com/address/${esc(t.mint)}" target="_blank" rel="noopener">${esc(shortAddr(t.mint))}</a></dd>
      ${m ? `<dt>Token program</dt><dd>${esc(m.program)}${m.extensions?.length ? ` <span class="muted small">(${m.extensions.map(esc).join(", ")})</span>` : ""}</dd>
      <dt>Supply on Solana</dt><dd>${num(m.uiSupply, 2)} tokens</dd>` : ""}
      ${sc ? `<dt>Scaled UI multiplier</dt><dd>${sc.multiplier}${pending ? ` → ${sc.newMultiplier} ${future ? "from" : "since"} ${esc(et(sc.newMultiplierEffective))}` : ""}<span class="sub muted small">The issuer raises the multiplier to pass on dividends and splits; balances shown in wallets scale with it.</span></dd>` : ""}
      ${m?.paused !== null && m?.paused !== undefined ? `<dt>Transfers paused</dt><dd>${m.paused ? "Yes" : "No"}</dd>` : ""}
      <dt>Pools</dt><dd>${t.pools
        .map((p) => `<a href="https://www.geckoterminal.com/solana/pools/${esc(p.address)}" target="_blank" rel="noopener">${esc(t.symbol)}/${esc(p.pairedWith)} on ${esc(p.dex)}</a> <span class="muted small">liquidity ${usd(p.liquidity, { compact: true })}, 24h volume ${usd(p.volume24h, { compact: true })}</span>`)
        .join("<br>")}</dd>
    </dl>`;
}

function tile(label, value, sub) {
  return `<div class="tile"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${esc(sub)}</div></div>`;
}
