// "This weekend": one edition of the report (one market break).
import { mountChrome, stamp, attribution, loadJSON, showError, callsPanel } from "../lib/layout.js";
import { esc, pct, share, usd, et, etTimeShort, verdict, signClass } from "../lib/format.js";
import { scatter, tipRows } from "../lib/charts.js";

mountChrome("index.html");
const app = document.getElementById("app");

try {
  const report = await loadJSON("data/report.json");
  stamp(report);
  const editions = report.editions;
  if (!editions.length) throw new Error("the report has no editions yet");
  const want = new URLSearchParams(location.search).get("e");
  const latestComplete = editions.find((e) => e.status === "complete");
  const id = editions.some((e) => e.id === want) ? want : (latestComplete || editions[0]).id;
  const edition = await loadJSON(`data/editions/${id}.json`);
  const newer = editions.filter((e) => e.id > id && e.status !== "complete");
  render(report, edition, newer[0]);
} catch (err) {
  showError(app, err);
}

function render(report, e, liveEdition) {
  const editions = report.editions;
  const idx = editions.findIndex((x) => x.id === e.id);
  const prev = editions[idx + 1];
  const next = editions[idx - 1];
  const done = e.status === "complete";
  const rows = e.rows;
  const measured = rows.filter((r) => r.status === "scored" || r.status === "flat");
  const excluded = rows.filter((r) => ["thin", "outlier"].includes(r.status));
  const weekendVol = rows.reduce((a, r) => a + (r.weekendVolume || 0), 0);

  const chip = done
    ? `<span class="chip">Scored</span>`
    : e.status === "live"
      ? `<span class="chip live"><span class="dot"></span>Live: market closed now</span>`
      : `<span class="chip live"><span class="dot"></span>Waiting for ${D(e)}'s reference price</span>`;

  const liveStrip =
    liveEdition && liveEdition.id !== e.id
      ? `<div class="note" style="margin-bottom:16px"><b>${liveEdition.status === "live" ? "Live now" : "Waiting for the open"}:</b> ${esc(liveEdition.label)}. <a href="?e=${esc(liveEdition.id)}">See how Solana is pricing it so far →</a></div>`
      : "";

  const t = e.times;
  const window = `<p class="small muted">Last close ${esc(et(t.lastClose))}${e.earlyClose ? " (early close)" : ""}. No US venue trades the stocks from ${esc(etTimeShort(t.closedStart))} to ${esc(etTimeShort(t.callAt))} (${e.closedHours} hours): the price in that window is set on Solana and other 24/7 venues. Reference price: ${esc(et(t.refAt))}, 30 minutes after the opening bell.</p>`;

  app.innerHTML = `
    ${liveStrip}
    <div class="edition-bar">
      ${chip}
      <label class="sr-only" for="ed">Edition</label>
      <select id="ed">${editions.map((x) => `<option value="${esc(x.id)}"${x.id === e.id ? " selected" : ""}>${esc(x.label)}${x.status !== "complete" ? " (in progress)" : ""}</option>`).join("")}</select>
      ${prev ? `<a class="small" href="?e=${esc(prev.id)}">← Earlier</a>` : ""}
      ${next ? `<a class="small" href="?e=${esc(next.id)}">Later →</a>` : ""}
    </div>
    <h1>${esc(e.label)}</h1>
    <p class="lede">${done ? lede(e) : liveLede(e)}</p>
    ${window}
    ${done ? heroDone(e, weekendVol) : heroLive(e, weekendVol)}
    ${done && measured.length ? `<section class="card">
      <div class="card-head"><h2>Weekend move vs ${D(e)} gap</h2><span class="small muted">one dot per stock or ETF</span></div>
      <p class="small muted">A dot on the diagonal means the Solana price at ${esc(etTimeShort(t.callAt))} was already where the stock traded 30 minutes after ${D(e)}'s open. Dots in the shaded quadrants moved the right way.</p>
      <div class="chart" id="scatter"></div>
      ${attribution("Solana pool prices from the onchain OHLCV endpoint")}
    </section>` : ""}
    <section class="card">
      <div class="card-head"><h2>${done ? "Scorecard" : "Weekend moves so far"}</h2><span class="small muted">${rows.length} stocks and ETFs, most traded on Solana first</span></div>
      <div class="table-scroll">${table(e, rows.filter((r) => !["thin", "outlier"].includes(r.status)))}</div>
      ${excluded.length ? `<p class="small muted">Not scored: ${excluded.map((r) => `${esc(r.symbol)} (${r.status === "thin" ? "too few trades near the close or the open" : "gap above 25%, likely a corporate action"})`).join(", ")}.</p>` : ""}
      ${attribution()}
    </section>
    ${issuerSection(e)}
    ${activitySection(e)}
    ${done && measured.length ? `<section class="card">
      <div class="card-head"><h3>Share this edition</h3><button class="btn" id="copy" type="button">Copy text</button></div>
      <p class="small" id="share-text">${esc(shareText(e))}</p>
    </section>` : ""}
    <section class="card">
      <h3>How to read this</h3>
      <p class="small">Each stock is measured on its most traded Solana pool in the week before the close. <b>Weekend move</b> is the change from the last close to ${esc(etTimeShort(t.callAt))}, when US overnight venues reopen. <b>${D(e)} gap</b> is the change from the last close to 10:00 AM ET on the next session. A stock is <b>called</b> when both point the same way (gaps under 0.25% are not scored). <b>Error removed</b> compares the weekend price with the naive guess that the stock reopens where it last closed. <a href="method.html">Full method</a>.</p>
      ${callsPanel(report.calls)}
    </section>`;

  document.getElementById("ed").addEventListener("change", (ev) => {
    location.search = `?e=${encodeURIComponent(ev.target.value)}`;
  });
  const copy = document.getElementById("copy");
  if (copy) {
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(document.getElementById("share-text").textContent);
        copy.textContent = "Copied";
      } catch {
        copy.textContent = "Select the text to copy";
      }
      setTimeout(() => (copy.textContent = "Copy text"), 2500);
    });
  }

  if (done && measured.length) {
    scatter(
      document.getElementById("scatter"),
      measured.map((r) => ({
        x: r.move,
        y: r.gap,
        label: r.symbol,
        tip: tipRows(`${r.symbol} · ${r.token}`, [
          ["Weekend move", pct(r.move)],
          [`${D(e)} gap`, pct(r.gap)],
          ["Error left", pct(r.errMove, 2).replace(/^[+−]/, "")],
          ["Friday-close error", pct(r.errNaive, 2).replace(/^[+−]/, "")],
        ]),
      })),
      {
        xTitle: `Solana move by ${etTimeShort(t.callAt)}`,
        yTitle: `${D(e)} gap at 10:00 AM ET`,
        diagLabel: `Weekend price = ${D(e)} price`,
        ariaLabel: `Scatter of weekend move against ${D(e)} gap for ${measured.length} stocks`,
      },
    );
  }
}

function lede(e) {
  const a = e.agg;
  if (!a.scored) return "Every stock opened within 0.25% of its last close, so there was no direction to call.";
  return `When the US market reopened, the Solana price set over the break had pointed the right way for <b>${a.hits} of ${a.scored}</b> tokenized stocks and ETFs, and removed <b>${share(Math.max(0, a.skill))}</b> of the error of assuming the stocks would reopen at the last close.${a.skill < 0 ? " This time the weekend price did worse than the last close." : ""}`;
}

/** A factual one-paragraph summary people can paste elsewhere. */
function shareText(e) {
  const a = e.agg;
  const big = e.rows.filter((r) => r.status === "scored").sort((p, q) => Math.abs(q.gap) - Math.abs(p.gap))[0];
  const url = `${location.origin}${location.pathname}?e=${e.id}`;
  return [
    `Weekend Gap, ${e.label}:`,
    `while Wall Street was closed, the Solana price of ${a.scored} tokenized US stocks and ETFs pointed the same way as the next open for ${a.hits} of them`,
    a.skill !== null ? `and removed ${share(Math.max(0, a.skill))} of the error of assuming they would reopen at the last close.` : ".",
    big ? `Largest gap: ${big.symbol} ${pct(big.gap)} (Solana had ${pct(big.move)} by the evening before).` : "",
    `Data by Coingecko API. ${url}`,
  ]
    .filter(Boolean)
    .join(" ");
}

function liveLede(e) {
  const movers = e.rows.filter((r) => Number.isFinite(r.move)).sort((a, b) => Math.abs(b.move) - Math.abs(a.move));
  const top = movers.slice(0, 3).map((r) => `${esc(r.symbol)} ${pct(r.move)}`).join(", ");
  return e.status === "live"
    ? `Wall Street is closed and Solana is setting the price. Biggest moves since the last close so far: ${top || "none yet"}. The scorecard appears after 10:00 AM ET on ${esc(etTimeShort(e.times.refAt).split(" ")[0])}.`
    : `US venues have reopened. The weekend call is in: ${top || "no moves"}. The scorecard appears after 10:00 AM ET.`;
}

function heroDone(e, weekendVol) {
  const a = e.agg;
  return `<div class="hero">
    <div class="hero-fig"><div class="label">Direction called</div><div class="value">${a.hits} of ${a.scored}</div><div class="label">stocks and ETFs where the weekend price pointed the same way as ${D(e)}'s gap</div></div>
    <div class="tiles">
      ${tile("Error removed vs the last close", a.skill === null ? "–" : share(a.skill), a.skillPre === null ? "1 − Σ|gap − weekend move| ÷ Σ|gap|" : `${share(a.skillPre)} by 9:00 AM ET, after US overnight and pre-market trading`)}
      ${tile("Gap priced in by the evening before", a.pricedIn === null ? "–" : share(a.pricedIn), `slope of weekend move on ${D(e)} gap`)}
      ${tile(`Median ${D(e)} gap`, pct(a.medianAbsGap).replace(/^[+−]/, ""), "absolute, last close to 10:00 AM ET")}
      ${tile("Volume on Solana while closed", usd(weekendVol, { compact: true }), "in the measured pools, no US venue open")}
    </div>
  </div>`;
}

function heroLive(e, weekendVol) {
  const moves = e.rows.filter((r) => Number.isFinite(r.move));
  const up = moves.filter((r) => r.move > 0.0005).length;
  const down = moves.filter((r) => r.move < -0.0005).length;
  const med = median(moves.map((r) => Math.abs(r.move)));
  return `<div class="hero">
    <div class="hero-fig"><div class="label">Moving on Solana now</div><div class="value">${up} up · ${down} down</div><div class="label">of ${moves.length} stocks and ETFs, since the last close</div></div>
    <div class="tiles">
      ${tile("Median move so far", pct(med).replace(/^[+−]/, ""), "absolute, since the last close")}
      ${tile("Volume on Solana so far", usd(weekendVol, { compact: true }), "since after-hours ended")}
    </div>
  </div>`;
}

function tile(label, value, sub) {
  return `<div class="tile"><div class="label">${esc(label)}</div><div class="value">${value}</div><div class="sub">${esc(sub)}</div></div>`;
}

function table(e, rows) {
  const done = e.status === "complete";
  const head = `<tr><th>Stock</th><th>Main Solana token</th><th class="num">Last close</th><th class="num">Weekend move</th>${done ? `<th class="num">${D(e)} gap</th><th>Called?</th><th class="num">Error left</th>` : ""}<th class="num">Volume while closed</th></tr>`;
  const body = rows
    .map(
      (r) => `<tr>
      <td><a class="sym" href="asset.html?id=${encodeURIComponent(r.asset)}">${esc(r.symbol)}</a><span class="sub">${esc(r.name)}</span></td>
      <td>${esc(r.token)}<span class="sub">${esc(r.issuer)} · ${esc(r.dex || "")}</span></td>
      <td class="num">${usd(r.closePx)}</td>
      <td class="num ${signClass(r.move)}">${pct(r.move)}</td>
      ${done ? `<td class="num ${signClass(r.gap)}">${pct(r.gap)}</td><td>${verdict(r)}</td><td class="num">${errCell(r)}</td>` : ""}
      <td class="num">${usd(r.weekendVolume, { compact: true })}<span class="sub">${r.weekendHours} h with trades</span></td>
    </tr>`,
    )
    .join("");
  return `<table><thead>${head}</thead><tbody>${body}</tbody></table>`;
}

function errCell(r) {
  if (!Number.isFinite(r.errMove)) return "–";
  const better = r.errMove < r.errNaive;
  return `${pct(r.errMove).replace(/^[+−]/, "")}<span class="sub">${better ? "better than" : "worse than"} ${pct(r.errNaive).replace(/^[+−]/, "")} for the last close</span>`;
}

function issuerSection(e) {
  const list = e.issuerCalls || [];
  if (!list.length) return "";
  const rows = list
    .map((x) => {
      const r = e.rows.find((q) => q.asset === x.asset);
      return `<tr><td><a class="sym" href="asset.html?id=${encodeURIComponent(x.asset)}">${esc(r?.symbol || x.asset)}</a></td>
        <td>${x.calls.map((c) => `${esc(c.token)} <span class="muted">(${esc(c.issuer)})</span> <span class="${signClass(c.move)}">${pct(c.move)}</span>`).join("<br>")}</td>
        <td class="num">${pct(x.spread).replace(/^[+−]/, "")}</td></tr>`;
    })
    .join("");
  return `<section class="card">
    <div class="card-head"><h2>Same stock, different issuers</h2><span class="small muted">each issuer's token measured on its own pools</span></div>
    <p class="small muted">Several issuers bring the same stock to Solana. With the listed market shut, each token's price is set by its own pools. The spread is the distance between the highest and lowest weekend move.</p>
    <div class="table-scroll"><table><thead><tr><th>Stock</th><th>Weekend move by issuer</th><th class="num">Spread</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${attribution("issuers from /rwas/{id} and /rwas/issuers/{id}")}
  </section>`;
}

function activitySection(e) {
  const list = e.issuerActivity || [];
  if (!list.length) return "";
  const t = e.times;
  const rows = list
    .map(
      (a) => `<tr><td>${a.issuers.map(esc).join(", ")}<span class="sub">${a.keys} mint ${a.keys === 1 ? "authority" : "authorities"}</span></td><td class="num">${a.lastSession}</td><td class="num"><b>${a.closed}</b></td><td class="num">${a.nextSession ?? "–"}</td></tr>`,
    )
    .join("");
  return `<section class="card">
    <div class="card-head"><h2>Issuers on Solana during the break</h2><span class="small muted">read from Solana</span></div>
    <p class="small muted">Transactions signed by each issuer's mint authorities, the Solana accounts that create new tokens. Over the season, issuers sign very few of them while no US venue trades the stocks: supply on Solana mostly stays put and the weekend price is left to the pools.</p>
    <div class="table-scroll"><table><thead><tr><th>Issuer</th><th class="num">7 h before the close</th><th class="num">While closed (${esc(etTimeShort(t.closedStart))} to ${esc(etTimeShort(t.callAt))})</th><th class="num">First 7 h after the open</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="attr">Solana JSON-RPC getSignaturesForAddress on each mint authority</p>
  </section>`;
}

/** Weekday the market reopens on: "Monday", or "Friday" after Thanksgiving. */
function D(e) {
  return new Date(`${e.nextSession}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
}

function median(xs) {
  if (!xs.length) return null;
  const a = [...xs].sort((p, q) => p - q);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

