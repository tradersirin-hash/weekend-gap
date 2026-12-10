// Link-preview tags (Open Graph, X cards) and a plain-text lead for the static pages, written at build time.
// The pages draw their content with JavaScript, so without this a shared link, a crawler or a reader without
// JavaScript would only see "Loading…". The numbers come from the report that was just built.

export const SITE_URL = "https://tradersirin-hash.github.io/weekend-gap/";

const META = /<!-- page-meta[^>]*-->[\s\S]*?<!-- \/page-meta -->/;
const LEAD = /<!-- lead -->[\s\S]*?<!-- \/lead -->/;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pc = (x) => `${Math.round(x * 100)}%`;
const num = (x) => x.toLocaleString("en-US");

/** "2026-12-07" -> "Monday" */
export function weekday(date) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
}

function monthYear(date) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** One sentence on a scored edition, or null when there is none yet. */
export function editionSentence(e) {
  const a = e.agg;
  const day = weekday(e.nextSession);
  if (!a.scored) return `${e.label}: every stock reopened within 0.25% of its last close, so there was no direction to call.`;
  const skill =
    a.skill === null || a.skill === undefined
      ? ""
      : a.skill >= 0
        ? `, and removed ${pc(a.skill)} of the error of assuming they would reopen at the last close`
        : `, but did worse than assuming they would reopen at the last close`;
  return `${e.label}: while Wall Street was closed, the Solana price of ${a.scored} tokenized US stocks and ETFs pointed the same way as ${day}'s opening gap for ${a.hits} of them${skill}.`;
}

/** One sentence on the season, or "" before anything is scored. */
export function seasonSentence(report) {
  const s = report.season;
  const g = s?.agg;
  if (!g?.scored) return "";
  return `Since ${monthYear(s.from)}, across ${s.breaks} weekends and holidays, the weekend price called the direction of the next open for ${pc(g.hitRate)} of ${num(g.scored)} stock-weekends.`;
}

/**
 * Title, description and optional lead for each page, from the files buildReport returned
 * ({ "report.json": …, "editions/<id>.json": … }).
 */
export function pageMeta(files, siteUrl = SITE_URL) {
  const report = files["report.json"];
  const summary = report.editions.find((e) => e.status === "complete");
  const e = summary ? files[`editions/${summary.id}.json`] : null;
  const g = report.season?.agg;
  const season = seasonSentence(report);
  const attribution = "Data by Coingecko API.";
  const join = (...parts) => parts.filter(Boolean).join(" ");

  const edition = e ? editionSentence(e) : "";
  const index = {
    title: e?.agg.scored ? `Weekend Gap · ${e.label}: ${e.agg.hits} of ${e.agg.scored} called` : "Weekend Gap",
    description: join(edition || "A weekly report on how Solana prices US stocks while Wall Street is closed, and whether the weekend price called the next open.", season, attribution),
    lead: edition ? join(edition, season) : "",
  };

  const seasonPage = {
    title: report.season?.breaks ? `Weekend Gap · Season: ${report.season.breaks} market breaks` : "Weekend Gap · Season",
    description: join(
      season || "Every weekend and holiday since tokenized stocks reached Solana: how often the Solana price called the next open.",
      g?.scored && Number.isFinite(g.skill) && Number.isFinite(g.skillPre)
        ? `By the evening before the open it had removed ${pc(g.skill)} of the error of assuming each stock reopens at its last close; by 9:00 AM ET, after US overnight trading, ${pc(g.skillPre)}.`
        : "",
      attribution,
    ),
    lead: season,
  };

  const pages = {
    "index.html": index,
    "season.html": seasonPage,
    "method.html": {
      title: "Weekend Gap · Method",
      description: "How Weekend Gap measures whether the Solana price of a tokenized stock called Monday's open, and what it adds to the Builder Kit's closed-market view. Data by Coingecko API.",
    },
    "asset.html": {
      title: "Weekend Gap · Stock",
      description: "One tokenized stock on Solana: its weekends, its issuers and its pools. Data by Coingecko API.",
    },
  };
  for (const [file, p] of Object.entries(pages)) {
    p.url = new URL(file === "index.html" ? "" : file, siteUrl).href;
    p.image = new URL("assets/og.png", siteUrl).href;
  }
  return pages;
}

/** The <head> block between <!-- page-meta --> and <!-- /page-meta -->. */
export function metaBlock(p) {
  const tags = [
    `<title>${esc(p.title)}</title>`,
    `<meta name="description" content="${esc(p.description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Weekend Gap" />`,
    `<meta property="og:title" content="${esc(p.title)}" />`,
    `<meta property="og:description" content="${esc(p.description)}" />`,
    `<meta property="og:url" content="${esc(p.url)}" />`,
    `<meta property="og:image" content="${esc(p.image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="Weekend Gap: when Wall Street closes, Solana keeps pricing US stocks. Did it get Monday right?" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(p.title)}" />`,
    `<meta name="twitter:description" content="${esc(p.description)}" />`,
    `<meta name="twitter:image" content="${esc(p.image)}" />`,
  ];
  return ["<!-- page-meta: written by npm run data -->", ...tags, "<!-- /page-meta -->"].join("\n  ");
}

/** Replaces the page-meta block, and the lead block when the page has one and a lead is given. */
export function applyMeta(html, p) {
  if (!META.test(html)) throw new Error("no <!-- page-meta --> block");
  let out = html.replace(META, () => metaBlock(p));
  if (p.lead && LEAD.test(out)) out = out.replace(LEAD, () => `<!-- lead --><p class="loading">${esc(p.lead)}</p><!-- /lead -->`);
  return out;
}
