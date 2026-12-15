"use client";

import { useMemo, useState } from "react";
import { useStore } from "@/lib/data/store";
import { isOpenTask, isTaskOverdue, personName, spaceName, statusFor, tzOf } from "@/lib/data/select";
import { addDays, dueToIso, todayIn, toZoned } from "@/lib/dates";
import { compareRank } from "@/lib/rank";
import { CATEGORIES, CATEGORY_LABEL, PRIORITIES, type Category, type Op, type Priority, type Task, type TaskFilters } from "@/lib/types";
import { fieldLabel, groupKey, matchesField } from "@/lib/customFields";
import type { CustomField } from "@/lib/types";
import { DraggableTaskRow } from "./task/TaskRow";
import { Button, Check, Empty, Input, Menu, Select } from "./ui";

export function filterTasks(tasks: Task[], f: TaskFilters, tz: string, fields: CustomField[] = []): Task[] {
  const text = f.text?.trim().toLowerCase();
  const customs = fields.filter((cf) => f.custom?.[cf.id]?.trim());
  return tasks.filter((t) => {
    if (t.deleted_at) return false;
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

type Group = NonNullable<TaskFilters["group_by"]>;

/** A filterable, groupable task list with bulk actions (FR-TSK-8, FR-TSK-10). */
export function TaskList({ tasks, filters, onFilters, showSpace = true, hideSpaceFilter, spaceId }: {
  tasks: Task[]; filters: TaskFilters; onFilters: (f: TaskFilters) => void; showSpace?: boolean; hideSpaceFilter?: boolean;
  /** when set, the space's custom fields are shown, filterable and groupable (FR-SRC-3) */
  spaceId?: string;
}) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const fields = useMemo(() => (spaceId ? data.customFields.filter((f) => f.space_id === spaceId).sort((a, b) => a.position - b.position) : []), [data.customFields, spaceId]);
  const list = useMemo(() => filterTasks(tasks, filters, tz, fields).sort((a, b) => {
    const da = a.due_at ?? "9999", db = b.due_at ?? "9999";
    return da === db ? compareRank(a, b) : da < db ? -1 : 1;
  }), [tasks, filters, tz, fields]);

  const group = (filters.group_by ?? "none") as Group;
  const groups = useMemo(() => {
    if (group === "none") return [{ key: "all", label: "", items: list }];
    const m = new Map<string, Task[]>();
    const field = group.startsWith("field:") ? fields.find((f) => `field:${f.id}` === group) : undefined;
    const key = (t: Task): string => {
      if (field) return groupKey(t, field);
      switch (group) {
        case "space": return spaceName(data, t.space_id);
        case "deliverable": return data.deliverables.find((d) => d.id === t.deliverable_id)?.name ?? "No deliverable";
        case "person": return personName(data, t.assignee_person_id ?? t.waiting_person_id) || "Me";
        case "status": return CATEGORY_LABEL[t.category];
        case "due": {
          if (!t.due_at) return "5 · No date";
          if (isTaskOverdue(t, tz)) return "0 · Overdue";
          const d = toZoned(t.due_at, tz).date;
          if (d === today) return "1 · Today";
          if (d <= addDays(today, 7)) return "2 · Next 7 days";
          if (d <= addDays(today, 30)) return "3 · Next 30 days";
          return "4 · Later";
        }
        default: return "";
      }
    };
    for (const t of list) { const k = key(t); m.set(k, [...(m.get(k) ?? []), t]); }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, items]) => ({ key: k, label: group === "due" ? k.slice(4) : k, items }));
  }, [list, group, data, tz, today, fields]);

  const chosen = list.filter((t) => sel.has(t.id));
  const bulk = async (make: (t: Task) => Op | null, label: string) => {
    const ops = chosen.map(make).filter((o): o is Op => !!o);
    if (ops.length) await apply(ops, { label: `${label} (${ops.length})` });
    setSel(new Set());
  };
  const set = (patch: Partial<TaskFilters>) => onFilters({ ...filters, ...patch });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <Input className="w-48" placeholder="Filter text" value={filters.text ?? ""} onChange={(e) => set({ text: e.target.value })} aria-label="Filter text" />
        {!hideSpaceFilter ? (
          <Select aria-label="Space" value={filters.space_ids?.[0] ?? ""} onChange={(e) => set({ space_ids: e.target.value ? [e.target.value] : [] })}>
            <option value="">All spaces</option>
            <option value="inbox">Inbox</option>
            {data.spaces.filter((s) => !s.archived_at).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        ) : null}
        <Select aria-label="Status" value={filters.categories?.join(",") ?? ""} onChange={(e) => set({ categories: e.target.value ? (e.target.value.split(",") as Category[]) : [] })}>
          <option value="todo,doing,waiting">Open</option>
          <option value="">Any status</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
        </Select>
        <Select aria-label="Priority" value={filters.priorities?.[0] ?? ""} onChange={(e) => set({ priorities: e.target.value ? [e.target.value as Priority] : [] })}>
          <option value="">Any priority</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
        </Select>
        <Select aria-label="Person" value={filters.person_id ?? ""} onChange={(e) => set({ person_id: e.target.value || undefined })}>
          <option value="">Anyone</option>
          {data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        <Input className="w-28" placeholder="Tag" value={filters.tag ?? ""} onChange={(e) => set({ tag: e.target.value || undefined })} aria-label="Tag" />
        <label className="flex items-center gap-1 text-xs muted">Due from <Input type="date" className="w-36" value={filters.due_from ?? ""} onChange={(e) => set({ due_from: e.target.value || undefined })} /></label>
        <label className="flex items-center gap-1 text-xs muted">to <Input type="date" className="w-36" value={filters.due_to ?? ""} onChange={(e) => set({ due_to: e.target.value || undefined })} /></label>
        <Select aria-label="Group by" value={group} onChange={(e) => set({ group_by: e.target.value as Group })}>
          <option value="none">No grouping</option>
          <option value="due">Group by due</option>
          <option value="space">Group by space</option>
          <option value="status">Group by status</option>
          <option value="person">Group by person</option>
          <option value="deliverable">Group by deliverable</option>
          {fields.map((f) => <option key={f.id} value={`field:${f.id}`}>Group by {f.name}</option>)}
        </Select>
        {fields.map((f) => f.kind === "select" ? (
          <Select key={f.id} aria-label={f.name} value={filters.custom?.[f.id] ?? ""} onChange={(e) => set({ custom: { ...filters.custom, [f.id]: e.target.value } })}>
            <option value="">Any {f.name}</option>
            <option value="(empty)">No {f.name}</option>
            {f.options.map((o) => <option key={o}>{o}</option>)}
          </Select>
        ) : (
          <Input key={f.id} className="w-32" aria-label={f.name} placeholder={f.kind === "text" ? f.name : `${f.name} >=…`} title={f.kind === "text" ? undefined : "Use >= or <=, or (empty)"}
            value={filters.custom?.[f.id] ?? ""} onChange={(e) => set({ custom: { ...filters.custom, [f.id]: e.target.value } })} />
        ))}
      </div>

      {chosen.length ? (
        <div className="sticky top-12 z-10 mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm dark:bg-white/10">
          <span className="font-medium">{chosen.length} selected</span>
          <Button size="sm" onClick={() => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: statusFor(data, t.space_id, "done") ? { status_id: statusFor(data, t.space_id, "done") } : { category: "done" } }), "Done")}>Done</Button>
          <Menu label="Due ▾" buttonClass="border line" items={[
            { label: "Today", onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: dueToIso(today, null, tz) }), "Due today") },
            { label: "Tomorrow", onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: dueToIso(addDays(today, 1), null, tz) }), "Due tomorrow") },
            { label: "Next week", onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: dueToIso(addDays(today, 7), null, tz) }), "Due next week") },
            { label: "No date", onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: { due_at: null, due_has_time: false } }), "Dates cleared") },
          ]} />
          <Menu label="Priority ▾" buttonClass="border line" items={PRIORITIES.map((p) => ({ label: p, onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: { priority: p } }), `Priority ${p}`) }))} />
          <Menu label="Move ▾" buttonClass="border line" items={data.spaces.filter((s) => !s.archived_at).map((s) => ({
            label: s.name, onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: { space_id: s.id, status_id: statusFor(data, s.id, t.category), sprint_id: null } }), `Moved to ${s.name}`),
          }))} />
          <Button size="sm" tone="danger" onClick={() => bulk((t) => ({ op: "delete", entity: "task", id: t.id }), "Moved to Trash")}>Delete</Button>
          <button type="button" className="ml-auto text-xs" onClick={() => setSel(new Set())}>Clear</button>
        </div>
      ) : null}

      {list.length ? (
        <div className="panel p-2">
          <div className="mb-1 px-2"><Check label={<span className="text-xs muted">{list.length} task{list.length === 1 ? "" : "s"}</span>} checked={sel.size > 0 && sel.size === list.length} onChange={(v) => setSel(v ? new Set(list.map((t) => t.id)) : new Set())} /></div>
          {groups.map((g) => (
            <div key={g.key} className="mb-2">
              {g.label ? <h3 className="px-2 pt-2 text-xs font-semibold uppercase muted">{g.label} <span className="font-normal">({g.items.length})</span></h3> : null}
              {g.items.slice(0, 500).map((t) => (
                <div key={t.id} className="flex items-center">
                  <input type="checkbox" aria-label={`Select ${t.title}`} className="ml-2 h-3.5 w-3.5 accent-brand-600" checked={sel.has(t.id)}
                    onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(t.id); else n.delete(t.id); return n; })} />
                  <div className="min-w-0 flex-1"><DraggableTaskRow t={t} showSpace={showSpace} extra={fields.length ? <FieldChips t={t} fields={fields} /> : undefined} /></div>
                </div>
              ))}
              {g.items.length > 500 ? <p className="px-2 text-xs muted">Showing 500 of {g.items.length}. Narrow the filter.</p> : null}
            </div>
          ))}
        </div>
      ) : <Empty>No tasks match.</Empty>}
    </div>
  );
}

function FieldChips({ t, fields }: { t: Task; fields: CustomField[] }) {
  const shown = fields.map((f) => ({ f, v: fieldLabel(t, f) })).filter((x) => x.v);
  if (!shown.length) return null;
  return <span className="hidden gap-1 md:flex">{shown.slice(0, 3).map(({ f, v }) => <span key={f.id} title={f.name} className="max-w-28 truncate rounded bg-black/5 px-1.5 text-xs dark:bg-white/10">{v}</span>)}</span>;
}

export const OPEN_FILTER: TaskFilters = { categories: ["todo", "doing", "waiting"] };
export { isOpenTask };
