import { describe, expect, it } from "vitest";
import { scoreTask, scoreCommitment, suggest, type ScoreContext } from "@/lib/scoring";
import type { Commitment, Task } from "@/lib/types";

const now = new Date("2026-12-15T04:30:00Z");
const base = { owner: "u", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", deleted_at: null, row_version: 1 };
const task = (o: Partial<Task>): Task => ({
  ...base, id: "t", space_id: null, parent_task_id: null, item_type: "task", title: "x", notes: null, work_kind: "task", kind_source: "auto", status_id: null, category: "todo",
  priority: "P2", due_at: null, due_has_time: false, start_at: null, reminder_at: null, estimate_min: null, story_points: null, rank: "a",
  sprint_id: null, deliverable_id: null, phase_id: null, assignee_person_id: null, waiting_person_id: null, waiting_reason: null, chase_on: null,
  recurrence_rule: null, recurrence_spawned_id: null, tags: [], area: null, planned_for: null, focus_on: null, focus_rank: null, source_type: "pm",
  source_label: null, evidence: null, tm_recurrence: null, tm_matter_id: null, started_at: null, done_at: null, last_touched_at: "2026-12-14T00:00:00Z",
  reschedule_count: 0, custom: {}, block_start: null, block_min: null, routine_id: null, bet_id: null, key_result_id: null, ...o,
});
const ctx: ScoreContext = {
  now, tz: "Asia/Kolkata",
  spaces: [
    { id: "a", name: "A", kind: "project", status: "active", rank: "a1", archived_at: null, deleted_at: null },
    { id: "b", name: "B", kind: "project", status: "active", rank: "a2", archived_at: null, deleted_at: null },
    { id: "c", name: "C", kind: "project", status: "active", rank: "a3", archived_at: null, deleted_at: null },
    { id: "d", name: "D", kind: "project", status: "active", rank: "a4", archived_at: null, deleted_at: null },
  ],
  links: [{ from_id: "blocker", to_id: "other", kind: "blocks", deleted_at: null }],
  people: [{ id: "key", importance: "key" }],
  openIds: new Set(["other"]),
};

describe("Today scoring (SRS Scoring rules)", () => {
  it("overdue: +40 plus 2 a day, capped at +20 more", () => {
    expect(scoreTask(task({ due_at: "2026-12-12T18:29:00Z", priority: "P3" }), ctx).score).toBe(40 + 6);
    expect(scoreTask(task({ due_at: "2026-11-01T18:29:00Z", priority: "P3" }), ctx).score).toBe(60);
  });
  it("due today, due soon, priorities", () => {
    expect(scoreTask(task({ due_at: "2026-12-15T18:29:00Z", priority: "P0" }), ctx).score).toBe(30 + 30);
    expect(scoreTask(task({ due_at: "2026-12-18T18:29:00Z", priority: "P1" }), ctx).score).toBe(15 + 20);
    expect(scoreTask(task({ due_at: "2026-12-19T18:29:00Z", priority: "P2" }), ctx).score).toBe(8);
  });
  it("top-3 project, blocks others, key person, stale", () => {
    expect(scoreTask(task({ space_id: "a", priority: "P3" }), ctx).score).toBe(10);
    expect(scoreTask(task({ space_id: "d", priority: "P3" }), ctx).score).toBe(0);
    expect(scoreTask(task({ id: "blocker", priority: "P3" }), ctx).score).toBe(10);
    expect(scoreTask(task({ waiting_person_id: "key", priority: "P3" }), ctx).score).toBe(5);
    expect(scoreTask(task({ last_touched_at: "2026-11-01T00:00:00Z", priority: "P2" }), ctx).score).toBe(8 - 15);
  });
  it("reason names the two biggest signals", () => {
    const s = scoreTask(task({ due_at: "2026-12-13T18:29:00Z", priority: "P1", space_id: "a" }), ctx);
    expect(s.reason).toBe("Overdue 2 days, P1 priority");
  });
  it("commitments: slips count", () => {
    const c = { ...base, id: "c1", space_id: null, direction: "owe", person_id: "key", what: "deck", due_at: null, status: "open", priority: "P3",
      slip_count: 2, source_type: "manual", source_quote: null, source_ref: null, notes: null, chase_on: null, closed_at: null } as Commitment;
    expect(scoreCommitment(c, ctx).score).toBe(15);
  });
  it("suggests five, skipping Focus and closed items", () => {
    const tasks = Array.from({ length: 8 }, (_, i) => task({ id: `t${i}`, priority: "P1", due_at: `2026-12-1${i}T18:29:00Z` }));
    tasks.push(task({ id: "done", category: "done", priority: "P0" }));
    const out = suggest(tasks, [], ctx, new Set(["t0"]));
    expect(out).toHaveLength(5);
    expect(out.map((x) => x.item.id)).not.toContain("t0");
    expect(out.map((x) => x.item.id)).not.toContain("done");
    expect(out[0].item.id).toBe("t1");
  });
});

describe("editable weights (FR-PRI-4)", () => {
  it("multiplies, turns off and re-ranks", () => {
    const overdue = task({ id: "o", due_at: "2026-12-13T10:00:00Z", priority: "P3" });
    const urgent = task({ id: "p", priority: "P0" });
    const plain = suggest([overdue, urgent], [], ctx, new Set());
    expect(plain[0].item.id).toBe("o");
    const reweighed = suggest([overdue, urgent], [], { ...ctx, weights: { overdue: 0, priority: 2 } }, new Set());
    expect(reweighed.map((x) => x.item.id)).toEqual(["p"]);
    expect(reweighed[0].score).toBe(60);
  });
});
