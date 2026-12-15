import { describe, expect, it } from "vitest";
import { buildReport, TEMPLATES, type ReportData } from "@/lib/report/build";
import { resolvePeriod, previousPeriod } from "@/lib/report/periods";
import { toMarkdown, toCsvFiles, csvEscape } from "@/lib/report/render";

const now = new Date("2026-12-15T04:30:00Z");
const base = { owner: "u", updated_at: "2026-12-10T00:00:00Z", deleted_at: null, row_version: 1 };
const t = (id: string, o: Record<string, unknown>) => ({
  ...base, id, created_at: "2026-12-08T04:00:00Z", space_id: "p", parent_task_id: null, item_type: "task", title: id, notes: null,
  status_id: null, category: "todo", priority: "P2", due_at: null, due_has_time: false, story_points: null, sprint_id: null,
  deliverable_id: null, assignee_person_id: null, waiting_person_id: null, waiting_reason: null, done_at: null, ...o,
});
const data = {
  spaces: [{ ...base, id: "p", name: "Payments", kind: "project", created_at: base.updated_at }, { ...base, id: "h", name: "Home", kind: "personal", created_at: base.updated_at }],
  statuses: [], people: [{ ...base, id: "a", name: "Asha" }],
  tasks: [
    t("done-in", { category: "done", done_at: "2026-12-09T06:00:00Z", due_at: "2026-12-10T18:29:00Z", story_points: 3 }),
    t("done-before", { category: "done", done_at: "2026-11-20T06:00:00Z" }),
    t("late", { due_at: "2026-12-10T18:29:00Z", priority: "P1" }),
    t("soon", { due_at: "2026-12-20T18:29:00Z", category: "doing" }),
    t("home-task", { space_id: "h", category: "done", done_at: "2026-12-09T06:00:00Z" }),
  ],
  commitments: [{ ...base, id: "c", created_at: "2026-12-01T00:00:00Z", space_id: "p", direction: "owe", person_id: "a", what: "Send deck", due_at: null, status: "kept", slip_count: 1, closed_at: "2026-12-09T00:00:00Z" }],
  deliverables: [], sprints: [], risks: [], decisions: [],
  updates: [{ ...base, id: "u", created_at: base.updated_at, space_id: "p", week_of: "2026-12-07", health: "amber", summary: "API late", next_steps: "Escalate", blockers: null, asks: null }],
} as unknown as ReportData;

describe("periods", () => {
  it("resolves presets in IST", () => {
    expect(resolvePeriod("last_week", { now })).toMatchObject({ from: "2026-12-07", to: "2026-12-13" });
    expect(resolvePeriod("this_month", { now })).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    expect(resolvePeriod("last_quarter", { now })).toMatchObject({ from: "2026-07-01", to: "2026-09-30" });
    expect(previousPeriod({ from: "2026-12-07", to: "2026-12-13", label: "" })).toMatchObject({ from: "2026-11-30", to: "2026-12-06" });
  });
});

describe("report builder (FR-RPT-1..4)", () => {
  const period = resolvePeriod("last_week", { now });
  it("project status for one project", () => {
    const r = buildReport(data, { scope: { kind: "project", ids: ["p"] }, period, sections: TEMPLATES.project_status.sections, now });
    const summary = r.sections.find((s) => s.id === "summary")!;
    expect(summary.stats!.find((s) => s.label === "Completed")!.value).toBe(1);
    expect(summary.stats!.find((s) => s.label === "Overdue now")!.value).toBe(1);
    expect(summary.stats!.find((s) => s.label === "On time")!.value).toBe("100%");
    expect(summary.stats!.find((s) => s.label === "Commitments kept")!.value).toBe(1);
    expect(r.sections.find((s) => s.id === "completed")!.rows!.map((x) => x[0])).toEqual(["done-in"]);
    expect(r.sections.find((s) => s.id === "upcoming")!.rows!.map((x) => x[0])).toEqual(["soon"]);
    expect(r.sections.find((s) => s.id === "updates")!.text).toContain("AMBER");
  });
  it("my tasks spans every space and compares periods", () => {
    const r = buildReport(data, { scope: { kind: "my_tasks", ids: [] }, period, sections: TEMPLATES.my_tasks.sections, now });
    expect(r.sections.find((s) => s.id === "completed")!.rows).toHaveLength(2);
    const cmp = r.sections.find((s) => s.id === "compare")!;
    expect(cmp.rows![0]).toEqual(["Completed", 2, 0, "+2"]);
  });
  it("renders markdown and one CSV per section", () => {
    const r = buildReport(data, { scope: { kind: "project", ids: ["p"] }, period, sections: ["summary", "completed", "narrative"], now, narrative: "All good." });
    const md = toMarkdown(r);
    expect(md).toContain("## Completed work");
    expect(md).toContain("| done-in | Payments |");
    expect(md).toContain("All good.");
    const files = toCsvFiles(r);
    expect(files.map((f) => f.name)).toEqual(["01-summary-counts.csv", "02-completed-work.csv", "03-narrative-ai.csv"]);
    expect(files[1].content.split("\r\n")[0]).toBe("Task,Space,Done,Priority,Points");
  });
  it("CSV escapes quotes and formula injection", () => {
    expect(csvEscape('a "b", c')).toBe('"a ""b"", c"');
    expect(csvEscape("=SUM(A1)")).toBe("'=SUM(A1)");
  });
});
