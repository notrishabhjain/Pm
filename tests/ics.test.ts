import { describe, expect, it } from "vitest";
import { parseIcs } from "@shared/ics";

const cal = (body: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:test\r\n${body}\r\nEND:VCALENDAR\r\n`;
const from = Date.parse("2026-12-01T00:00:00Z");
const to = Date.parse("2027-01-31T00:00:00Z");

describe("iCal feed (FR-PLN-2)", () => {
  it("reads a timed event in an IANA zone, folded lines and escapes", () => {
    const ev = parseIcs(cal([
      "BEGIN:VEVENT", "UID:a1", "SUMMARY:Steerco\\, Q1", "DTSTART;TZID=Asia/Kolkata:20261215T100000",
      "DTEND;TZID=Asia/Kolkata:20261215T110000", "LOCATION:Room 4", "ATTENDEE;CN=Asha Rao:mailto:asha@example.com",
      "DESCRIPTION:long text that is", " folded", "END:VEVENT"].join("\r\n")), from, to);
    expect(ev).toEqual([{ uid: "a1", title: "Steerco, Q1", start: "2026-12-15T04:30:00.000Z", end: "2026-12-15T05:30:00.000Z",
      allDay: false, location: "Room 4", attendees: ["Asha Rao"] }]);
  });

  it("all-day events and Windows zone names via VTIMEZONE", () => {
    const ev = parseIcs(cal([
      "BEGIN:VTIMEZONE", "TZID:India Standard Time", "BEGIN:STANDARD", "DTSTART:16010101T000000", "TZOFFSETFROM:+0530", "TZOFFSETTO:+0530",
      "END:STANDARD", "END:VTIMEZONE",
      "BEGIN:VEVENT", "UID:h", "SUMMARY:Holiday", "DTSTART;VALUE=DATE:20261225", "DTEND;VALUE=DATE:20261226", "END:VEVENT",
      "BEGIN:VEVENT", "UID:w", "SUMMARY:Outlook", "DTSTART;TZID=India Standard Time:20261216T090000", "DURATION:PT30M", "END:VEVENT",
    ].join("\r\n")), from, to);
    expect(ev.map((e) => [e.uid, e.start, e.end, e.allDay])).toEqual([
      ["w", "2026-12-16T03:30:00.000Z", "2026-12-16T04:00:00.000Z", false],
      ["h", "2026-12-25T00:00:00.000Z", "2026-12-26T00:00:00.000Z", true],
    ]);
  });

  it("expands weekly BYDAY with EXDATE, an override and COUNT", () => {
    const ev = parseIcs(cal([
      "BEGIN:VEVENT", "UID:s", "SUMMARY:Stand-up", "DTSTART;TZID=Asia/Kolkata:20261214T093000", "DTEND;TZID=Asia/Kolkata:20261214T094500",
      "RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=6", "EXDATE;TZID=Asia/Kolkata:20261216T093000", "END:VEVENT",
      "BEGIN:VEVENT", "UID:s", "RECURRENCE-ID;TZID=Asia/Kolkata:20261218T093000", "SUMMARY:Stand-up (moved)",
      "DTSTART;TZID=Asia/Kolkata:20261218T120000", "DTEND;TZID=Asia/Kolkata:20261218T121500", "END:VEVENT",
    ].join("\r\n")), from, to);
    expect(ev.map((e) => `${e.start.slice(0, 16)} ${e.title}`)).toEqual([
      "2026-12-14T04:00 Stand-up",
      "2026-12-18T06:30 Stand-up (moved)",
      "2026-12-21T04:00 Stand-up",
      "2026-12-23T04:00 Stand-up",
      "2026-12-25T04:00 Stand-up",
    ]);
  });

  it("monthly by weekday and by day, UNTIL, cancelled events and the window", () => {
    const ev = parseIcs(cal([
      "BEGIN:VEVENT", "UID:m", "SUMMARY:Business review", "DTSTART:20261007T050000Z", "DTEND:20261007T060000Z",
      "RRULE:FREQ=MONTHLY;BYDAY=1WE", "END:VEVENT",
      "BEGIN:VEVENT", "UID:p", "SUMMARY:Payroll", "DTSTART;VALUE=DATE:20261031", "RRULE:FREQ=MONTHLY;BYMONTHDAY=-1;UNTIL=20261231", "END:VEVENT",
      "BEGIN:VEVENT", "UID:c", "SUMMARY:Gone", "STATUS:CANCELLED", "DTSTART:20261220T050000Z", "DTEND:20261220T060000Z", "END:VEVENT",
    ].join("\r\n")), from, to);
    expect(ev.map((e) => `${e.uid} ${e.start.slice(0, 10)}`)).toEqual([
      "m 2026-12-02", "p 2026-12-31", "m 2027-01-06",
    ]);
  });
});
