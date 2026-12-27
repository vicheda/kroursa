import test from "node:test";
import assert from "node:assert/strict";
import { calendarFile, firstDate, googleLink, SERIES } from "../lib/calendar.js";

const now = new Date("2026-12-26T12:00:00Z");
const day = d => d.toISOString().slice(0, 10);

test("each series starts on its next date", () => {
  assert.deepEqual(SERIES.map(s => day(firstDate(s, now))), ["2027-01-01", "2027-10-07", "2027-11-04"]);
});

test("November stops at Thanksgiving", () => {
  assert.equal(day(firstDate(SERIES[2], new Date("2027-11-18T12:00:00Z"))), "2027-11-25");
  assert.equal(day(firstDate(SERIES[2], new Date("2027-11-25T12:00:00Z"))), "2028-11-02");
});

test("the calendar file and Google links repeat the same way", () => {
  const file = calendarFile("abc", "Trips; 2027, Lisbon and a very long title that has to wrap", "https://x.test/album/abc", now);
  assert.equal(file.match(/BEGIN:VEVENT/g).length, 3);
  assert.ok(file.replaceAll("\r\n ", "").includes("Trips\\; 2027\\, Lisbon"));
  assert.ok(file.split("\r\n").every(line => Buffer.byteLength(line) <= 75));
  for (const s of SERIES) {
    assert.ok(file.includes(`RRULE:${s.rule}`));
    assert.equal(new URL(googleLink(s, "Trip", "https://x.test", now)).searchParams.get("recur"), `RRULE:${s.rule}`);
  }
});
