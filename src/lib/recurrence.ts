import { addDays, addMonths, fromZoned, toZoned, DEFAULT_TZ } from "./dates";

/**
 * Same grammar as TaskMind (DAILY | WEEKLY | MONTHLY | YEARLY |
 * CUSTOM:<n><d|w|m|y>) plus AFTER:<n>d, "n days after completion".
 * Mirrors pm_next_due() in SQL; the database is what actually spawns.
 */
const CUSTOM = /^CUSTOM:(\d{1,3})([DWMY])$/i;
const AFTER = /^AFTER:(\d{1,3})D$/i;

export function isValidRule(rule: string | null | undefined): boolean {
  if (!rule) return false;
  const r = rule.trim().toUpperCase();
  return ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(r) || (CUSTOM.test(r) && Number(CUSTOM.exec(r)![1]) > 0) || AFTER.test(r);
}

export function describeRule(rule: string | null | undefined): string | null {
  if (!isValidRule(rule)) return null;
  const r = rule!.trim().toUpperCase();
  if (r === "DAILY") return "Repeats daily";
  if (r === "WEEKLY") return "Repeats weekly";
  if (r === "MONTHLY") return "Repeats monthly";
  if (r === "YEARLY") return "Repeats yearly";
  const a = AFTER.exec(r);
  if (a) return `Repeats ${a[1]} day${a[1] === "1" ? "" : "s"} after completion`;
  const m = CUSTOM.exec(r)!;
  const unit = { D: "day", W: "week", M: "month", Y: "year" }[m[2] as "D" | "W" | "M" | "Y"];
  return `Repeats every ${m[1]} ${unit}${m[1] === "1" ? "" : "s"}`;
}

export function nextDue(rule: string, dueIso: string | null, doneIso: string | null, tz: string = DEFAULT_TZ): string | null {
  if (!isValidRule(rule)) return null;
  const r = rule.trim().toUpperCase();
  const a = AFTER.exec(r);
  if (a) {
    const done = toZoned(doneIso ?? new Date().toISOString(), tz);
    const time = dueIso ? toZoned(dueIso, tz).time : done.time;
    return fromZoned(addDays(done.date, Number(a[1])), time, tz);
  }
  const anchor = toZoned(dueIso ?? doneIso ?? new Date().toISOString(), tz);
  let date: string;
  if (r === "DAILY") date = addDays(anchor.date, 1);
  else if (r === "WEEKLY") date = addDays(anchor.date, 7);
  else if (r === "MONTHLY") date = addMonths(anchor.date, 1);
  else if (r === "YEARLY") date = addMonths(anchor.date, 12);
  else {
    const m = CUSTOM.exec(r)!;
    const n = Number(m[1]);
    date = m[2] === "D" ? addDays(anchor.date, n) : m[2] === "W" ? addDays(anchor.date, 7 * n) : m[2] === "M" ? addMonths(anchor.date, n) : addMonths(anchor.date, 12 * n);
  }
  return fromZoned(date, anchor.time, tz);
}

export const RULE_PRESETS: { label: string; rule: string | null }[] = [
  { label: "Does not repeat", rule: null },
  { label: "Daily", rule: "DAILY" },
  { label: "Weekly", rule: "WEEKLY" },
  { label: "Every 2 weeks", rule: "CUSTOM:2w" },
  { label: "Monthly", rule: "MONTHLY" },
  { label: "Quarterly", rule: "CUSTOM:3m" },
  { label: "Yearly", rule: "YEARLY" },
  { label: "7 days after done", rule: "AFTER:7d" },
];
