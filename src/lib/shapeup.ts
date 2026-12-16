import { addDays, daysBetween } from "./dates";
import type { Bet, Sprint, Task } from "./types";

/**
 * Shape Up (FR-MTH-11): fixed-length cycles followed by a cool-down, bets
 * with an appetite, and the hill chart. The end of a cycle never moves once
 * it starts (enforced in the database); unfinished bets go back to shaping.
 */

export const DEFAULT_CYCLE_WEEKS = 6;
export const DEFAULT_COOLDOWN_WEEKS = 2;

export const BET_STATUS_LABEL: Record<Bet["status"], string> = {
  shaped: "Shaped", bet: "Bet on", building: "Building", shipped: "Shipped", dropped: "Dropped",
};

/** The next cycle and its cool-down, starting the day after the last one ended (or today). */
export function nextCycle(sprints: Sprint[], today: string, weeks = DEFAULT_CYCLE_WEEKS, cooldown = DEFAULT_COOLDOWN_WEEKS):
  { start: string; end: string; coolStart: string; coolEnd: string; number: number } {
  const cycles = sprints.filter((s) => (s.kind === "cycle" || s.kind === "cooldown") && !s.deleted_at && s.end_on);
  const lastEnd = cycles.map((s) => s.end_on!).sort().at(-1);
  const start = lastEnd && lastEnd >= today ? addDays(lastEnd, 1) : today;
  const end = addDays(start, weeks * 7 - 1);
  const coolStart = addDays(end, 1);
  const coolEnd = addDays(coolStart, cooldown * 7 - 1);
  return { start, end, coolStart, coolEnd, number: sprints.filter((s) => s.kind === "cycle").length + 1 };
}

/** Where today falls in a cycle: week n of N and days left (0 on the last day). */
export function cycleClock(c: Pick<Sprint, "start_on" | "end_on">, today: string): { week: number; weeks: number; daysLeft: number; started: boolean; over: boolean } | null {
  if (!c.start_on || !c.end_on) return null;
  const weeks = Math.max(1, Math.round((daysBetween(c.start_on, c.end_on) + 1) / 7));
  const started = today >= c.start_on;
  const over = today > c.end_on;
  const week = started ? Math.min(weeks, Math.floor(daysBetween(c.start_on, today) / 7) + 1) : 0;
  return { week, weeks, daysLeft: over ? 0 : started ? daysBetween(today, c.end_on) : daysBetween(c.start_on, c.end_on), started, over };
}

/** Total appetite bet on a cycle against its length, to see when it is over-committed. */
export function appetiteUse(bets: Bet[], cycle: Pick<Sprint, "id" | "start_on" | "end_on">): { weeks: number; length: number; over: boolean } {
  const weeks = bets.filter((b) => b.cycle_id === cycle.id && !b.deleted_at && b.status !== "dropped").reduce((s, b) => s + b.appetite_weeks, 0);
  const length = cycle.start_on && cycle.end_on ? Math.round((daysBetween(cycle.start_on, cycle.end_on) + 1) / 7) : DEFAULT_CYCLE_WEEKS;
  return { weeks, length, over: weeks > length };
}

/** The hill: 0-50 is figuring it out (uphill), 50-100 making it happen (downhill). */
export function hillPhase(hill: number): "start" | "uphill" | "top" | "downhill" | "done" {
  if (hill <= 0) return "start";
  if (hill < 45) return "uphill";
  if (hill <= 55) return "top";
  if (hill < 100) return "downhill";
  return "done";
}

export const HILL_LABEL: Record<ReturnType<typeof hillPhase>, string> = {
  start: "Not started", uphill: "Figuring it out", top: "Over the top", downhill: "Making it happen", done: "Done",
};

/** A point on the hill curve for an x of 0..100, in a box of width w and height h. */
export function hillPoint(hill: number, w: number, h: number, pad = 12): { x: number; y: number } {
  const x = pad + (Math.max(0, Math.min(100, hill)) / 100) * (w - pad * 2);
  const y = h - pad - Math.sin((Math.max(0, Math.min(100, hill)) / 100) * Math.PI) * (h - pad * 2);
  return { x, y };
}

/** Scope progress of a bet from its tasks. */
export function betScope(bet: Bet, tasks: Task[]): { done: number; total: number } {
  const mine = tasks.filter((t) => t.bet_id === bet.id && !t.deleted_at && t.category !== "dropped");
  return { done: mine.filter((t) => t.category === "done").length, total: mine.length };
}
