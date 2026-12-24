import { fromZoned, toZoned, DEFAULT_TZ } from "./dates";
import type { Profile, Task } from "./types";

/** The day beside Today (FR-PLN-2): task time blocks, and the free time between them within working hours. */

export interface AgendaItem { id: string; title: string; start: string; end: string }
export interface FreeSlot { start: string; end: string; minutes: number }

export function dayBlocks(day: string, tasks: Task[], tz = DEFAULT_TZ): AgendaItem[] {
  const dayStart = fromZoned(day, "00:00", tz);
  const next = new Date(Date.parse(dayStart) + 86_400_000).toISOString();
  return tasks.filter((t) => !t.deleted_at && t.block_start && t.block_min && t.category !== "dropped")
    .map((t) => {
      const from = Date.parse(t.block_start!);
      return { id: t.id, title: t.title, start: new Date(from).toISOString(), end: new Date(from + t.block_min! * 60_000).toISOString() };
    })
    .filter((b) => b.start < next && b.end > dayStart)
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** Gaps of at least `min` minutes inside working hours, not before `now`. */
export function freeSlots(day: string, busy: Pick<AgendaItem, "start" | "end">[], hours: Profile["working_hours"] | undefined, tz = DEFAULT_TZ, now = new Date(), min = 15): FreeSlot[] {
  const wh = hours ?? { start: "09:30", end: "18:30", days: [1, 2, 3, 4, 5] };
  let cursor = Math.max(Date.parse(fromZoned(day, wh.start, tz)), now.getTime());
  const end = Date.parse(fromZoned(day, wh.end, tz));
  const out: FreeSlot[] = [];
  const sorted = busy.map((b) => [Date.parse(b.start), Date.parse(b.end)] as const).sort((a, b) => a[0] - b[0]);
  for (const [s, e] of sorted) {
    if (e <= cursor) continue;
    if (s > cursor) {
      const stop = Math.min(s, end);
      if (stop - cursor >= min * 60_000) out.push({ start: new Date(cursor).toISOString(), end: new Date(stop).toISOString(), minutes: Math.round((stop - cursor) / 60_000) });
    }
    cursor = Math.max(cursor, e);
    if (cursor >= end) break;
  }
  if (end - cursor >= min * 60_000) out.push({ start: new Date(cursor).toISOString(), end: new Date(end).toISOString(), minutes: Math.round((end - cursor) / 60_000) });
  return out;
}

export const hhmm = (iso: string, tz = DEFAULT_TZ) => toZoned(iso, tz).time;
