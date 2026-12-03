// NYSE calendar and session windows, in US Eastern time. Shared by the data build (Node) and the site.
//
// Sessions, for a US-listed stock:
//   open      regular session, 9:30 to 16:00 ET (13:00 on early-close days)
//   extended  pre-market from 4:00 and after-hours until 20:00 ET (17:00 on early-close days)
//   overnight 20:00 to 4:00 ET on weeknights, when 24/5 venues trade the stock
//   closed    weekends and holidays: no US venue trades the stock, but Solana does

export const NYSE_HOLIDAYS = {
  "2025-01-01": "New Year's Day",
  "2025-01-09": "National Day of Mourning",
  "2025-01-20": "Martin Luther King Jr. Day",
  "2025-02-17": "Washington's Birthday",
  "2025-04-18": "Good Friday",
  "2025-05-26": "Memorial Day",
  "2025-06-19": "Juneteenth",
  "2025-07-04": "Independence Day",
  "2025-09-01": "Labor Day",
  "2025-11-27": "Thanksgiving",
  "2025-12-25": "Christmas",
  "2026-01-01": "New Year's Day",
  "2026-01-19": "Martin Luther King Jr. Day",
  "2026-02-16": "Washington's Birthday",
  "2026-04-03": "Good Friday",
  "2026-05-25": "Memorial Day",
  "2026-06-19": "Juneteenth",
  "2026-07-03": "Independence Day (observed)",
  "2026-09-07": "Labor Day",
  "2026-11-26": "Thanksgiving",
  "2026-12-25": "Christmas",
  "2027-01-01": "New Year's Day",
  "2027-01-18": "Martin Luther King Jr. Day",
  "2027-02-15": "Washington's Birthday",
  "2027-03-26": "Good Friday",
};

/** Days the regular session ends at 13:00 ET. */
export const NYSE_EARLY_CLOSES = new Set(["2025-07-03", "2025-11-28", "2025-12-24", "2026-11-27", "2026-12-24"]);

export const OPEN_MIN = 9 * 60 + 30;
export const PRE_MARKET_MIN = 4 * 60;
export const NIGHT_MIN = 20 * 60;
const HOUR = 3600e3;

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Eastern-time date ("YYYY-MM-DD") and minutes after midnight for a UTC timestamp in ms. */
export function etParts(ms) {
  const p = {};
  for (const { type, value } of fmt.formatToParts(new Date(ms))) p[type] = value;
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}

/** UTC ms for an Eastern wall-clock time on a date. */
export function etTime(date, minutes) {
  const [y, m, d] = date.split("-").map(Number);
  const naive = Date.UTC(y, m - 1, d, 0, minutes);
  for (const offset of [4, 5]) {
    const t = naive + offset * HOUR;
    const p = etParts(t);
    if (p.date === date && p.min === minutes) return t;
  }
  throw new Error(`No Eastern time ${date} +${minutes} min (DST gap)`);
}

export function addDays(date, n) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(date) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isSessionDay(date) {
  const wd = weekday(date);
  return wd !== 0 && wd !== 6 && !(date in NYSE_HOLIDAYS);
}

export function closeMinutes(date) {
  return NYSE_EARLY_CLOSES.has(date) ? 13 * 60 : 16 * 60;
}

/** "open" | "extended" | "overnight" | "closed" for a UTC timestamp in ms. */
export function session(ms) {
  const { date, min } = etParts(ms);
  const nextIsSession = isSessionDay(addDays(date, 1));
  if (isSessionDay(date)) {
    const close = closeMinutes(date);
    if (min >= OPEN_MIN && min < close) return "open";
    if (min < PRE_MARKET_MIN) return "overnight";
    if (min < OPEN_MIN || min < close + 240) return "extended";
    return nextIsSession ? "overnight" : "closed";
  }
  return min >= NIGHT_MIN && nextIsSession ? "overnight" : "closed";
}

/**
 * Market breaks longer than a weeknight (weekends, holidays) whose next session falls in [fromDate, toDate].
 * Each break has the timestamps the report measures at:
 *   lastClose   regular close of the last session before the break (the "Friday close")
 *   closedStart end of after-hours: from here no US venue trades the stock
 *   callAt      20:00 ET the evening before the next session, when US overnight venues reopen:
 *               the last moment the price was set without any US venue
 *   preOpenAt   9:00 ET on the next session day (after the overnight and pre-market sessions)
 *   nextOpen    9:30 ET opening bell
 *   refAt       10:00 ET, 30 minutes after the open: the reference price ("the answer")
 */
export function breaksBetween(fromDate, toDate) {
  const out = [];
  let prev = null;
  for (let d = addDays(fromDate, -10); d <= toDate; d = addDays(d, 1)) {
    if (!isSessionDay(d)) continue;
    if (prev && addDays(prev, 1) !== d && d >= fromDate) out.push(makeBreak(prev, d));
    prev = d;
  }
  return out;
}

export function makeBreak(lastSession, nextSession) {
  const closedDays = [];
  for (let d = addDays(lastSession, 1); d < nextSession; d = addDays(d, 1)) closedDays.push(d);
  const holidays = closedDays.filter((d) => d in NYSE_HOLIDAYS).map((d) => ({ date: d, name: NYSE_HOLIDAYS[d] }));
  const weekendDays = closedDays.filter((d) => [0, 6].includes(weekday(d)));
  const kind = holidays.length && weekendDays.length ? "long-weekend" : holidays.length ? "holiday" : "weekend";
  const close = closeMinutes(lastSession);
  const b = {
    id: nextSession,
    lastSession,
    nextSession,
    kind,
    closedDays,
    holidays,
    earlyClose: NYSE_EARLY_CLOSES.has(lastSession),
    lastClose: etTime(lastSession, close),
    closedStart: etTime(lastSession, Math.min(close + 240, NIGHT_MIN)),
    callAt: etTime(addDays(nextSession, -1), NIGHT_MIN),
    preOpenAt: etTime(nextSession, 9 * 60),
    nextOpen: etTime(nextSession, OPEN_MIN),
    refAt: etTime(nextSession, 10 * 60),
  };
  b.closedHours = Math.round((b.callAt - b.closedStart) / HOUR);
  b.label = breakLabel(b);
  return b;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function shortDate(date) {
  const [, m, d] = date.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

export function breakLabel(b) {
  const first = b.closedDays[0];
  const last = b.closedDays[b.closedDays.length - 1];
  const [y1, m1] = first.split("-");
  const [y2, m2, d2] = last.split("-");
  const span =
    first === last
      ? shortDate(first)
      : m1 === m2 && y1 === y2
        ? `${shortDate(first)}–${Number(d2)}`
        : `${shortDate(first)} – ${shortDate(last)}`;
  const year = y2;
  if (b.kind === "weekend") return `Weekend of ${span}, ${year}`;
  const names = b.holidays.map((h) => h.name).join(", ");
  return `${span}, ${year} (${names})`;
}
