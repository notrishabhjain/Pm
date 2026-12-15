import { addDays, daysBetween, startOfWeek, toZoned, DEFAULT_TZ } from "../dates";
import type { Commitment, CommitmentChange, Person, Space, Sprint, Task } from "../types";
import type { Period } from "./periods";

/**
 * Period comparison (FR-RPT-10) and personal metrics (FR-RPT-11). Every
 * number carries the ids behind it so the screen can open the rows.
 */

const inP = (iso: string | null | undefined, p: Period, tz: string) => {
  if (!iso) return false;
  const d = toZoned(iso, tz).date;
  return d >= p.from && d <= p.to;
};

export interface Measure { key: string; label: string; current: string[]; previous: string[]; kind: "task" | "commitment"; better: "up" | "down" }

export interface CompareInput {
  tasks: Task[];
  commitments: Commitment[];
  changes: Pick<CommitmentChange, "id" | "commitment_id" | "at">[];
}

/** Tasks open and overdue at the end of a period. */
function overdueAt(tasks: Task[], end: string, tz: string): Task[] {
  return tasks.filter((t) => !t.deleted_at && t.due_at && t.category !== "dropped"
    && toZoned(t.due_at, tz).date < end && toZoned(t.created_at, tz).date <= end
    && !(t.done_at && toZoned(t.done_at, tz).date <= end));
}

export function compareMeasures(input: CompareInput, cur: Period, prev: Period, tz = DEFAULT_TZ): Measure[] {
  const { tasks, commitments, changes } = input;
  const live = tasks.filter((t) => !t.deleted_at);
  const done = (p: Period) => live.filter((t) => t.category === "done" && inP(t.done_at, p, tz)).map((t) => t.id);
  const kept = (p: Period) => commitments.filter((c) => !c.deleted_at && c.status === "kept" && inP(c.closed_at, p, tz)).map((c) => c.id);
  const broken = (p: Period) => commitments.filter((c) => !c.deleted_at && c.status === "broken" && inP(c.closed_at, p, tz)).map((c) => c.id);
  const ids = new Set(commitments.map((c) => c.id));
  const slips = (p: Period) => [...new Set(changes.filter((x) => ids.has(x.commitment_id) && inP(x.at, p, tz)).map((x) => x.commitment_id))];
  return [
    { key: "completed", label: "Tasks completed", current: done(cur), previous: done(prev), kind: "task", better: "up" },
    { key: "overdue", label: "Overdue at period end", current: overdueAt(live, cur.to, tz).map((t) => t.id), previous: overdueAt(live, prev.to, tz).map((t) => t.id), kind: "task", better: "down" },
    { key: "kept", label: "Commitments kept", current: kept(cur), previous: kept(prev), kind: "commitment", better: "up" },
    { key: "broken", label: "Commitments broken", current: broken(cur), previous: broken(prev), kind: "commitment", better: "down" },
    { key: "slips", label: "Commitments that slipped", current: slips(cur), previous: slips(prev), kind: "commitment", better: "down" },
  ];
}

/** Sprint against the sprint before it in the same project. */
export function sprintPeriods(sprints: Sprint[], sprintId: string): { cur: Period; prev: Period } | null {
  const s = sprints.find((x) => x.id === sprintId);
  if (!s?.start_on || !s.end_on) return null;
  const before = sprints
    .filter((x) => x.space_id === s.space_id && !x.deleted_at && x.end_on && x.start_on && x.end_on < s.start_on!)
    .sort((a, b) => b.end_on!.localeCompare(a.end_on!))[0];
  const len = daysBetween(s.start_on, s.end_on);
  const prev = before ? { from: before.start_on!, to: before.end_on!, label: before.name } : { from: addDays(s.start_on, -len - 1), to: addDays(s.start_on, -1), label: "Before" };
  return { cur: { from: s.start_on, to: s.end_on, label: s.name }, prev };
}

// ---------------------------------------------------------------------------
// FR-RPT-11 personal metrics
// ---------------------------------------------------------------------------

export interface PersonalMetrics {
  weekly: { week: string; done: number; ids: string[] }[];
  keptRate: { kept: number; closed: number; rate: number | null; ids: string[] };
  ageing: { bucket: string; ids: string[] }[];
  slipsByPerson: { name: string; count: number; ids: string[] }[];
  slipsByProject: { name: string; count: number; ids: string[] }[];
}

export function personalMetrics(
  input: CompareInput & { people: Pick<Person, "id" | "name">[]; spaces: Pick<Space, "id" | "name">[] },
  weeks: number, today: string, tz = DEFAULT_TZ, weekStart = 1,
): PersonalMetrics {
  const from = addDays(startOfWeek(today, weekStart), -7 * (weeks - 1));
  const tasks = input.tasks.filter((t) => !t.deleted_at);
  const weekly: PersonalMetrics["weekly"] = [];
  for (let i = 0; i < weeks; i++) {
    const ws = addDays(from, 7 * i);
    const we = addDays(ws, 6);
    const ids = tasks.filter((t) => t.category === "done" && t.done_at && toZoned(t.done_at, tz).date >= ws && toZoned(t.done_at, tz).date <= we).map((t) => t.id);
    weekly.push({ week: ws, done: ids.length, ids });
  }

  const closed = input.commitments.filter((c) => !c.deleted_at && c.direction === "owe" && (c.status === "kept" || c.status === "broken")
    && c.closed_at && toZoned(c.closed_at, tz).date >= from);
  const keptIds = closed.filter((c) => c.status === "kept").map((c) => c.id);
  const keptRate = { kept: keptIds.length, closed: closed.length, rate: closed.length ? Math.round((keptIds.length / closed.length) * 100) : null, ids: closed.map((c) => c.id) };

  const buckets: [string, number, number][] = [["1-7 days", 1, 7], ["8-30 days", 8, 30], ["31-90 days", 31, 90], ["Over 90 days", 91, Infinity]];
  const overdue = tasks.filter((t) => t.due_at && t.category !== "done" && t.category !== "dropped" && toZoned(t.due_at, tz).date < today);
  const ageing = buckets.map(([bucket, lo, hi]) => ({
    bucket,
    ids: overdue.filter((t) => { const d = daysBetween(toZoned(t.due_at!, tz).date, today); return d >= lo && d <= hi; }).map((t) => t.id),
  }));

  const byId = new Map(input.commitments.map((c) => [c.id, c]));
  const slips = input.changes.filter((x) => toZoned(x.at, tz).date >= from && byId.has(x.commitment_id));
  const group = (key: (c: Commitment) => string | null, name: (k: string) => string) => {
    const m = new Map<string, string[]>();
    for (const x of slips) {
      const k = key(byId.get(x.commitment_id)!) ?? "";
      m.set(k, [...(m.get(k) ?? []), x.commitment_id]);
    }
    return [...m].map(([k, ids]) => ({ name: name(k), count: ids.length, ids: [...new Set(ids)] })).sort((a, b) => b.count - a.count);
  };
  const personName = (id: string) => input.people.find((p) => p.id === id)?.name ?? "No one";
  const spaceName = (id: string) => input.spaces.find((s) => s.id === id)?.name ?? "No project";
  return {
    weekly, keptRate, ageing,
    slipsByPerson: group((c) => c.person_id, personName),
    slipsByProject: group((c) => c.space_id, spaceName),
  };
}
