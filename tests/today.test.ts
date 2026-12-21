import { describe, expect, it } from "vitest";
import { carriedOver, dayOf, dayOrder, dueNow, onDay, planFields, UNPLAN } from "../src/lib/today";
import { listOf } from "../src/lib/taskLists";
import type { Task } from "../src/lib/types";

const T = "2026-12-22";
const task = (p: Partial<Task>): Task => ({
  id: Math.random().toString(36).slice(2), title: "x", category: "todo", priority: "P2", item_type: "task",
  planned_for: null, focus_on: null, focus_rank: null, due_at: null, deleted_at: null, tm_inbox: false, ...p,
} as Task);

describe("your day, shared with the phone", () => {
  it("a task the phone planned for today is on the day here", () => {
    expect(onDay(task({ planned_for: T }), T)).toBe(true);
    expect(listOf(task({ planned_for: T, later_at: "2026-12-01T00:00:00Z" }), "Asia/Kolkata", new Date("2026-12-22T06:00:00Z"))).toBe("active");
  });
  it("PM's own Focus mark still counts", () => {
    expect(onDay(task({ focus_on: T }), T)).toBe(true);
  });
  it("the later mark wins when the two disagree", () => {
    expect(dayOf({ planned_for: "2026-12-23", focus_on: T })).toBe("2026-12-23");
    expect(onDay(task({ planned_for: "2026-12-23", focus_on: T }), T)).toBe(false);
  });
  it("done, dropped, deleted and undecided tasks are not on the day", () => {
    for (const p of [{ category: "done" }, { category: "dropped" }, { deleted_at: "x" }, { tm_inbox: true }] as Partial<Task>[]) {
      expect(onDay(task({ planned_for: T, ...p }), T)).toBe(false);
    }
  });
  it("an earlier day still open is carried over, not on today", () => {
    const t = task({ planned_for: "2026-12-20" });
    expect(carriedOver(t, T)).toBe(true);
    expect(onDay(t, T)).toBe(false);
  });
  it("planning sets both marks so the phone follows; unplanning clears both", () => {
    const f = planFields(T, null);
    expect(f.planned_for).toBe(T);
    expect(f.focus_on).toBe(T);
    expect(f.tm_inbox).toBe(false);
    expect(UNPLAN).toEqual({ planned_for: null, focus_on: null, focus_rank: null });
  });
  it("your own order first, then the phone's picks by due date", () => {
    const a = task({ title: "a", focus_rank: "m" }), b = task({ title: "b", due_at: "2026-12-22T05:00:00Z" }), c = task({ title: "c", due_at: "2026-12-22T09:00:00Z" });
    expect([c, b, a].sort(dayOrder).map((t) => t.title)).toEqual(["a", "b", "c"]);
  });
  it("due today or late and not planned is suggested", () => {
    expect(dueNow(task({ due_at: "2026-12-21T05:00:00Z" }), T, "Asia/Kolkata")).toBe(true);
    expect(dueNow(task({ due_at: "2026-12-21T05:00:00Z", planned_for: T }), T, "Asia/Kolkata")).toBe(false);
    expect(dueNow(task({ due_at: "2026-12-25T05:00:00Z" }), T, "Asia/Kolkata")).toBe(false);
  });
});
