import { describe, expect, it } from "vitest";
import { blockersOf, newlyUnblocked, wouldCycle } from "@/lib/deps";
import { burnup, digestText, lastWorkingDay, planningLoad, standupDigest } from "@/lib/sprint";
import { minutesLabel, weekLoad } from "@/lib/plan";
import { nudgeDraft, SPACE_TEMPLATES, templateOps } from "@/lib/templates";
import { compareMeasures, personalMetrics, sprintPeriods } from "@/lib/report/compare";
import { dayAgenda, freeSlots } from "@/lib/agenda";
import { matchesField, parseFieldInput, groupKey } from "@/lib/customFields";
import type { CalendarEvent, Commitment, Sprint, Task } from "@/lib/types";

const base = { owner: "u", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", deleted_at: null, row_version: 1 };
const task = (o: Partial<Task>): Task => ({
  ...base, id: "t", space_id: null, parent_task_id: null, item_type: "task", title: "x", notes: null, work_kind: "task", kind_source: "auto", status_id: null, category: "todo",
  priority: "P2", due_at: null, due_has_time: false, start_at: null, reminder_at: null, estimate_min: null, story_points: null, rank: "a",
  sprint_id: null, deliverable_id: null, phase_id: null, assignee_person_id: null, waiting_person_id: null, waiting_reason: null, chase_on: null,
  recurrence_rule: null, recurrence_spawned_id: null, tags: [], area: null, planned_for: null, focus_on: null, focus_rank: null, source_type: "pm",
  source_label: null, evidence: null, tm_recurrence: null, tm_matter_id: null, started_at: null, done_at: null, last_touched_at: "2026-12-14T00:00:00Z",
  reschedule_count: 0, custom: {}, block_start: null, block_min: null, routine_id: null, bet_id: null, key_result_id: null, ...o,
});
const link = (from: string, to: string, kind: "blocks" | "relates" = "blocks") => ({ from_id: from, to_id: to, kind, deleted_at: null });

describe("dependencies (FR-TSK-7)", () => {
  const links = [link("a", "b"), link("b", "c"), link("x", "c"), link("c", "a", "relates")];
  it("finds open blockers", () => {
    expect(blockersOf("c", links, () => true).sort()).toEqual(["b", "x"]);
    expect(blockersOf("c", links, (id) => id !== "x")).toEqual(["b"]);
  });
  it("reports what became unblocked", () => {
    const open = new Set(["c", "x"]);
    expect(newlyUnblocked("b", links, (id) => open.has(id))).toEqual([]);   // x still blocks c
    open.delete("x");
    expect(newlyUnblocked("b", links, (id) => open.has(id))).toEqual(["c"]);
  });
  it("refuses circles and ignores relates links", () => {
    expect(wouldCycle("c", "a", links)).toBe(true);
    expect(wouldCycle("a", "a", links)).toBe(true);
    expect(wouldCycle("a", "x", links)).toBe(false);
  });
});

describe("sprint ceremonies (FR-MTH-7, FR-MTH-10)", () => {
  const sprint = { ...base, id: "s", space_id: "p", name: "S1", goal: null, start_on: "2026-12-07", end_on: "2026-12-18", capacity_points: 10,
    status: "active", committed_points: 8, completed_points: null, closed_at: null, retro: null, retro_items: [], review_notes: null, kind: "sprint" } as Sprint;
  const tasks = [
    task({ id: "1", sprint_id: "s", story_points: 5, category: "done", done_at: "2026-12-09T06:00:00Z" }),
    task({ id: "2", sprint_id: "s", story_points: 3 }),
    task({ id: "3", sprint_id: "s", story_points: 5, created_at: "2026-12-10T06:00:00Z" }),
    task({ id: "4", sprint_id: "s" }),
  ];
  it("burnup shows added scope and done", () => {
    const b = burnup(sprint, tasks, "2026-12-11", "Asia/Kolkata");
    expect(b[0]).toEqual({ day: "2026-12-07", scope: 13, done: 0 });
    expect(b.find((x) => x.day === "2026-12-09")).toEqual({ day: "2026-12-09", scope: 8, done: 5 });
    expect(b.at(-1)).toEqual({ day: "2026-12-11", scope: 13, done: 5 });
  });
  it("planning load against capacity", () => {
    expect(planningLoad(sprint, tasks)).toEqual({ selected: 13, capacity: 10, over: 3, unpointed: 1 });
  });
  it("stand-up digest from the last working day", () => {
    expect(lastWorkingDay("2026-12-14")).toBe("2026-12-11"); // Monday -> Friday
    const ts = [task({ id: "d", title: "Shipped", category: "done" }), task({ id: "w", title: "Stuck", category: "waiting" }),
      task({ id: "g", title: "Going", category: "doing" }), task({ id: "old", title: "Old", category: "done" })];
    const hist = [
      { entity_type: "task", entity_id: "d", at: "2026-12-11T05:00:00Z", changes: { category: ["doing", "done"] } },
      { entity_type: "task", entity_id: "w", at: "2026-12-14T04:00:00Z", changes: { category: ["doing", "waiting"] } },
      { entity_type: "task", entity_id: "g", at: "2026-12-12T04:00:00Z", changes: { category: ["todo", "doing"], title: ["a", "b"] } },
      { entity_type: "task", entity_id: "old", at: "2026-12-01T04:00:00Z", changes: { category: ["doing", "done"] } },
    ];
    const d = standupDigest(ts, hist, "2026-12-14", "Asia/Kolkata");
    expect([d.done.map((t) => t.id), d.doing.map((t) => t.id), d.blocked.map((t) => t.id)]).toEqual([["d"], ["g"], ["w"]]);
    expect(digestText(d)).toContain("Blocked\n- Stuck");
  });
  it("compares a sprint with the one before", () => {
    const prev = { ...sprint, id: "p0", name: "S0", start_on: "2026-11-23", end_on: "2026-12-04" };
    expect(sprintPeriods([sprint, prev], "s")).toEqual({
      cur: { from: "2026-12-07", to: "2026-12-18", label: "S1" }, prev: { from: "2026-11-23", to: "2026-12-04", label: "S0" } });
  });
});

describe("weekly plan (FR-PRI-5)", () => {
  it("compares estimates with working hours and shows overage", () => {
    const ts = [
      task({ id: "a", planned_for: "2026-12-14", estimate_min: 400 }),
      task({ id: "b", due_at: "2026-12-14T12:00:00Z", estimate_min: 200 }),
      task({ id: "c", planned_for: "2026-12-19" }), // Saturday, no estimate
    ];
    const w = weekLoad("2026-12-14", ts, { start: "09:30", end: "18:30", days: [1, 2, 3, 4, 5] }, "Asia/Kolkata");
    expect(w.days[0]).toMatchObject({ day: "2026-12-14", available: 540, planned: 600, over: 60 });
    expect(w.days[5]).toMatchObject({ available: 0, planned: 30, over: 30 });
    expect(w.available).toBe(2700);
    expect(w.unestimated).toBe(1);
    expect(minutesLabel(90)).toBe("1h 30m");
  });
});

describe("space templates and nudges (FR-SPC-5, FR-CMT-6)", () => {
  it("dates items from the start date and links tasks to deliverables", () => {
    let n = 0;
    const ops = templateOps(SPACE_TEMPLATES[0], "sp", "2027-01-04", "Asia/Kolkata", () => "st", () => `id${++n}`);
    const prd = ops.find((o) => o.op === "create" && o.fields.name === "PRD")!;
    expect(prd.op === "create" && prd.fields.start_on).toBe("2027-01-04");
    const t = ops.find((o) => o.op === "create" && o.entity === "task")!;
    expect(t.op === "create" && t.fields).toMatchObject({ deliverable_id: "id1", status_id: "st", source_type: "template", due_has_time: false });
    const r = ops.find((o) => o.entity === "routine")!;
    expect(r.op === "create" && r.fields.next_on).toBe("2027-01-08");
    for (const o of ops) if (o.op === "create" && typeof o.fields.rank === "string") expect(o.fields.rank.endsWith("0")).toBe(false);
  });
  it("drafts friendly and firm nudges naming the item and date", () => {
    const c = { what: "the pricing sheet", due_at: "2026-12-10T18:29:00Z" };
    const f = nudgeDraft(c, { name: "Asha Rao" }, "friendly", "Asia/Kolkata", new Date("2026-12-15T00:00:00Z"));
    expect(f).toMatch(/^Hi Asha, .*the pricing sheet.*it was due 10 Dec 2026/);
    expect(nudgeDraft(c, null, "firm", "Asia/Kolkata", new Date("2026-12-01T00:00:00Z"))).toMatch(/is due 10 Dec 2026/);
  });
});

describe("period comparison and personal metrics (FR-RPT-10, FR-RPT-11)", () => {
  const cm = (o: Partial<Commitment>): Commitment => ({ ...base, id: "c", space_id: null, direction: "owe", person_id: null, what: "w", due_at: null,
    status: "open", priority: "P2", slip_count: 0, source_type: "manual", source_quote: null, source_ref: null, notes: null, chase_on: null,
    closed_at: null, nudged_at: null, ...o } as Commitment);
  const tasks = [
    task({ id: "d1", category: "done", done_at: "2026-12-10T06:00:00Z" }),
    task({ id: "d2", category: "done", done_at: "2026-12-03T06:00:00Z" }),
    task({ id: "o1", due_at: "2026-12-05T06:00:00Z" }),
    task({ id: "o2", due_at: "2026-12-12T06:00:00Z", category: "done", done_at: "2026-12-13T06:00:00Z" }),
  ];
  const commitments = [cm({ id: "k", status: "kept", closed_at: "2026-12-09T06:00:00Z", person_id: "p1", space_id: "s1" }),
    cm({ id: "b", status: "broken", closed_at: "2026-12-02T06:00:00Z" })];
  const changes = [{ id: "x1", commitment_id: "k", at: "2026-12-08T06:00:00Z" }, { id: "x2", commitment_id: "k", at: "2026-12-09T06:00:00Z" }];
  it("measures this week against last with the ids behind each number", () => {
    const m = compareMeasures({ tasks, commitments, changes }, { from: "2026-12-07", to: "2026-12-13", label: "" }, { from: "2026-11-30", to: "2026-12-06", label: "" }, "Asia/Kolkata");
    const by = Object.fromEntries(m.map((x) => [x.key, [x.current, x.previous]]));
    expect(by.completed).toEqual([["d1", "o2"], ["d2"]]);
    expect(by.overdue).toEqual([["o1"], ["o1"]]);
    expect(by.kept).toEqual([["k"], []]);
    expect(by.broken).toEqual([[], ["b"]]);
    expect(by.slips).toEqual([["k"], []]);
  });
  it("personal metrics over 4 weeks", () => {
    const pm = personalMetrics({ tasks, commitments, changes, people: [{ id: "p1", name: "Asha" }], spaces: [{ id: "s1", name: "Pay" }] }, 4, "2026-12-15", "Asia/Kolkata");
    expect(pm.weekly.map((w) => w.done)).toEqual([0, 1, 2, 0]);
    expect(pm.keptRate).toMatchObject({ kept: 1, closed: 2, rate: 50 });
    expect(pm.ageing[1].ids).toEqual(["o1"]);
    expect(pm.slipsByPerson).toEqual([{ name: "Asha", count: 2, ids: ["k"] }]);
    expect(pm.slipsByProject[0].name).toBe("Pay");
  });
});

describe("day agenda (FR-PLN-2)", () => {
  const ev = (id: string, s: string, e: string, allDay = false) => ({ ...base, id, source_id: "src", uid: id, title: id, starts_at: s, ends_at: e,
    all_day: allDay, location: null, attendees: [], prep_prompt: true, agreed_prompt: true }) as CalendarEvent;
  it("merges events and blocks and finds the free time in working hours", () => {
    const events = [ev("standup", "2026-12-15T04:30:00Z", "2026-12-15T04:45:00Z"), ev("holiday", "2026-12-14T18:30:00Z", "2026-12-15T18:30:00Z", true),
      ev("other-day", "2026-12-16T05:00:00Z", "2026-12-16T06:00:00Z")];
    const blocks = [task({ id: "b", title: "Write PRD", block_start: "2026-12-15T06:30:00Z", block_min: 90 })];
    const a = dayAgenda("2026-12-15", events, blocks, "Asia/Kolkata");
    expect(a.allDay.map((x) => x.id)).toEqual(["holiday"]);
    expect(a.timed.map((x) => x.id)).toEqual(["standup", "b"]);
    const free = freeSlots("2026-12-15", a.timed, { start: "09:30", end: "18:30", days: [1, 2, 3, 4, 5] }, "Asia/Kolkata", new Date("2026-12-15T00:00:00Z"));
    // 09:30-10:00 is before the 10:00 stand-up; then 10:15-12:00 and 13:30-18:30 IST
    expect(free.map((f) => f.minutes)).toEqual([30, 105, 300]);
  });
});

describe("custom fields (FR-SRC-3)", () => {
  const t = task({ custom: { f1: 5, f2: "2026-12-20", f3: "Web", f4: "Needs legal review" } });
  it("filters by kind", () => {
    expect(matchesField(t, { id: "f1", kind: "number" }, ">=3")).toBe(true);
    expect(matchesField(t, { id: "f1", kind: "number" }, "<=3")).toBe(false);
    expect(matchesField(t, { id: "f2", kind: "date" }, "<=2026-12-31")).toBe(true);
    expect(matchesField(t, { id: "f3", kind: "select" }, "Web")).toBe(true);
    expect(matchesField(t, { id: "f4", kind: "text" }, "legal")).toBe(true);
    expect(matchesField(t, { id: "f9", kind: "text" }, "(empty)")).toBe(true);
    expect(groupKey(t, { id: "f2", kind: "date" })).toBe("20 Dec 2026");
  });
  it("parses input safely", () => {
    expect(parseFieldInput({ kind: "number", options: [] }, "12.5")).toBe(12.5);
    expect(parseFieldInput({ kind: "number", options: [] }, "abc")).toBeNull();
    expect(parseFieldInput({ kind: "select", options: ["Web"] }, "App")).toBeNull();
    expect(parseFieldInput({ kind: "date", options: [] }, "2026-12-01")).toBe("2026-12-01");
  });
});
