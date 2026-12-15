import { describe, expect, it } from "vitest";
import { parseQuickAdd, matchSpace, matchPerson, quickAddFields } from "@/lib/quickadd";

const now = new Date("2026-12-15T04:30:00Z");
const spaces = [
  { id: "s1", name: "Payments revamp", archived_at: null, deleted_at: null },
  { id: "s2", name: "Home", archived_at: null, deleted_at: null },
];
const people = [{ id: "p1", name: "Asha Rao", deleted_at: null }];

describe("quick-add markers (FR-CAP-1)", () => {
  it("parses every marker", () => {
    const q = parseQuickAdd("Send deck to @asha #payments !p1 fri 5pm ~30m", { now });
    expect(q.title).toBe("Send deck to");
    expect(q.spaceToken).toBe("payments");
    expect(q.personToken).toBe("asha");
    expect(q.priority).toBe("P1");
    expect(q.estimateMin).toBe(30);
    expect(q.date).toMatchObject({ date: "2026-12-18", time: "17:00" });
    expect(matchSpace(q.spaceToken, spaces)).toBe("s1");
    expect(matchPerson(q.personToken, people)).toBe("p1");
    const f = quickAddFields(q, "s1", "p1", "Asia/Kolkata");
    expect(f).toMatchObject({ title: "Send deck to", space_id: "s1", priority: "P1", estimate_min: 30, due_has_time: true, due_at: "2026-12-18T11:30:00.000Z" });
  });
  it("quoted names and hours", () => {
    const q = parseQuickAdd('Fix tap #"Home" !urgent ~1.5h *3', { now });
    expect(q).toMatchObject({ title: "Fix tap", spaceToken: "Home", priority: "P0", estimateMin: 90, points: 3, date: null });
  });
  it("commitment prefixes", () => {
    expect(parseQuickAdd("I owe Ravi the numbers kal", { now })).toMatchObject({ commitment: "owe", title: "Ravi the numbers" });
  });
  it("plain titles stay whole", () => {
    expect(parseQuickAdd("Email #1 draft", { now })).toMatchObject({ title: "Email draft", spaceToken: "1" });
  });
});
