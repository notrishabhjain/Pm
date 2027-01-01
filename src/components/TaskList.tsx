"use client";

import { useMemo, useState } from "react";
import { countLists, type TaskListId } from "@/lib/taskLists";
import { useStore } from "@/lib/data/store";
import { categoryFields, isTaskOverdue, kindOf, personName, spaceName, statusFor, tzOf } from "@/lib/data/select";
import { addDays, dueToIso, todayIn, toZoned } from "@/lib/dates";
import { compareRank } from "@/lib/rank";
import { CATEGORY_LABEL, KIND_PLURAL, KINDS, PRIORITIES, type Domain, type Op, type Priority, type Task, type TaskFilters, type WorkKind } from "@/lib/types";
import { fieldLabel, groupKey } from "@/lib/customFields";
import type { CustomField } from "@/lib/types";
import { filterTasks } from "@/lib/taskFilter";
import { DraggableTaskRow } from "./task/TaskRow";
import { useAiReady, useEnrichNow } from "@/lib/data/enrich";
import { isThin } from "@/lib/enrichRules";
import { Button, Check, Chip, Empty, Icon, Input, KIND_ICON, Menu, Select, Tabs } from "./ui";

type Group = NonNullable<TaskFilters["group_by"]>;

/** A filterable, groupable task list with bulk actions (FR-TSK-8, FR-TSK-10). */
export function TaskList({ tasks, filters, onFilters, showSpace = true, hideSpaceFilter, spaceId }: {
  tasks: Task[]; filters: TaskFilters; onFilters: (f: TaskFilters) => void; showSpace?: boolean; hideSpaceFilter?: boolean;
  /** when set, the space's custom fields are shown, filterable and groupable (FR-SRC-3) */
  spaceId?: string;
}) {
  const { data, apply, toast } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const aiReady = useAiReady();
  const enrichNow = useEnrichNow();
  const [filling, setFilling] = useState(false);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [choosing, setChoosing] = useState(false);
  const stopChoosing = () => { setChoosing(false); setSel(new Set()); };
  const [more, setMore] = useState(false);
  const fields = useMemo(() => (spaceId ? data.customFields.filter((f) => f.space_id === spaceId).sort((a, b) => a.position - b.position) : []), [data.customFields, spaceId]);
  // counts on the type chips ignore the type filter itself, so they say what each chip would show
  const kindCounts = useMemo(() => {
    const c: Record<WorkKind, number> = { task: 0, commitment: 0, deliverable: 0, followup: 0 };
    for (const t of filterTasks(tasks, { ...filters, kinds: undefined }, tz, fields, data.spaces)) c[kindOf(t)]++;
    return c;
  }, [tasks, filters, tz, fields, data.spaces]);
  // the tabs count what each list would show under the other filters
  const listCounts = useMemo(() => countLists(filterTasks(tasks, { ...filters, list: undefined, categories: [] }, tz, fields, data.spaces), tz), [tasks, filters, tz, fields, data.spaces]);
  const list = useMemo(() => filterTasks(tasks, filters, tz, fields, data.spaces).sort((a, b) => {
    const da = a.due_at ?? "9999", db = b.due_at ?? "9999";
    return da === db ? compareRank(a, b) : da < db ? -1 : 1;
  }), [tasks, filters, tz, fields, data.spaces]);

  const thin = useMemo(() => list.filter(isThin), [list]);
  const fillThin = async () => {
    setFilling(true);
    const r = await enrichNow(thin.slice(0, 8).map((t) => t.id));
    setFilling(false);
    if (r.error) toast({ text: r.error, tone: "error" });
    else if (!r.filled) toast({ text: "The AI had nothing to add to these.", tone: "ok" });
  };

  // by default a list reads by when things are due: overdue, today, this week, later
  const group = (filters.group_by ?? "due") as Group;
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
    stopChoosing();
  };
  const set = (patch: Partial<TaskFilters>) => onFilters({ ...filters, ...patch });

  return (
    <div>
      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Tabs label="List" value={filters.list ?? (filters.categories?.length ? "active" : "all")} onChange={(v) => set({ list: v === "all" ? undefined : (v as TaskListId), categories: [] })} tabs={[
            ...(listCounts.confirm > 0 || filters.list === "confirm" ? [{ id: "confirm", label: `To confirm (${listCounts.confirm})` }] : []),
            { id: "active", label: `Active (${listCounts.active})` },
            { id: "waiting", label: `Waiting (${listCounts.waiting})` },
            { id: "later", label: `Later (${listCounts.later})` },
            { id: "done", label: `Done (${listCounts.done})` },
            { id: "all", label: "Everything" },
          ]} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-base">
          <Input className="w-full sm:w-56" placeholder="Search tasks" value={filters.text ?? ""} onChange={(e) => set({ text: e.target.value })} aria-label="Filter text" />
          <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="rounded-md px-2 py-2 text-base text-brand hover:bg-surface-2 inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline">
            {more ? "Hide filters" : "Filters"}
          </button>
        </div>
        {more ? (
          <div className="space-y-3">
          <div className="flex flex-wrap gap-2 empty:hidden">
          {aiReady.data?.hasKey && aiReady.data.actionOn && thin.length ? (
            <Button size="sm" disabled={filling} onClick={fillThin} title="Adds a description, type, priority and project to tasks that have none. Only blanks are filled; you can undo it.">
              {filling ? "Filling in…" : <><Icon name="sparkles" />Fill in details ({Math.min(thin.length, 8)}{thin.length > 8 ? ` of ${thin.length}` : ""})</>}
            </Button>
          ) : null}
          </div>
        <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0" role="group" aria-label="Type">
          <Chip active={!filters.kinds?.length} onClick={() => set({ kinds: [] })}>All</Chip>
          {KINDS.map((k) => (
            <Chip key={k} active={filters.kinds?.length === 1 && filters.kinds[0] === k} count={kindCounts[k]}
              onClick={() => set({ kinds: filters.kinds?.length === 1 && filters.kinds[0] === k ? [] : [k] })}>
              <Icon name={KIND_ICON[k]} />{KIND_PLURAL[k]}
            </Chip>
          ))}
          {!hideSpaceFilter ? (
            <span className="ml-auto flex shrink-0 items-center gap-2" role="group" aria-label="Work or personal">
              {(["work", "personal"] as Domain[]).map((d) => (
                <Chip key={d} active={filters.domain === d} onClick={() => set({ domain: filters.domain === d ? undefined : d })}><Icon name={d === "work" ? "briefcase" : "house"} />{d === "work" ? "Work" : "Personal"}</Chip>
              ))}
            </span>
          ) : null}
        </div>
          <div className="panel flex flex-wrap items-end gap-3 p-4 text-base">
          <Select aria-label="Group by" value={group} onChange={(e) => set({ group_by: e.target.value as Group })}>
            <option value="none">No grouping</option>
            <option value="due">Group by due</option>
            <option value="space">Group by project or area</option>
            <option value="status">Group by status</option>
            <option value="person">Group by person</option>
            <option value="deliverable">Group by deliverable</option>
            {fields.map((f) => <option key={f.id} value={`field:${f.id}`}>Group by {f.name}</option>)}
          </Select>
            {!hideSpaceFilter ? (
              <Select aria-label="Space" value={filters.space_ids?.[0] ?? ""} onChange={(e) => set({ space_ids: e.target.value ? [e.target.value] : [] })}>
                <option value="">All projects and areas</option>
                <option value="inbox">No project or area</option>
                {data.spaces.filter((s) => !s.archived_at).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            ) : null}
            <Select aria-label="Priority" value={filters.priorities?.[0] ?? ""} onChange={(e) => set({ priorities: e.target.value ? [e.target.value as Priority] : [] })}>
              <option value="">Any priority</option>
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
            <Select aria-label="Person" value={filters.person_id ?? ""} onChange={(e) => set({ person_id: e.target.value || undefined })}>
              <option value="">Anyone</option>
              {data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <Input className="w-28" placeholder="Tag" value={filters.tag ?? ""} onChange={(e) => set({ tag: e.target.value || undefined })} aria-label="Tag" />
            <label className="flex items-center gap-1 text-sm muted">Due from <Input type="date" className="w-36" value={filters.due_from ?? ""} onChange={(e) => set({ due_from: e.target.value || undefined })} /></label>
            <label className="flex items-center gap-1 text-sm muted">to <Input type="date" className="w-36" value={filters.due_to ?? ""} onChange={(e) => set({ due_to: e.target.value || undefined })} /></label>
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
          </div>
        ) : null}
      </div>

      {chosen.length ? (
        <div className="sticky top-16 z-10 mb-2 flex flex-wrap items-center gap-2 rounded-md bg-brand-soft px-3 py-2 text-base">
          <span className="font-semibold">{chosen.length} selected</span>
          <Button size="sm" onClick={() => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: { later_at: new Date().toISOString(), ...(t.category === "waiting" ? categoryFields(data, t, "todo") : {}) } }), "Kept for later")}>Later</Button>
          {filters.list === "later" || filters.list === "waiting" ? (
            <Button size="sm" onClick={() => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: { later_at: null, ...(t.category === "waiting" ? categoryFields(data, t, "todo") : {}) } }), "Back to active")}>Back to active</Button>
          ) : null}
          <Button size="sm" onClick={() => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: statusFor(data, t.space_id, "done") ? { status_id: statusFor(data, t.space_id, "done") } : { category: "done" } }), "Done")}>Done</Button>
          <Menu label="Due" tone="default" items={[
            { label: "Today", onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: dueToIso(today, null, tz) }), "Due today") },
            { label: "Tomorrow", onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: dueToIso(addDays(today, 1), null, tz) }), "Due tomorrow") },
            { label: "Next week", onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: dueToIso(addDays(today, 7), null, tz) }), "Due next week") },
            { label: "No date", onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: { due_at: null, due_has_time: false } }), "Dates cleared") },
          ]} />
          <Menu label="Priority" tone="default" items={PRIORITIES.map((p) => ({ label: p, onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: { priority: p } }), `Priority ${p}`) }))} />
          <Menu label="Move" tone="default" items={data.spaces.filter((s) => !s.archived_at).map((s) => ({
            label: s.name, onClick: () => bulk((t) => ({ op: "update", entity: "task", id: t.id, fields: { space_id: s.id, status_id: statusFor(data, s.id, t.category), sprint_id: null } }), `Moved to ${s.name}`),
          }))} />
          <Button size="sm" tone="danger" onClick={() => bulk((t) => ({ op: "delete", entity: "task", id: t.id }), "Moved to Trash")}>Delete</Button>
          <Button size="sm" tone="ghost" className="ml-auto" onClick={stopChoosing}>Cancel</Button>
        </div>
      ) : null}

      {list.length ? (
        <div className="panel p-3">
          <div className="mb-1 flex items-center justify-between gap-2 px-2 text-sm">
            {choosing ? (
              <Check label={<span className="muted">All {list.length}</span>} checked={sel.size > 0 && sel.size === list.length} onChange={(v) => setSel(v ? new Set(list.map((t) => t.id)) : new Set())} />
            ) : <span className="muted">{list.length} task{list.length === 1 ? "" : "s"}</span>}
            <button type="button" aria-pressed={choosing} title="Choose several tasks to change together" className="rounded-sm px-2 py-1 text-brand hover:bg-surface-2 inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline"
              onClick={() => (choosing ? stopChoosing() : setChoosing(true))}>{choosing ? "Cancel" : "Select"}</button>
          </div>
          {groups.map((g) => (
            <div key={g.key} className="mb-2">
              {g.label ? <h3 className="px-2 pt-2 text-base font-bold tracking-tight">{g.label} <span className="font-normal muted">({g.items.length})</span></h3> : null}
              {g.items.slice(0, 500).map((t) => (
                <DraggableTaskRow key={t.id} t={t} showSpace={showSpace} extra={fields.length ? <FieldChips t={t} fields={fields} /> : undefined}
                  select={choosing ? { on: sel.has(t.id), toggle: () => setSel((s) => { const n = new Set(s); if (!n.delete(t.id)) n.add(t.id); return n; }) } : undefined} />
              ))}
              {g.items.length > 500 ? <p className="px-2 text-sm muted">Showing 500 of {g.items.length}. Narrow the filter.</p> : null}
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
  return <span className="hidden gap-1 md:flex">{shown.slice(0, 3).map(({ f, v }) => <span key={f.id} title={f.name} className="max-w-28 break-words rounded-sm bg-surface-2 px-2 text-sm">{v}</span>)}</span>;
}

export const OPEN_FILTER: TaskFilters = { list: "active" };
