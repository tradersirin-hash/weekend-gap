import test from "node:test";
import assert from "node:assert/strict";
import { session, etTime, etParts, breaksBetween, isSessionDay, addDays } from "../site/lib/calendar.js";

const utc = (s) => Date.parse(s);

test("Eastern time conversion follows daylight saving", () => {
  // EDT (UTC-4) in October, EST (UTC-5) in December
  assert.equal(etTime("2026-10-16", 16 * 60), utc("2026-10-16T20:00:00Z"));
  assert.equal(etTime("2026-12-04", 16 * 60), utc("2026-12-04T21:00:00Z"));
  assert.deepEqual(etParts(utc("2026-12-04T21:00:00Z")), { date: "2026-12-04", min: 960 });
  // DST ended on Sunday 1 Nov 2026
  assert.equal(etTime("2026-11-02", 9 * 60 + 30), utc("2026-11-02T14:30:00Z"));
  assert.equal(etTime("2026-10-30", 9 * 60 + 30), utc("2026-10-30T13:30:00Z"));
});

test("sessions on a regular week", () => {
  assert.equal(session(utc("2026-12-02T15:00:00Z")), "open"); // Wed 10:00 ET
  assert.equal(session(utc("2026-12-02T14:00:00Z")), "extended"); // Wed 9:00 ET
  assert.equal(session(utc("2026-12-02T23:00:00Z")), "extended"); // Wed 18:00 ET
  assert.equal(session(utc("2026-12-03T02:00:00Z")), "overnight"); // Wed 21:00 ET
  assert.equal(session(utc("2026-12-03T08:00:00Z")), "overnight"); // Thu 3:00 ET
  assert.equal(session(utc("2026-12-05T02:00:00Z")), "closed"); // Fri 21:00 ET
  assert.equal(session(utc("2026-12-05T15:00:00Z")), "closed"); // Sat
  assert.equal(session(utc("2026-12-07T00:00:00Z")), "closed"); // Sun 19:00 ET
  assert.equal(session(utc("2026-12-07T02:00:00Z")), "overnight"); // Sun 21:00 ET, overnight venues open
});

test("holidays and early closes", () => {
  assert.equal(isSessionDay("2026-11-26"), false); // Thanksgiving
  assert.equal(session(utc("2026-11-26T16:00:00Z")), "closed"); // Thanksgiving 11:00 ET
  assert.equal(session(utc("2026-11-27T17:00:00Z")), "open"); // Black Friday 12:00 ET
  assert.equal(session(utc("2026-11-27T19:00:00Z")), "extended"); // 14:00 ET after the 13:00 close
  assert.equal(session(utc("2026-11-27T23:00:00Z")), "closed"); // 18:00 ET, after-hours ended at 17:00
});

test("breaks around Thanksgiving 2026", () => {
  const breaks = breaksBetween("2026-11-20", "2026-12-01");
  assert.deepEqual(
    breaks.map((b) => [b.lastSession, b.nextSession, b.kind]),
    [
      ["2026-11-20", "2026-11-23", "weekend"],
      ["2026-11-25", "2026-11-27", "holiday"],
      ["2026-11-27", "2026-11-30", "weekend"],
    ],
  );
  const tg = breaks[1];
  assert.equal(tg.label, "Nov 26, 2026 (Thanksgiving)");
  assert.equal(tg.callAt, etTime("2026-11-26", 20 * 60));
  const bf = breaks[2];
  assert.equal(bf.earlyClose, true);
  assert.equal(bf.lastClose, utc("2026-11-27T18:00:00Z")); // 13:00 EST
  assert.equal(bf.closedStart, utc("2026-11-27T22:00:00Z")); // 17:00 EST
  assert.equal(bf.callAt, utc("2026-11-30T01:00:00Z")); // Sun 20:00 EST
  assert.equal(bf.refAt, utc("2026-11-30T15:00:00Z")); // Mon 10:00 EST
  assert.equal(bf.label, "Weekend of Nov 28–29, 2026");
});

test("long weekend with a Monday holiday", () => {
  const [b] = breaksBetween("2026-01-20", "2026-01-20");
  assert.equal(b.lastSession, "2026-01-16");
  assert.equal(b.kind, "long-weekend");
  assert.equal(b.closedHours, 72);
  assert.match(b.label, /Martin Luther King/);
});

test("addDays crosses months and years", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});
