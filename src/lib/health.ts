import { daysBetween, todayIn, toZoned, DEFAULT_TZ } from "./dates";
import type { Commitment, Deliverable, Health, RaidItem } from "./types";

/**
 * Suggested project health (SRS Behaviour rules, FR-PRJ-3). Red if a
 * deliverable is more than 7 days overdue or an open risk scores 9. Amber if
 * any deliverable is overdue, an open risk scores 6 or more, or a commitment
 * has slipped twice. Otherwise Green. Your own rating is never overwritten.
 */
export function suggestHealth(
  input: { deliverables: Deliverable[]; risks: RaidItem[]; commitments: Commitment[] },
  tz: string = DEFAULT_TZ,
  now: Date = new Date(),
): { health: Health; reasons: string[] } {
  const today = todayIn(tz, now);
  const red: string[] = [];
  const amber: string[] = [];
  for (const d of input.deliverables) {
    if (d.deleted_at || !d.due_at || ["delivered", "accepted", "dropped"].includes(d.status)) continue;
    const late = daysBetween(toZoned(d.due_at, tz).date, today);
    if (late > 7) red.push(`"${d.name}" is ${late} days overdue`);
    else if (late > 0) amber.push(`"${d.name}" is overdue`);
  }
  for (const r of input.risks) {
    if (r.deleted_at || r.kind !== "risk" || !["open", "mitigating"].includes(r.status)) continue;
    const score = (r.likelihood ?? 0) * (r.impact ?? 0);
    if (score >= 9) red.push(`risk "${r.title}" scores 9`);
    else if (score >= 6) amber.push(`risk "${r.title}" scores ${score}`);
  }
  for (const c of input.commitments) {
    if (c.deleted_at || ["kept", "cancelled", "broken"].includes(c.status)) continue;
    if (c.slip_count >= 2) amber.push(`"${c.what}" slipped ${c.slip_count} times`);
  }
  if (red.length) return { health: "red", reasons: [...red, ...amber] };
  if (amber.length) return { health: "amber", reasons: amber };
  return { health: "green", reasons: [] };
}

export function deliverableProgress(d: Pick<Deliverable, "progress_override">, tasks: { category: string; deleted_at: string | null }[]): number {
  if (d.progress_override !== null && d.progress_override !== undefined) return d.progress_override;
  const live = tasks.filter((t) => !t.deleted_at && t.category !== "dropped");
  if (!live.length) return 0;
  return Math.round((100 * live.filter((t) => t.category === "done").length) / live.length);
}
