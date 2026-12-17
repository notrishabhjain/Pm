import { domainOf, kindOf } from "@/lib/data/select";
import { toZoned } from "@/lib/dates";
import { listOf } from "@/lib/taskLists";
import { matchesField } from "@/lib/customFields";
import type { CustomField, Space, Task, TaskFilters } from "@/lib/types";

export function filterTasks(tasks: Task[], f: TaskFilters, tz: string, fields: CustomField[] = [], spaces: Pick<Space, "id" | "kind" | "domain">[] = [], now = new Date()): Task[] {
  const text = f.text?.trim().toLowerCase();
  const customs = fields.filter((cf) => f.custom?.[cf.id]?.trim());
  const domainBySpace = new Map(spaces.map((s) => [s.id, domainOf(s)]));
  return tasks.filter((t) => {
    if (t.deleted_at) return false;
    if (f.list && listOf(t, tz, now) !== f.list) return false;
    if (f.kinds?.length && !f.kinds.includes(kindOf(t))) return false;
    // a task with no space belongs to neither side, so it shows under both
    if (f.domain && t.space_id && domainBySpace.get(t.space_id) !== f.domain) return false;
    if (customs.some((cf) => !matchesField(t, cf, f.custom![cf.id]))) return false;
    if (f.space_ids?.length && !f.space_ids.includes(t.space_id ?? "inbox")) return false;
    if (f.priorities?.length && !f.priorities.includes(t.priority)) return false;
    if (f.categories?.length && !f.categories.includes(t.category)) return false;
    if (f.person_id && t.assignee_person_id !== f.person_id && t.waiting_person_id !== f.person_id) return false;
    if (f.tag && !t.tags.some((x) => x.toLowerCase() === f.tag!.toLowerCase())) return false;
    const due = t.due_at ? toZoned(t.due_at, tz).date : null;
    if (f.due_from && (!due || due < f.due_from)) return false;
    if (f.due_to && (!due || due > f.due_to)) return false;
    if (text && !t.title.toLowerCase().includes(text) && !(t.notes ?? "").toLowerCase().includes(text)) return false;
    return true;
  });
}
