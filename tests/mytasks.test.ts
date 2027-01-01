import { describe, expect, it } from "vitest";
import { mySections, sectionFor, waitingTasks } from "@/lib/myTasks";
import type { Task } from "@/lib/types";

const today = "2026-12-15";
const now = new Date("2026-12-15T10:00:00+05:30");
const task = (id: string, over: Partial<Task> = {}) => ({
  id, title: id, category: "todo", item_type: "task", priority: "P2", due_at: null, due_has_time: false,
  planned_for: null, focus_on: null, focus_rank: null, later_at: null, tm_inbox: false, deleted_at: null, chase_on: null, rank: "m", created_at: "2026-12-01T00:00:00Z", ...over,
}) as unknown as Task;

describe("my tasks, the same sections as the phone", () => {
  it("sorts by due and planned day", () => {
    expect(sectionFor("2026-12-14", null, today)).toBe("late");
    expect(sectionFor(today, null, today)).toBe("today");
    expect(sectionFor(null, "2026-12-12", today)).toBe("today");
    expect(sectionFor("2026-12-16", null, today)).toBe("tomorrow");
    expect(sectionFor("2026-12-23", null, today)).toBe("week");
    expect(sectionFor("2026-12-30", null, today)).toBe("later");
    expect(sectionFor(null, "2026-12-16", today)).toBe("nodate");
  });

  it("keeps unconfirmed and waiting tasks off Tasks, each task in one place", () => {
    const all = [
      task("new", { tm_inbox: true }),
      task("theirs", { category: "waiting" }),
      task("done", { category: "done" }),
      task("mine", { due_at: "2026-12-15T12:00:00+05:30" }),
      task("aside", { later_at: "2026-12-10T00:00:00Z" }),
    ];
    const s = mySections(all, "Asia/Kolkata", now);
    expect(Object.values(s).flat().map((t) => t.id)).toEqual(["mine", "aside"]);
    expect(s.later.map((t) => t.id)).toEqual(["aside"]);
    expect(waitingTasks(all, "Asia/Kolkata").map((t) => t.id)).toEqual(["theirs"]);
  });
});
