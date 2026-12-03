// Formatting helpers for the site.
export function esc(s = "") {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/** Signed percent from a fraction: 0.0123 -> "+1.23%" */
export function pct(x, digits = 2) {
  if (x === null || x === undefined || !Number.isFinite(x)) return "–";
  const v = x * 100;
  const s = Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v;
  return (s > 0 ? "+" : s < 0 ? "−" : "") + Math.abs(s).toFixed(digits) + "%";
}

/** Unsigned percent from a fraction: 0.62 -> "62%" */
export function share(x, digits = 0) {
  if (x === null || x === undefined || !Number.isFinite(x)) return "–";
  return (x * 100).toFixed(digits) + "%";
}

export function usd(x, { compact = false } = {}) {
  if (x === null || x === undefined || !Number.isFinite(x)) return "–";
  if (compact) return "$" + Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(x);
  const d = Math.abs(x) >= 1000 ? 0 : Math.abs(x) >= 1 ? 2 : 4;
  return "$" + x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function num(x, d = 0) {
  if (x === null || x === undefined || !Number.isFinite(x)) return "–";
  return x.toLocaleString("en-US", { maximumFractionDigits: d });
}

export function bps(x) {
  if (x === null || x === undefined || !Number.isFinite(x)) return "–";
  return `${x.toFixed(x < 10 ? 1 : 0)} bp`;
}

const etFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const etShort = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const dayShort = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/** "Fri, Nov 27, 1:00 PM ET" */
export function et(ms) {
  return etFmt.format(new Date(ms)) + " ET";
}
/** "Fri 1:00 PM ET" */
export function etTimeShort(ms) {
  return etShort.format(new Date(ms)) + " ET";
}
/** "2026-11-30" -> "Nov 30, 2026" */
export function day(date, short = false) {
  return (short ? dayShort : dayFmt).format(new Date(date + "T00:00:00Z"));
}
export function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

export function shortAddr(a = "") {
  return a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
}

export const ICON = {
  hit: `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  miss: `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  dash: `<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
};

/** Verdict cell for one measured row. */
export function verdict(row) {
  if (row.status === "flat") return `<span class="verdict na">${ICON.dash}No gap</span>`;
  if (row.status === "thin") return `<span class="verdict na">${ICON.dash}Too thin</span>`;
  if (row.status === "outlier") return `<span class="verdict na">${ICON.dash}Excluded</span>`;
  if (row.status === "live" || row.status === "pending") return `<span class="verdict na">Waiting for Monday</span>`;
  return row.hit ? `<span class="verdict hit">${ICON.hit}Called it</span>` : `<span class="verdict miss">${ICON.miss}Missed</span>`;
}

export function signClass(x) {
  return !Number.isFinite(x) || Math.abs(x) < 5e-5 ? "" : x > 0 ? "up" : "down";
}
