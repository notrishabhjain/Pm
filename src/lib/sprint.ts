import { addDays, daysBetween, toZoned, weekdayOf, DEFAULT_TZ } from "./dates";
import type { Category, HistoryRow, Sprint, Task } from "./types";

/** Sprint ceremonies and extra charts (FR-MTH-7, FR-MTH-10). */

export interface BurnupPoint { day: string; scope: number; done: number }

/**
 * Burnup: total scope and completed points per day. Scope counts the sprint's
 * current items that existed on that day, so added work shows as a rising line.
 */
export function burnup(sprint: Sprint, tasks: Task[], today: string, tz = DEFAULT_TZ): BurnupPoint[] {
  if (!sprint.start_on || !sprint.end_on) return [];
  const items = tasks.filter((t) => !t.deleted_at && t.sprint_id === sprint.id && t.category !== "dropped");
  const len = Math.max(1, daysBetween(sprint.start_on, sprint.end_on));
  const out: BurnupPoint[] = [];
  for (let i = 0; i <= len; i++) {
    const day = addDays(sprint.start_on, i);
    if (day > today) break;
    const scope = items.filter((t) => toZoned(t.created_at, tz).date <= day || day === sprint.start_on)
      .reduce((s, t) => s + Number(t.story_points ?? 0), 0);
    const done = items.filter((t) => t.category === "done" && t.done_at && toZoned(t.done_at, tz).date <= day)
      .reduce((s, t) => s + Number(t.story_points ?? 0), 0);
    out.push({ day, scope, done });
  }
  return out;
}

/** Sprint planning: what is selected against capacity. */
export function planningLoad(sprint: Sprint, tasks: Task[]): { selected: number; capacity: number | null; over: number; unpointed: number } {
  const items = tasks.filter((t) => !t.deleted_at && t.sprint_id === sprint.id && t.category !== "dropped");
  const selected = items.reduce((s, t) => s + Number(t.story_points ?? 0), 0);
  const capacity = sprint.capacity_points == null ? null : Number(sprint.capacity_points);
  return {
    selected,
    capacity,
    over: capacity == null ? 0 : Math.max(0, selected - capacity),
    unpointed: items.filter((t) => t.story_points == null && t.item_type !== "epic").length,
  };
}

/** The last working day before `today` (working days are 0=Sun..6=Sat). */
export function lastWorkingDay(today: string, workingDays: number[] = [1, 2, 3, 4, 5]): string {
  const days = workingDays.length ? workingDays : [1, 2, 3, 4, 5];
  let d = addDays(today, -1);
  for (let i = 0; i < 7 && !days.includes(weekdayOf(d)); i++) d = addDays(d, -1);
  return d;
}

export interface Digest { done: Task[]; doing: Task[]; blocked: Task[]; since: string }

/**
 * Daily stand-up digest: items whose status moved into done, doing or waiting
 * since the start of the last working day, from item history.
 */
export function standupDigest(
  tasks: Task[], history: Pick<HistoryRow, "entity_type" | "entity_id" | "at" | "changes">[],
  today: string, tz = DEFAULT_TZ, workingDays?: number[],
): Digest {
  const since = lastWorkingDay(today, workingDays);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const latest = new Map<string, Category>();
  for (const h of [...history].sort((a, b) => a.at.localeCompare(b.at))) {
    if (h.entity_type !== "task" || toZoned(h.at, tz).date < since) continue;
    const ch = (h.changes as Record<string, unknown>)?.category;
    const to = Array.isArray(ch) ? (ch[1] as Category) : undefined;
    if (to) latest.set(h.entity_id, to);
  }
  const pick = (cat: Category) => [...latest].filter(([id, c]) => c === cat && byId.get(id)?.category === cat).map(([id]) => byId.get(id)!);
  return { done: pick("done"), doing: pick("doing"), blocked: pick("waiting"), since };
}

export function digestText(d: Digest): string {
  const list = (ts: Task[]) => (ts.length ? ts.map((t) => `- ${t.title}`).join("\n") : "- nothing");
  return `Since ${d.since}\n\nDone\n${list(d.done)}\n\nDoing\n${list(d.doing)}\n\nBlocked\n${list(d.blocked)}`;
}
