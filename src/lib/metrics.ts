import { addDays, daysBetween, startOfWeek, toZoned, DEFAULT_TZ } from "./dates";
import type { Commitment, Sprint, SprintSnapshot, Task } from "./types";

/** Sprint and flow metrics (FR-MTH-7, FR-MTH-8). */

export interface BurnPoint { day: string; remaining: number; done: number; ideal: number }

export function burndown(sprint: Sprint, snapshots: SprintSnapshot[], tasks: Task[], today: string): BurnPoint[] {
  if (!sprint.start_on || !sprint.end_on) return [];
  const total = tasks.filter((t) => !t.deleted_at && t.sprint_id === sprint.id && t.category !== "dropped").reduce((s, t) => s + Number(t.story_points ?? 0), 0);
  const committed = Number(sprint.committed_points ?? total);
  const len = Math.max(1, daysBetween(sprint.start_on, sprint.end_on));
  const byDay = new Map(snapshots.filter((s) => s.sprint_id === sprint.id).map((s) => [s.day, s]));
  const out: BurnPoint[] = [];
  for (let i = 0; i <= len; i++) {
    const day = addDays(sprint.start_on, i);
    if (day > today) break;
    const snap = byDay.get(day);
    let remaining: number;
    let done: number;
    if (day === today || !snap) {
      // today is computed live
      done = tasks.filter((t) => !t.deleted_at && t.sprint_id === sprint.id && t.category === "done" && t.done_at && toZoned(t.done_at).date <= day).reduce((s, t) => s + Number(t.story_points ?? 0), 0);
      remaining = Math.max(0, total - done);
    } else {
      remaining = Number(snap.remaining_points);
      done = Number(snap.done_points);
    }
    out.push({ day, remaining, done, ideal: Math.max(0, committed - (committed * i) / len) });
  }
  return out;
}

export function velocity(sprints: Sprint[]): { name: string; committed: number; completed: number }[] {
  return sprints
    .filter((s) => s.status === "closed" && !s.deleted_at)
    .sort((a, b) => (a.end_on ?? "").localeCompare(b.end_on ?? ""))
    .map((s) => ({ name: s.name, committed: Number(s.committed_points ?? 0), completed: Number(s.completed_points ?? 0) }));
}

/** Default capacity: average completed points of the last three closed sprints. */
export function defaultCapacity(sprints: Sprint[]): number | null {
  const v = velocity(sprints).slice(-3);
  if (!v.length) return null;
  return Math.round(v.reduce((s, x) => s + x.completed, 0) / v.length);
}

const hours = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 3600000;

export function cycleTimes(tasks: Task[]): { id: string; title: string; cycleDays: number; leadDays: number; doneOn: string }[] {
  return tasks
    .filter((t) => !t.deleted_at && t.category === "done" && t.done_at)
    .map((t) => ({
      id: t.id,
      title: t.title,
      cycleDays: t.started_at ? Math.max(0, hours(t.started_at, t.done_at!) / 24) : 0,
      leadDays: Math.max(0, hours(t.created_at, t.done_at!) / 24),
      doneOn: toZoned(t.done_at!).date,
    }));
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx];
}

export function weeklyThroughput(tasks: Task[], weeks: number, today: string, weekStart = 1, tz = DEFAULT_TZ): { week: string; done: number }[] {
  const start = addDays(startOfWeek(today, weekStart), -7 * (weeks - 1));
  const out = Array.from({ length: weeks }, (_, i) => ({ week: addDays(start, 7 * i), done: 0 }));
  for (const t of tasks) {
    if (t.deleted_at || t.category !== "done" || !t.done_at) continue;
    const d = toZoned(t.done_at, tz).date;
    const i = Math.floor(daysBetween(start, d) / 7);
    if (i >= 0 && i < weeks) out[i].done++;
  }
  return out;
}

/** Cumulative flow: per day, how many items sat in each category. */
export function cumulativeFlow(tasks: Task[], from: string, to: string, tz = DEFAULT_TZ): { day: string; todo: number; doing: number; waiting: number; done: number }[] {
  const out = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    let todo = 0, doing = 0, waiting = 0, done = 0;
    for (const t of tasks) {
      if (t.deleted_at && toZoned(t.deleted_at, tz).date <= day) continue;
      if (toZoned(t.created_at, tz).date > day) continue;
      if (t.done_at && toZoned(t.done_at, tz).date <= day && t.category === "done") done++;
      else if (t.started_at && toZoned(t.started_at, tz).date <= day) {
        if (t.category === "waiting") waiting++;
        else doing++;
      } else if (t.category !== "dropped") todo++;
    }
    out.push({ day, todo, doing, waiting, done });
  }
  return out;
}

export function wipAge(tasks: Task[], now: Date = new Date()): { id: string; title: string; days: number }[] {
  return tasks
    .filter((t) => !t.deleted_at && (t.category === "doing" || t.category === "waiting") && t.started_at)
    .map((t) => ({ id: t.id, title: t.title, days: Math.floor(hours(t.started_at!, now.toISOString()) / 24) }))
    .sort((a, b) => b.days - a.days);
}

/**
 * FR-CMT-7: a person's record on promises made to you over the last `days`.
 * Kept on time, kept late (closed after the due date) and broken. Shown only
 * once enough have closed for the numbers to mean something.
 */
export function personRecord(commitments: Commitment[], personId: string, now = new Date(), days = 90) {
  const since = now.getTime() - days * 86_400_000;
  const closed = commitments.filter((c) => c.person_id === personId && c.direction === "owed" && !c.deleted_at
    && (c.status === "kept" || c.status === "broken") && c.closed_at && Date.parse(c.closed_at) >= since);
  const late = closed.filter((c) => c.status === "kept" && c.due_at && Date.parse(c.closed_at!) > Date.parse(c.due_at));
  const onTime = closed.filter((c) => c.status === "kept" && !late.includes(c));
  const broken = closed.filter((c) => c.status === "broken");
  return { closed: closed.length, onTime, late, broken, enough: closed.length >= 5 };
}
