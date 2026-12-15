import { addDays, toZoned, weekdayOf, DEFAULT_TZ } from "./dates";
import type { Profile, Task } from "./types";

/** Weekly plan (FR-PRI-5): estimated minutes against available hours. */

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

export interface DayLoad { day: string; available: number; planned: number; over: number; tasks: Task[] }

/** The day a task is planned for: its planned date, else its due date. */
export function plannedDay(t: Pick<Task, "planned_for" | "due_at">, tz = DEFAULT_TZ): string | null {
  return t.planned_for ?? (t.due_at ? toZoned(t.due_at, tz).date : null);
}

export function weekLoad(
  weekStart: string, tasks: Task[], hours: Profile["working_hours"] | undefined, tz = DEFAULT_TZ, fallbackMin = 30,
): { days: DayLoad[]; available: number; planned: number; over: number; unestimated: number } {
  const wh = hours ?? { start: "09:30", end: "18:30", days: [1, 2, 3, 4, 5] };
  const perDay = Math.max(0, toMin(wh.end) - toMin(wh.start));
  const open = tasks.filter((t) => !t.deleted_at && t.category !== "done" && t.category !== "dropped");
  const days: DayLoad[] = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(weekStart, i);
    const mine = open.filter((t) => plannedDay(t, tz) === day);
    const available = wh.days.includes(weekdayOf(day)) ? perDay : 0;
    const planned = mine.reduce((s, t) => s + (t.estimate_min ?? fallbackMin), 0);
    days.push({ day, available, planned, over: Math.max(0, planned - available), tasks: mine });
  }
  const weekTasks = days.flatMap((d) => d.tasks);
  const available = days.reduce((s, d) => s + d.available, 0);
  const planned = days.reduce((s, d) => s + d.planned, 0);
  return { days, available, planned, over: Math.max(0, planned - available), unestimated: weekTasks.filter((t) => t.estimate_min == null).length };
}

export function minutesLabel(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}
