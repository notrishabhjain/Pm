import { compareRank } from "../rank";
import { todayIn, toZoned, DEFAULT_TZ } from "../dates";
import type { Data } from "./store";
import type { Category } from "../types";
import type { Task, WorkflowStatus } from "../types";

export type { Category };

export const tzOf = (d: Pick<Data, "profile">) => d.profile?.time_zone ?? DEFAULT_TZ;
export const isOpenTask = (t: Task) => t.category === "todo" || t.category === "doing" || t.category === "waiting";

export function statusesOf(d: Pick<Data, "statuses">, spaceId: string | null): WorkflowStatus[] {
  if (!spaceId) return [];
  return d.statuses.filter((s) => s.space_id === spaceId).sort((a, b) => a.position - b.position);
}

export function statusFor(d: Pick<Data, "statuses">, spaceId: string | null, category: Category): string | null {
  const list = statusesOf(d, spaceId);
  return (list.find((s) => s.category === category) ?? list[0])?.id ?? null;
}

export function spaceName(d: Pick<Data, "spaces">, id: string | null): string {
  if (!id) return "Inbox";
  return d.spaces.find((s) => s.id === id)?.name ?? "Unknown";
}

export function personName(d: Pick<Data, "people">, id: string | null): string {
  return id ? d.people.find((p) => p.id === id)?.name ?? "" : "";
}

export function children(d: Pick<Data, "tasks">, parentId: string): Task[] {
  return d.tasks.filter((t) => t.parent_task_id === parentId).sort(compareRank);
}

export function dueDate(t: { due_at: string | null }, tz: string): string | null {
  return t.due_at ? toZoned(t.due_at, tz).date : null;
}

export function isTaskOverdue(t: Task, tz: string, now = new Date()): boolean {
  if (!isOpenTask(t) || !t.due_at) return false;
  if (t.due_has_time) return new Date(t.due_at) < now;
  return toZoned(t.due_at, tz).date < todayIn(tz, now);
}

/** Fields to complete or reopen a task, picking the space's own status. */
export function categoryFields(d: Pick<Data, "statuses">, t: Pick<Task, "space_id">, category: Category): Record<string, unknown> {
  const sid = statusFor(d, t.space_id, category);
  return sid ? { status_id: sid } : { category };
}

export function linkedTo(d: Pick<Data, "links">, id: string): { otherId: string; otherType: string; kind: string; linkId: string }[] {
  return d.links
    .filter((l) => l.from_id === id || l.to_id === id)
    .map((l) => (l.from_id === id ? { otherId: l.to_id, otherType: l.to_type, kind: l.kind, linkId: l.id } : { otherId: l.from_id, otherType: l.from_type, kind: l.kind, linkId: l.id }));
}
