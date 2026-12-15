import { describe, expect, it } from "vitest";
import { parseDatePhrase, stripPhrase, fromZoned, toZoned, formatDue, isOverdue, addMonths, startOfWeek } from "@/lib/dates";

// Tuesday 15 Dec 2026, 10:00 IST
const now = new Date("2026-12-15T04:30:00Z");
const p = (s: string) => parseDatePhrase(s, { now, tz: "Asia/Kolkata" });

describe("date phrases (FR-CAP-1, SRS Behaviour rules)", () => {
  it.each([
    ["call bank today", "2026-12-15", null],
    ["call bank tomorrow", "2026-12-16", null],
    ["call bank tmrw 5pm", "2026-12-16", "17:00"],
    ["bank ko call karna kal", "2026-12-16", null],
    ["aaj shaam report bhejna", "2026-12-15", "18:00"],
    ["parso meeting", "2026-12-17", null],
    ["परसों मीटिंग", "2026-12-17", null],
    ["कल सुबह", "2026-12-16", "09:00"],
    ["deck by fri", "2026-12-18", null],
    ["deck next monday", "2026-12-21", null],
    ["review on tuesday", "2026-12-22", null],
    ["in 3 days", "2026-12-18", null],
    ["in 2 weeks", "2026-12-29", null],
    ["2 din baad", "2026-12-17", null],
    ["agle hafte plan", "2026-12-21", null],
    ["pay rent end of month", "2026-12-31", null],
    ["kickoff 5 jan", "2027-01-05", null],
    ["launch dec 20 at 11:30", "2026-12-20", "11:30"],
    ["invoice 20/12", "2026-12-20", null],
    ["visa 2027-03-01", "2027-03-01", null],
    ["somvar ko", "2026-12-21", null],
    ["at 5 call", "2026-12-15", "17:00"],
    ["5 baje call", "2026-12-15", "17:00"],
  ])("%s", (text, date, time) => {
    const r = p(text);
    expect(r?.date).toBe(date);
    expect(r?.time ?? null).toBe(time);
  });

  it("finds nothing in plain text", () => {
    expect(p("Write the Q3 plan for 3 teams")).toBeNull();
  });

  it("a bare time already past today means tomorrow", () => {
    expect(p("call 9am")?.date).toBe("2026-12-16");
    expect(p("call 4pm")?.date).toBe("2026-12-15");
  });

  it("strips the phrase from the title", () => {
    expect(stripPhrase("Send deck to Asha by fri 5pm", p("Send deck to Asha by fri 5pm"))).toBe("Send deck to Asha");
  });
});

describe("time zones", () => {
  it("round-trips IST wall time", () => {
    const iso = fromZoned("2026-12-15", "23:59", "Asia/Kolkata");
    expect(iso).toBe("2026-12-15T18:29:00.000Z");
    expect(toZoned(iso, "Asia/Kolkata")).toMatchObject({ date: "2026-12-15", time: "23:59", weekday: 2 });
  });
  it("handles DST zones", () => {
    expect(fromZoned("2026-07-01", "09:00", "Europe/London")).toBe("2026-07-01T08:00:00.000Z");
  });
  it("formats relative days", () => {
    expect(formatDue("2026-12-16T11:30:00Z", true, "Asia/Kolkata", now)).toBe("Tomorrow, 5pm");
    expect(formatDue("2026-12-15T18:29:00Z", false, "Asia/Kolkata", now)).toBe("Today");
  });
  it("overdue by date for date-only dues", () => {
    expect(isOverdue("2026-12-15T18:29:00Z", false, "Asia/Kolkata", now)).toBe(false);
    expect(isOverdue("2026-12-14T18:29:00Z", false, "Asia/Kolkata", now)).toBe(true);
  });
  it("month arithmetic clamps", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(startOfWeek("2026-12-15", 1)).toBe("2026-12-14");
  });
});
