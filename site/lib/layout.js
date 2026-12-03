// Shared page chrome: header, footer, attribution, data loading.
import { esc, ago, num } from "./format.js";

export const CG_API = "https://www.coingecko.com/en/api?utm_source=weekend-gap&utm_medium=referral";

const NAV = [
  ["index.html", "This weekend"],
  ["season.html", "Season"],
  ["method.html", "Method"],
];

export function mountChrome(current) {
  const header = document.createElement("header");
  header.className = "top";
  header.innerHTML = `<div class="wrap">
    <a class="brand" href="index.html"><b>Weekend Gap</b><span>Solana prices US stocks while Wall Street sleeps</span></a>
    <nav class="nav" aria-label="Main">${NAV.map(([href, label]) => `<a href="${href}"${href === current ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>
  </div>`;
  document.body.prepend(header);

  const footer = document.createElement("footer");
  footer.innerHTML = `<div class="wrap">
    <p><b>Data by <a href="${CG_API}" target="_blank" rel="noopener">Coingecko API</a></b>: tokenized-asset data from the Coingecko RWA endpoints, Solana pool prices and volumes from the Coingecko onchain endpoints (GeckoTerminal). Token mint accounts read from Solana.</p>
    <p>Weekend Gap measures how prices behaved. It is not investment advice and makes no recommendation about any token, issuer or venue. Tokenized stocks may not be available in your country.</p>
    <p id="data-stamp"></p>
  </div>`;
  document.body.append(footer);
}

export function stamp(report) {
  const el = document.getElementById("data-stamp");
  if (!el || !report) return;
  const mode = report.analyst ? "Analyst plan" : report.mode === "demo" ? "Demo plan" : "public keyless access";
  el.innerHTML = `Data fetched ${esc(new Date(report.generatedAt).toUTCString())} (${ago(report.generatedAt)}) through ${esc(mode)}. Solana mints read at slot ${num(report.solana?.slot)}.`;
}

/** The attribution line placed under every chart and table. */
export function attribution(extra = "") {
  return `<p class="attr">Data by <a href="${CG_API}" target="_blank" rel="noopener">Coingecko API</a>${extra ? ` · ${extra}` : ""}</p>`;
}

export async function loadJSON(path) {
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.json();
}

export function showError(el, err) {
  el.innerHTML = `<div class="note">Could not load the report data: ${esc(err.message)}. Run <code>npm run data</code> to build it, then <code>npm run serve</code>.</div>`;
}

/** Collapsible list of the Coingecko endpoints behind the page. */
export function callsPanel(calls = []) {
  if (!calls.length) return "";
  const rows = calls
    .map((c) => `<tr><td class="mono">${esc(c.endpoint)}</td><td class="num">${num(c.live + c.cached)}</td><td class="small muted">${c.skipped ? "Analyst plan only: skipped in this build" : ""}</td></tr>`)
    .join("");
  return `<details class="calls"><summary>The Coingecko API calls behind this report</summary>
    <div class="table-scroll"><table><thead><tr><th>Endpoint</th><th class="num">Requests</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
}
