"use client";

import { useMemo, useState } from "react";
import { useDndMonitor, useDroppable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useStore } from "@/lib/data/store";
import { isTaskOverdue, personName, statusesOf, tzOf } from "@/lib/data/select";
import { compareRank, rankBetween } from "@/lib/rank";
import { formatDue } from "@/lib/dates";
import { PRIORITIES, type Priority, type Space, type Task, type WorkflowStatus } from "@/lib/types";
import { useUi } from "../shell/ui-state";
import { Badge, Check, cx, Menu, PriorityBadge, Select } from "../ui";

type Lane = "none" | "priority" | "assignee" | "epic";

/** The board (FR-MTH-3, FR-DND-2): columns are the space's workflow; drag, or use the Move to menu. */
export function Board({ space }: { space: Space }) {
  const { data, apply, toast } = useStore();
  const statuses = statusesOf(data, space.id);
  const active = data.sprints.find((s) => s.space_id === space.id && s.status === "active");
  const usesSprints = space.methodology === "scrum" || space.methodology === "scrumban";
  const [sprintFilter, setSprintFilter] = useState<string>(usesSprints && active ? active.id : "all");
  const [lane, setLane] = useState<Lane>("none");
  const [showDropped, setShowDropped] = useState(false);

  const tasks = useMemo(() => data.tasks.filter((t) =>
    t.space_id === space.id && !t.deleted_at && t.item_type !== "epic" &&
    (sprintFilter === "all" || (sprintFilter === "none" ? !t.sprint_id : t.sprint_id === sprintFilter))).sort(compareRank),
  [data.tasks, space.id, sprintFilter]);

  const cols = statuses.filter((s) => showDropped || s.category !== "dropped");
  const lanes: { key: string; label: string; match: (t: Task) => boolean; fields: Record<string, unknown> }[] = useMemo(() => {
    if (lane === "priority") return PRIORITIES.map((p) => ({ key: p, label: `${p} · ${data.profile?.priority_labels?.[p] ?? ""}`, match: (t: Task) => t.priority === p, fields: { priority: p } }));
    if (lane === "assignee") {
      const ids = [...new Set(tasks.map((t) => t.assignee_person_id))];
      return ids.map((id) => ({ key: id ?? "me", label: id ? personName(data, id) : "Me", match: (t: Task) => t.assignee_person_id === id, fields: { assignee_person_id: id } }));
    }
    if (lane === "epic") {
      const epics = data.tasks.filter((t) => t.space_id === space.id && t.item_type === "epic" && !t.deleted_at).sort(compareRank);
      return [...epics.map((e) => ({ key: e.id, label: e.title, match: (t: Task) => t.parent_task_id === e.id, fields: { parent_task_id: e.id } })),
        { key: "none", label: "No epic", match: (t: Task) => !t.parent_task_id || !epics.some((e) => e.id === t.parent_task_id), fields: { parent_task_id: null } }];
    }
    return [{ key: "all", label: "", match: () => true, fields: {} }];
  }, [lane, tasks, data, space.id]);

  useDndMonitor({
    onDragEnd(e) {
      const t = e.active.data.current?.task as Task | undefined;
      const over = e.over;
      if (!t || !over || t.space_id !== space.id) return;
      const od = over.data.current as { container?: string; task?: Task; type?: string } | undefined;
      const container = od?.container ?? (typeof over.id === "string" && over.id.startsWith("col:") ? over.id : undefined);
      if (!container?.startsWith("col:")) return;
      const [, statusId, laneKey] = container.split(":");
      const ln = lanes.find((l) => l.key === laneKey) ?? lanes[0];
      const colTasks = tasks.filter((x) => x.status_id === statusId && ln.match(x) && x.id !== t.id);
      let idx = od?.task ? colTasks.findIndex((x) => x.id === od.task!.id) : colTasks.length;
      if (idx < 0) idx = colTasks.length;
      if (od?.task && t.status_id === statusId) {
        const all = tasks.filter((x) => x.status_id === statusId && ln.match(x));
        if (all.findIndex((x) => x.id === t.id) < all.findIndex((x) => x.id === od.task!.id)) idx += 1;
      }
      const rank = rankBetween(colTasks[idx - 1]?.rank ?? null, colTasks[idx]?.rank ?? null);
      const st = statuses.find((s) => s.id === statusId);
      const fields: Record<string, unknown> = { rank, ...ln.fields };
      if (t.status_id !== statusId) fields.status_id = statusId;
      if (st?.wip_limit && t.status_id !== statusId && tasks.filter((x) => x.status_id === statusId).length >= st.wip_limit) {
        toast({ text: `${st.name} is over its WIP limit of ${st.wip_limit}.`, tone: "error" });
      }
      void apply([{ op: "update", entity: "task", id: t.id, fields }], { label: t.status_id !== statusId ? `${t.title} → ${st?.name}` : "Reordered", quiet: t.status_id === statusId });
    },
  });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {usesSprints || data.sprints.some((s) => s.space_id === space.id) ? (
          <Select aria-label="Sprint" value={sprintFilter} onChange={(e) => setSprintFilter(e.target.value)}>
            <option value="all">All items</option>
            <option value="none">Not in a sprint</option>
            {data.sprints.filter((s) => s.space_id === space.id && s.status !== "closed").map((s) => <option key={s.id} value={s.id}>{s.name}{s.status === "active" ? " (active)" : ""}</option>)}
          </Select>
        ) : null}
        <Select aria-label="Swimlanes" value={lane} onChange={(e) => setLane(e.target.value as Lane)}>
          <option value="none">No swimlanes</option>
          <option value="priority">Lanes by priority</option>
          <option value="assignee">Lanes by assignee</option>
          <option value="epic">Lanes by epic</option>
        </Select>
        <Check label="Show dropped" checked={showDropped} onChange={setShowDropped} />
      </div>
      <div className="space-y-4">
        {lanes.map((ln) => (
          <div key={ln.key}>
            {ln.label ? <h3 className="mb-1 text-xs font-semibold uppercase muted">{ln.label}</h3> : null}
            <div className="flex gap-3 overflow-x-auto pb-2">
              {cols.map((s) => (
                <Column key={s.id} status={s} lane={ln.key} space={space} sprintId={sprintFilter !== "all" && sprintFilter !== "none" ? sprintFilter : null}
                  tasks={tasks.filter((t) => t.status_id === s.id && ln.match(t))} total={tasks.filter((t) => t.status_id === s.id).length} statuses={statuses} laneFields={ln.fields} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Column({ status, lane, tasks, total, statuses, space, sprintId, laneFields }: {
  status: WorkflowStatus; lane: string; tasks: Task[]; total: number; statuses: WorkflowStatus[]; space: Space; sprintId: string | null; laneFields: Record<string, unknown>;
}) {
  const id = `col:${status.id}:${lane}`;
  const { setNodeRef, isOver } = useDroppable({ id, data: { container: id } });
  const { openQuickAdd } = useUi();
  const over = status.wip_limit != null && total > status.wip_limit;
  const pts = tasks.reduce((s, t) => s + (t.story_points ?? 0), 0);
  return (
    <section aria-label={status.name} className={cx("flex w-72 shrink-0 flex-col rounded-xl bg-black/[0.03] p-2 dark:bg-white/[0.03]", isOver && "ring-2 ring-brand-500")}>
      <header className="mb-2 flex items-center justify-between px-1">
        <h3 className={cx("text-sm font-semibold", over && "text-red-600")}>
          {status.name} <span className="font-normal muted">{total}{status.wip_limit != null ? `/${status.wip_limit}` : ""}</span>
          {over ? <span className="ml-1 text-xs" role="img" aria-label="Over WIP limit">⚠</span> : null}
        </h3>
        <div className="flex items-center gap-1">
          {pts ? <span className="text-xs muted">{pts} pts</span> : null}
          <button type="button" aria-label={`Add to ${status.name}`} className="rounded px-1 text-sm muted hover:bg-black/5"
            onClick={() => openQuickAdd({ space_id: space.id, status_id: status.id, sprint_id: sprintId, ...laneFields })}>＋</button>
        </div>
      </header>
      <div ref={setNodeRef} className="flex min-h-24 flex-1 flex-col gap-2">
        <SortableContext id={id} items={tasks.map((t) => `task:${t.id}`)} strategy={verticalListSortingStrategy}>
          {tasks.map((t) => <Card key={t.id} t={t} container={id} statuses={statuses} />)}
        </SortableContext>
      </div>
    </section>
  );
}

function Card({ t, container, statuses }: { t: Task; container: string; statuses: WorkflowStatus[] }) {
  const { data, apply } = useStore();
  const { openTask } = useUi();
  const tz = tzOf(data);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `task:${t.id}`, data: { type: "task", task: t, container } });
  const kids = data.tasks.filter((x) => x.parent_task_id === t.id && !x.deleted_at);
  const sprints = data.sprints.filter((s) => s.space_id === t.space_id && s.status !== "closed");
  const assignee = personName(data, t.assignee_person_id);
  return (
    <article ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} {...attributes} {...listeners}
      aria-label={t.title}
      className={cx("panel cursor-grab touch-none p-2 text-sm shadow-sm hover:shadow", isDragging && "opacity-40", t.category === "done" && "opacity-70")}>
      <div className="flex items-start gap-1">
        <button type="button" className={cx("min-w-0 flex-1 text-left hover:underline", t.category === "done" && "line-through")}
          onClick={() => openTask(t.id)} onPointerDown={(e) => e.stopPropagation()}>{t.title}</button>
        <div onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <Menu label="⋯" items={[
            ...statuses.filter((s) => s.id !== t.status_id).map((s) => ({ label: `Move to ${s.name}`, onClick: () => apply([{ op: "update", entity: "task", id: t.id, fields: { status_id: s.id } }], { label: `${t.title} → ${s.name}` }) })),
            "sep" as const,
            ...sprints.filter((s) => s.id !== t.sprint_id).map((s) => ({ label: `To ${s.name}`, onClick: () => apply([{ op: "update", entity: "task", id: t.id, fields: { sprint_id: s.id } }], { label: `Into ${s.name}` }) })),
            ...(t.sprint_id ? [{ label: "Back to backlog", onClick: () => apply([{ op: "update", entity: "task", id: t.id, fields: { sprint_id: null } }], { label: "To backlog" }) }] : []),
            ...PRIORITIES.filter((p) => p !== t.priority).map((p: Priority) => ({ label: `Priority ${p}`, onClick: () => apply([{ op: "update", entity: "task", id: t.id, fields: { priority: p } }]) })),
          ]} />
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        <PriorityBadge p={t.priority} />
        {t.item_type !== "task" ? <Badge>{t.item_type}</Badge> : null}
        {t.story_points != null ? <Badge title="Story points">{t.story_points} pts</Badge> : null}
        {kids.length ? <Badge title="Sub-tasks">{kids.filter((k) => k.category === "done").length}/{kids.length}</Badge> : null}
        {t.due_at ? <span className={cx("text-[11px]", isTaskOverdue(t, tz) ? "font-medium text-red-600" : "muted")}>{formatDue(t.due_at, t.due_has_time, tz)}</span> : null}
        {assignee ? <span className="ml-auto rounded-full bg-brand-100 px-1.5 text-[10px] font-semibold text-brand-700" title={assignee}>{assignee.split(" ").map((w) => w[0]).join("").slice(0, 2)}</span> : null}
        {t.category === "waiting" && t.waiting_person_id ? <span className="text-[11px] text-amber-700">⏳ {personName(data, t.waiting_person_id)}</span> : null}
      </div>
    </article>
  );
}
