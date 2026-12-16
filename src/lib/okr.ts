import { daysBetween } from "./dates";
import type { KeyResult, Objective, Task } from "./types";

/**
 * OKRs (FR-MTH-11). A key result measures its linked tasks (done out of all
 * not dropped) or a number moving from a start value to a target, which may
 * go down as well as up. Mirrors pm_kr_progress() in the R3 migration.
 */
export function krProgress(kr: KeyResult, tasks: Task[]): number {
  if (kr.measure === "tasks") {
    const linked = tasks.filter((t) => t.key_result_id === kr.id && !t.deleted_at && t.category !== "dropped");
    if (!linked.length) return 0;
    return round3(linked.filter((t) => t.category === "done").length / linked.length);
  }
  if (kr.target_value === null || kr.target_value === kr.start_value) return 0;
  const cur = kr.current_value ?? kr.start_value;
  return round3(Math.max(0, Math.min(1, (cur - kr.start_value) / (kr.target_value - kr.start_value))));
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** The average of its key results; an objective with none has made no progress. */
export function objectiveProgress(o: Objective, krs: KeyResult[], tasks: Task[]): number {
  const mine = krs.filter((k) => k.objective_id === o.id && !k.deleted_at);
  if (!mine.length) return 0;
  return round3(mine.reduce((s, k) => s + krProgress(k, tasks), 0) / mine.length);
}

/** How far through its period an objective is today, 0..1. */
export function elapsed(o: Pick<Objective, "period_start" | "period_end">, today: string): number {
  const len = daysBetween(o.period_start, o.period_end) + 1;
  const done = daysBetween(o.period_start, today) + 1;
  return Math.max(0, Math.min(1, done / len));
}

export type Pace = "ahead" | "on_track" | "behind" | "at_risk" | "not_started" | "closed";

export const PACE_LABEL: Record<Pace, string> = {
  ahead: "Ahead", on_track: "On track", behind: "Behind", at_risk: "At risk", not_started: "Not started", closed: "Closed",
};

/**
 * Progress against time: on track within 10 points of where a straight line
 * would be, behind within 25, at risk beyond that.
 */
export function pace(progress: number, o: Pick<Objective, "period_start" | "period_end" | "status">, today: string): Pace {
  if (o.status === "closed") return "closed";
  if (today < o.period_start) return "not_started";
  const gap = progress - elapsed(o, today);
  if (gap >= 0.1) return "ahead";
  if (gap >= -0.1) return "on_track";
  if (gap >= -0.25) return "behind";
  return "at_risk";
}

/** The calendar quarter containing a day, for a new objective's default period. */
export function quarterOf(day: string): { start: string; end: string; label: string } {
  const y = Number(day.slice(0, 4));
  const q = Math.floor((Number(day.slice(5, 7)) - 1) / 3);
  const start = `${y}-${String(q * 3 + 1).padStart(2, "0")}-01`;
  const endMonth = q * 3 + 3;
  const lastDay = new Date(Date.UTC(y, endMonth, 0)).getUTCDate();
  return { start, end: `${y}-${String(endMonth).padStart(2, "0")}-${lastDay}`, label: `Q${q + 1} ${y}` };
}
