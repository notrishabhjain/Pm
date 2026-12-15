import { addDays, addMonths, endOfMonth, startOfMonth, startOfWeek, todayIn, fromZoned, DEFAULT_TZ } from "../dates";

export type PeriodPreset =
  | "today" | "this_week" | "last_week" | "last_7" | "last_14" | "last_30" | "this_month" | "last_month"
  | "this_quarter" | "last_quarter" | "this_year" | "custom";

export const PERIOD_LABEL: Record<PeriodPreset, string> = {
  today: "Today", this_week: "This week", last_week: "Last week", last_7: "Last 7 days", last_14: "Last 14 days",
  last_30: "Last 30 days", this_month: "This month", last_month: "Last month", this_quarter: "This quarter",
  last_quarter: "Last quarter", this_year: "This year", custom: "Custom",
};

export interface Period { from: string; to: string; label: string } // inclusive dates

export function resolvePeriod(preset: PeriodPreset, opts: { tz?: string; now?: Date; weekStart?: number; from?: string; to?: string } = {}): Period {
  const today = todayIn(opts.tz ?? DEFAULT_TZ, opts.now ?? new Date());
  const ws = opts.weekStart ?? 1;
  const q = (d: string) => {
    const m = Number(d.slice(5, 7));
    const qs = Math.floor((m - 1) / 3) * 3 + 1;
    return `${d.slice(0, 4)}-${String(qs).padStart(2, "0")}-01`;
  };
  let from: string, to: string;
  switch (preset) {
    case "today": from = to = today; break;
    case "this_week": from = startOfWeek(today, ws); to = addDays(from, 6); break;
    case "last_week": from = addDays(startOfWeek(today, ws), -7); to = addDays(from, 6); break;
    case "last_7": from = addDays(today, -6); to = today; break;
    case "last_14": from = addDays(today, -13); to = today; break;
    case "last_30": from = addDays(today, -29); to = today; break;
    case "this_month": from = startOfMonth(today); to = endOfMonth(today); break;
    case "last_month": from = addMonths(startOfMonth(today), -1); to = endOfMonth(from); break;
    case "this_quarter": from = q(today); to = addDays(addMonths(from, 3), -1); break;
    case "last_quarter": from = addMonths(q(today), -3); to = addDays(q(today), -1); break;
    case "this_year": from = `${today.slice(0, 4)}-01-01`; to = `${today.slice(0, 4)}-12-31`; break;
    case "custom": from = opts.from ?? today; to = opts.to ?? today; break;
  }
  return { from, to, label: preset === "custom" ? `${from} to ${to}` : PERIOD_LABEL[preset] };
}

/** The period of the same length just before this one (FR-RPT-10). */
export function previousPeriod(p: Period): Period {
  const len = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 86400000) + 1;
  const to = addDays(p.from, -1);
  return { from: addDays(to, -(len - 1)), to, label: "Previous period" };
}

export function periodBounds(p: Period, tz: string = DEFAULT_TZ): { start: string; end: string } {
  return { start: fromZoned(p.from, "00:00", tz), end: fromZoned(addDays(p.to, 1), "00:00", tz) };
}
