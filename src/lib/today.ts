import { rankBetween } from "./rank";
import { toZoned } from "./dates";
import type { Task } from "./types";

/**
 * "Your day", the same on the phone and here.
 *
 * TaskMind marks a task for a day with planned_for, which syncs both ways.
 * PM used to keep its own Focus (focus_on), which never left PM, so a task
 * planned on the phone never showed on PM's Today and the other way round.
 * Now either mark puts a task on the day, and planning here sets both:
 * planned_for for the phone, focus_on (with its rank) for the order here.
 */

type DayFields = Pick<Task, "planned_for" | "focus_on" | "category" | "deleted_at" | "item_type"> & { tm_inbox?: boolean };

const open = (t: DayFields) => !t.deleted_at && t.category !== "done" && t.category !== "dropped" && t.item_type !== "epic";

/** The day a task is planned for, by either app; null when it is not planned. */
export function dayOf(t: Pick<Task, "planned_for" | "focus_on">): string | null {
  const a = t.planned_for, b = t.focus_on;
  if (a && b) return a > b ? a : b; // the later mark is the current plan
  return a ?? b ?? null;
}

/** On today's list: open and planned for today. */
export function onDay(t: DayFields, today: string): boolean {
  return open(t) && !t.tm_inbox && dayOf(t) === today;
}

/** Planned for an earlier day and still open: offered to move to today, as on the phone. */
export function carriedOver(t: DayFields, today: string): boolean {
  const d = dayOf(t);
  return open(t) && !t.tm_inbox && !!d && d < today;
}

/** The order of the day: your own order first, then what is due soonest, then priority. */
export function dayOrder(a: Task, b: Task): number {
  const ra = a.focus_rank ?? null, rb = b.focus_rank ?? null;
  if (ra && rb && ra !== rb) return ra < rb ? -1 : 1;
  if (ra && !rb) return -1;
  if (!ra && rb) return 1;
  const da = a.due_at ?? "9999", db = b.due_at ?? "9999";
  if (da !== db) return da < db ? -1 : 1;
  return a.priority < b.priority ? -1 : a.priority > b.priority ? 1 : 0;
}

/** Fields that put a task on [day], after [afterRank] in the order. Both marks, so the phone follows. */
export function planFields(day: string, afterRank: string | null, beforeRank: string | null = null): Partial<Task> {
  return { planned_for: day, focus_on: day, focus_rank: rankBetween(afterRank, beforeRank), tm_inbox: false };
}

/** Fields that take a task off its day (it stays on the list). */
export const UNPLAN: Partial<Task> = { planned_for: null, focus_on: null, focus_rank: null };

/** Not planned, but due today or late: what the day should probably hold. */
export function dueNow(t: DayFields & Pick<Task, "due_at">, today: string, tz: string): boolean {
  return open(t) && !t.tm_inbox && !dayOf(t) && !!t.due_at && toZoned(t.due_at, tz).date <= today;
}
