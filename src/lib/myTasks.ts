import { addDays, todayIn, toZoned } from "./dates";
import { dayOf } from "./today";
import { listOf } from "./taskLists";
import { compareRank } from "./rank";
import type { Task } from "./types";

/**
 * Where one of your own open tasks shows on Tasks: the same sections, by the
 * same rules, as the TaskMind phone app (core/MyTasks.kt). Late and Today make
 * up the Today view; the rest make up Upcoming.
 */
export type Section = "late" | "today" | "tomorrow" | "week" | "later" | "nodate";

export const SECTION_LABEL: Record<Section, string> = {
  late: "Late", today: "Today", tomorrow: "Tomorrow", week: "This week", later: "Later", nodate: "No date",
};
export const TODAY_SECTIONS: Section[] = ["late", "today"];
export const UPCOMING_SECTIONS: Section[] = ["tomorrow", "week", "later", "nodate"];

/** [dueDay] and [plannedDay] are calendar days, "2026-12-31". */
export function sectionFor(dueDay: string | null, plannedDay: string | null, today: string): Section {
  const chosen = !!plannedDay && plannedDay <= today;
  if (dueDay && dueDay < today) return "late";
  if (chosen || dueDay === today) return "today";
  if (!dueDay) return "nodate";
  if (dueDay === addDays(today, 1)) return "tomorrow";
  if (dueDay <= addDays(today, 8)) return "week";
  return "later";
}

/** Yours to do and already said yes to. Null when the task belongs somewhere else. */
export function sectionOf(t: Task, tz: string, now = new Date()): Section | null {
  const list = listOf(t, tz, now);
  if (list !== "active" && list !== "later") return null;
  if (t.item_type === "epic") return null;
  const section = sectionFor(t.due_at ? toZoned(t.due_at, tz).date : null, dayOf(t), todayIn(tz, now));
  // set aside on purpose: never nags as undated, it waits under Later
  return list === "later" && section === "nodate" ? "later" : section;
}

const PRIORITY: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

/** Each section's tasks: Today in your own order, the rest soonest first. */
export function mySections(tasks: Task[], tz: string, now = new Date()): Record<Section, Task[]> {
  const out: Record<Section, Task[]> = { late: [], today: [], tomorrow: [], week: [], later: [], nodate: [] };
  for (const t of tasks) {
    const s = sectionOf(t, tz, now);
    if (s) out[s].push(t);
  }
  const soonest = (a: Task, b: Task) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999") || (PRIORITY[a.priority] ?? 2) - (PRIORITY[b.priority] ?? 2) || compareRank(a, b);
  for (const [key, list] of Object.entries(out)) {
    list.sort(key === "today" ? (a, b) => (a.focus_rank ?? "~").localeCompare(b.focus_rank ?? "~") || soonest(a, b) : soonest);
  }
  return out;
}

/** What others owe you: accepted tasks that are with somebody else. */
export function waitingTasks(tasks: Task[], tz: string): Task[] {
  return tasks.filter((t) => t.item_type !== "epic" && listOf(t, tz) === "waiting")
    .sort((a, b) => (a.chase_on ?? a.due_at ?? "9999").localeCompare(b.chase_on ?? b.due_at ?? "9999"));
}
