import { describe, expect, it } from "vitest";
import { fmtClock, fmtStamp, hourIn, offsetLabel, setDisplayTz, zoneLabel, zoneShort, COMMON_ZONES } from "@/lib/dates";
import { domainOf, kindOf } from "@/lib/data/select";
import { filterTasks } from "@/lib/taskFilter";
import type { Task } from "@/lib/types";

const base = { owner: "u", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", deleted_at: null, row_version: 1 };
const task = (o: Partial<Task>): Task => ({
  ...base, id: "t", space_id: null, parent_task_id: null, item_type: "task", title: "x", notes: null, work_kind: "task", kind_source: "auto", status_id: null, category: "todo",
  priority: "P2", due_at: null, due_has_time: false, start_at: null, reminder_at: null, estimate_min: null, story_points: null, rank: "a",
  sprint_id: null, deliverable_id: null, phase_id: null, assignee_person_id: null, waiting_person_id: null, waiting_reason: null, chase_on: null,
  recurrence_rule: null, recurrence_spawned_id: null, tags: [], area: null, planned_for: null, focus_on: null, focus_rank: null, source_type: "pm",
  source_label: null, evidence: null, tm_recurrence: null, tm_matter_id: null, started_at: null, done_at: null, last_touched_at: "2026-12-14T00:00:00Z",
  reschedule_count: 0, custom: {}, block_start: null, block_min: null, routine_id: null, bet_id: null, key_result_id: null, ...o,
});

describe("India time zone", () => {
  it("names India first and shows IST", () => {
    expect(COMMON_ZONES[0][0]).toBe("Asia/Kolkata");
    expect(zoneShort("Asia/Kolkata")).toBe("IST");
    expect(offsetLabel("Asia/Kolkata")).toBe("UTC+5:30");
    expect(zoneLabel("Asia/Kolkata")).toBe("India (IST), UTC+5:30");
  });
  it("formats in IST whatever the device zone is", () => {
    setDisplayTz("Asia/Kolkata");
    // 10:00 UTC is 3:30 pm in India
    expect(fmtClock("2026-12-16T10:00:00Z").toLowerCase()).toBe("3:30 pm");
    expect(fmtStamp("2026-12-16T20:00:00Z")).toContain("17 Dec");   // past midnight in India
    expect(hourIn("Asia/Kolkata", new Date("2026-12-16T03:00:00Z"))).toBe(8);
  });
});

describe("task types and areas", () => {
  it("defaults to a plain task and a work area", () => {
    expect(kindOf({ work_kind: undefined as never })).toBe("task");
    expect(domainOf({ kind: "personal", domain: undefined as never })).toBe("personal");
    expect(domainOf({ kind: "project", domain: undefined as never })).toBe("work");
    expect(domainOf({ kind: "personal", domain: "work" })).toBe("work");
  });
  const spaces = [{ id: "w", kind: "personal" as const, domain: "work" as const }, { id: "h", kind: "personal" as const, domain: "personal" as const }];
  const list = [
    task({ id: "1", space_id: "w", work_kind: "commitment" }),
    task({ id: "2", space_id: "h", work_kind: "task" }),
    task({ id: "3", space_id: null, work_kind: "followup" }),
  ];
  it("filters by type", () => {
    expect(filterTasks(list, { kinds: ["commitment", "followup"] }, "Asia/Kolkata").map((t) => t.id)).toEqual(["1", "3"]);
  });
  it("filters by work or personal; unfiled tasks show on both", () => {
    expect(filterTasks(list, { domain: "work" }, "Asia/Kolkata", [], spaces).map((t) => t.id)).toEqual(["1", "3"]);
    expect(filterTasks(list, { domain: "personal" }, "Asia/Kolkata", [], spaces).map((t) => t.id)).toEqual(["2", "3"]);
  });
});
