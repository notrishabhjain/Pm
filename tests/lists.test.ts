import { describe, expect, it } from "vitest";
import { countLists, listOf } from "../src/lib/taskLists";
import { filterTasks } from "../src/lib/taskFilter";
import type { Task } from "../src/lib/types";

const TZ = "Asia/Kolkata";
const NOW = new Date("2026-12-16T06:00:00Z"); // 11:30 on 16 Dec in India
const t = (over: Partial<Task> = {}): Task => ({ id: "t", title: "x", category: "todo", priority: "P2", due_at: null, due_has_time: false, focus_on: null, tags: [], deleted_at: null, ...over } as unknown as Task);

describe("which list a task is in", () => {
  it("is exactly one, in a fixed order", () => {
    expect(listOf(t(), TZ, NOW)).toBe("active");
    expect(listOf(t({ category: "doing" }), TZ, NOW)).toBe("active");
    expect(listOf(t({ category: "waiting" }), TZ, NOW)).toBe("waiting");
    expect(listOf(t({ category: "done" }), TZ, NOW)).toBe("done");
    expect(listOf(t({ category: "dropped" }), TZ, NOW)).toBe("done");
    expect(listOf(t({ deleted_at: "2026-12-01T00:00:00Z" }), TZ, NOW)).toBe("done");
    expect(listOf(t({ tm_inbox: true }), TZ, NOW)).toBe("confirm");
    // not decided beats waiting and later: it must be decided first
    expect(listOf(t({ tm_inbox: true, category: "waiting", later_at: "2026-12-10T00:00:00Z" }), TZ, NOW)).toBe("confirm");
    // done beats everything
    expect(listOf(t({ tm_inbox: true, category: "done" }), TZ, NOW)).toBe("done");
  });
  it("later is later until planned or due", () => {
    const later = { later_at: "2026-12-10T00:00:00Z" };
    expect(listOf(t(later), TZ, NOW)).toBe("later");
    expect(listOf(t({ ...later, due_at: "2026-12-30T18:29:00Z" }), TZ, NOW)).toBe("later");
    expect(listOf(t({ ...later, due_at: "2026-12-16T12:00:00Z" }), TZ, NOW)).toBe("active");  // due today
    expect(listOf(t({ ...later, due_at: "2026-12-12T12:00:00Z" }), TZ, NOW)).toBe("active");  // overdue
    expect(listOf(t({ ...later, focus_on: "2026-12-16" }), TZ, NOW)).toBe("active");           // planned for today
    expect(listOf(t({ ...later, focus_on: "2026-12-20" }), TZ, NOW)).toBe("later");
    expect(listOf(t({ ...later, category: "waiting" }), TZ, NOW)).toBe("waiting");
  });
  it("counts each task once", () => {
    const tasks = [t(), t({ category: "waiting" }), t({ later_at: "2026-12-10T00:00:00Z" }), t({ tm_inbox: true }), t({ category: "done" }), t({ deleted_at: "2026-12-01T00:00:00Z" })];
    expect(countLists(tasks, TZ, NOW)).toEqual({ confirm: 1, active: 1, waiting: 1, later: 1, done: 1 });
  });
  it("the list filter shows one list only", () => {
    const tasks = [t({ id: "a" }), t({ id: "w", category: "waiting" }), t({ id: "l", later_at: "2026-12-10T00:00:00Z" }), t({ id: "c", tm_inbox: true })];
    const ids = (list: "active" | "waiting" | "later" | "confirm") => filterTasks(tasks, { list }, TZ, [], [], NOW).map((x) => x.id);
    expect(ids("active")).toEqual(["a"]);
    expect(ids("waiting")).toEqual(["w"]);
    expect(ids("later")).toEqual(["l"]);
    expect(ids("confirm")).toEqual(["c"]);
  });
});
