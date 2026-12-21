import { todayIn, toZoned } from "./dates";
import type { Task } from "./types";

/**
 * Every task is in exactly one list, worked out here and nowhere else, so a task
 * can never be in two places or stay in a list it was moved out of.
 *
 *  confirm  new from the phone, waiting for your yes: Today, Later or Drop
 *  waiting  with somebody else
 *  later    set aside on purpose; comes back when it is planned or falls due
 *  active   yours to do
 *  done     finished or dropped
 */
export type TaskListId = "confirm" | "active" | "waiting" | "later" | "done";

export const LIST_LABEL: Record<TaskListId, string> = {
  confirm: "To confirm", active: "Active", waiting: "Waiting", later: "Later", done: "Done",
};

type ListFields = Pick<Task, "category" | "due_at" | "focus_on"> & { planned_for?: string | null; tm_inbox?: boolean; later_at?: string | null; deleted_at?: string | null };

export function listOf(t: ListFields, tz: string, now = new Date()): TaskListId {
  if (t.deleted_at || t.category === "done" || t.category === "dropped") return "done";
  if (t.tm_inbox) return "confirm";
  if (t.category === "waiting") return "waiting";
  if (t.later_at) {
    const today = todayIn(tz, now);
    // planned for today, or due today or earlier: it has come back
    if (t.focus_on === today || t.planned_for === today) return "active";
    if (t.due_at && toZoned(t.due_at, tz).date <= today) return "active";
    return "later";
  }
  return "active";
}

/** Counts per list, for the tabs. */
export function countLists(tasks: ListFields[], tz: string, now = new Date()): Record<TaskListId, number> {
  const c: Record<TaskListId, number> = { confirm: 0, active: 0, waiting: 0, later: 0, done: 0 };
  for (const t of tasks) if (!t.deleted_at) c[listOf(t, tz, now)]++;
  return c;
}
