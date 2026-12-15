import { describe, expect, it } from "vitest";
import { nextDue, describeRule, isValidRule } from "@/lib/recurrence";
import { categoryIn, priorityIn, priorityOut, statusOut, tagsOut } from "@/lib/sync/mapping";
import { suggestHealth, deliverableProgress } from "@/lib/health";
import { tabsFor, DEFAULT_WORKFLOWS } from "@/lib/methodology";
import { defaultCapacity, percentile, personRecord } from "@/lib/metrics";
import { MEETING_TEMPLATES } from "@/lib/templates";
import type { Commitment } from "@/lib/types";

describe("recurrence (same grammar as TaskMind; mirrors pm_next_due)", () => {
  it("matches the SQL cases", () => {
    expect(nextDue("DAILY", "2026-01-31T04:00:00Z", null)).toBe("2026-02-01T04:00:00.000Z");
    expect(nextDue("MONTHLY", "2026-01-31T04:00:00Z", null)).toBe("2026-02-28T04:00:00.000Z");
    expect(nextDue("CUSTOM:3d", "2026-01-01T04:00:00Z", null)).toBe("2026-01-04T04:00:00.000Z");
    expect(nextDue("CUSTOM:2w", "2026-01-01T04:00:00Z", null)).toBe("2026-01-15T04:00:00.000Z");
    expect(nextDue("AFTER:5d", "2026-01-01T04:00:00Z", "2026-01-10T15:00:00Z")).toBe("2026-01-15T04:00:00.000Z");
    expect(nextDue("junk", null, null)).toBeNull();
  });
  it("describes and validates", () => {
    expect(describeRule("CUSTOM:2w")).toBe("Repeats every 2 weeks");
    expect(describeRule("AFTER:1d")).toBe("Repeats 1 day after completion");
    expect(isValidRule("CUSTOM:0d")).toBe(false);
  });
});

describe("TaskMind mapping (SRS status table)", () => {
  it("priorities both ways", () => {
    for (const p of ["P0", "P1", "P2", "P3"] as const) expect(priorityIn(priorityOut(p))).toBe(p);
    expect(priorityIn("weird")).toBe("P2");
  });
  it("status by category", () => {
    expect(statusOut("todo", false)).toBe("ACTIVE");
    expect(statusOut("waiting", false)).toBe("ACTIVE");
    expect(statusOut("done", false)).toBe("COMPLETED");
    expect(statusOut("dropped", false)).toBe("ARCHIVED");
    expect(statusOut("doing", true)).toBe("DELETED");
    expect(tagsOut(["finance", "Waiting-On"], "doing")).toEqual(["finance"]);
    expect(tagsOut(["finance"], "waiting")).toEqual(["finance", "waiting-on"]);
  });
  it("reads back", () => {
    expect(categoryIn("ACTIVE", [], "doing")).toBe("doing");
    expect(categoryIn("ACTIVE", [], "done")).toBe("todo");
    expect(categoryIn("ACTIVE", ["waiting-on"], "todo")).toBe("waiting");
    expect(categoryIn("COMPLETED", [], "todo")).toBe("done");
    expect(categoryIn("ARCHIVED", [], "todo")).toBe("dropped");
  });
});

describe("health and progress", () => {
  const now = new Date("2026-12-15T04:30:00Z");
  const d = (due: string, status = "in_progress") => ({ name: "D", due_at: due, status, deleted_at: null }) as never;
  it("red, amber, green", () => {
    expect(suggestHealth({ deliverables: [d("2026-12-01T18:29:00Z")], risks: [], commitments: [] }, "Asia/Kolkata", now).health).toBe("red");
    expect(suggestHealth({ deliverables: [d("2026-12-13T18:29:00Z")], risks: [], commitments: [] }, "Asia/Kolkata", now).health).toBe("amber");
    expect(suggestHealth({ deliverables: [], risks: [{ kind: "risk", status: "open", likelihood: 3, impact: 3, title: "r", deleted_at: null } as never], commitments: [] }).health).toBe("red");
    expect(suggestHealth({ deliverables: [], risks: [], commitments: [{ status: "open", slip_count: 2, what: "x", deleted_at: null } as never] }).health).toBe("amber");
    expect(suggestHealth({ deliverables: [d("2026-12-01T18:29:00Z", "delivered")], risks: [], commitments: [] }, "Asia/Kolkata", now).health).toBe("green");
  });
  it("progress rolls up with an override", () => {
    const ts = [{ category: "done", deleted_at: null }, { category: "todo", deleted_at: null }, { category: "dropped", deleted_at: null }];
    expect(deliverableProgress({ progress_override: null }, ts)).toBe(50);
    expect(deliverableProgress({ progress_override: 80 }, ts)).toBe(80);
  });
});

describe("methodologies", () => {
  it("tabs follow the methodology", () => {
    expect(tabsFor("scrum", "project")).toContain("sprints");
    expect(tabsFor("kanban", "project")).not.toContain("sprints");
    expect(tabsFor("waterfall", "project")).toContain("timeline");
    expect(tabsFor("kanban", "personal")).not.toContain("raid");
  });
  it("every workflow has each category once at least for todo, done, dropped", () => {
    for (const wf of Object.values(DEFAULT_WORKFLOWS)) {
      for (const c of ["todo", "doing", "waiting", "done", "dropped"]) expect(wf.some((s) => s.category === c)).toBe(true);
    }
  });
  it("capacity is the average of the last three closed sprints", () => {
    const s = (n: number, end: string) => ({ status: "closed", deleted_at: null, end_on: end, name: "s", completed_points: n, committed_points: n }) as never;
    expect(defaultCapacity([s(10, "2026-01-01"), s(20, "2026-02-01"), s(30, "2026-03-01"), s(40, "2026-04-01")])).toBe(30);
    expect(defaultCapacity([])).toBeNull();
    expect(percentile([1, 2, 3, 4], 50)).toBe(2);
  });
});

describe("person record (FR-CMT-7)", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  const c = (n: number, extra: Partial<Commitment>): Commitment => ({
    id: `c${n}`, owner: "u", created_at: "", updated_at: "", deleted_at: null, row_version: 1,
    space_id: null, direction: "owed", person_id: "p1", what: `item ${n}`, due_at: "2026-12-10T18:29:00Z",
    status: "kept", priority: "P2", slip_count: 0, source_type: "manual", source_quote: null, source_ref: null,
    notes: null, chase_on: null, closed_at: "2026-12-09T10:00:00Z", ...extra,
  } as Commitment);
  it("counts on time, late and broken over 90 days, owed only", () => {
    const r = personRecord([
      c(1, {}), c(2, {}),
      c(3, { closed_at: "2026-12-12T10:00:00Z" }),                 // late
      c(4, { status: "broken" }),
      c(5, { status: "kept", due_at: null }),                       // no due date: on time
      c(6, { closed_at: "2026-08-01T10:00:00Z" }),                  // older than 90 days
      c(7, { direction: "owe" }),                                   // a promise I made
      c(8, { person_id: "p2" }),
      c(9, { status: "open", closed_at: null }),
    ], "p1", now);
    expect([r.onTime.length, r.late.length, r.broken.length, r.closed]).toEqual([3, 1, 1, 5]);
    expect(r.enough).toBe(true);
    expect(personRecord([c(1, {})], "p1", now).enough).toBe(false);
  });
  it("meeting templates each end with an action section", () => {
    for (const t of Object.values(MEETING_TEMPLATES)) expect(t.body).toMatch(/## Actions\n- $/);
  });
});
