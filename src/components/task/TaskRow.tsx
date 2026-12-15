"use client";

import { useDraggable } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { ReactNode } from "react";
import { formatDue } from "@/lib/dates";
import { useData } from "@/lib/data/store";
import { isTaskOverdue, spaceName, tzOf } from "@/lib/data/select";
import { useTaskActions } from "@/lib/data/actions";
import type { Task } from "@/lib/types";
import { describeRule } from "@/lib/recurrence";
import { useUi } from "../shell/ui-state";
import { Badge, CategoryBadge, cx, PriorityBadge } from "../ui";

export function TaskLine({ t, showSpace = true, extra, handle }: { t: Task; showSpace?: boolean; extra?: ReactNode; handle?: ReactNode }) {
  const data = useData();
  const { openTask } = useUi();
  const { complete } = useTaskActions();
  const tz = tzOf(data);
  const overdue = isTaskOverdue(t, tz);
  const done = t.category === "done" || t.category === "dropped";
  const kids = data.tasks.filter((x) => x.parent_task_id === t.id && !x.deleted_at);
  return (
    <div className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]">
      {handle}
      <input type="checkbox" aria-label={done ? `Reopen ${t.title}` : `Complete ${t.title}`} className="h-4 w-4 shrink-0 accent-brand-600"
        checked={t.category === "done"} onChange={() => complete(t)} />
      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openTask(t.id)}>
        <span className={cx("block truncate text-sm", done && "line-through muted")}>
          {t.item_type !== "task" && t.item_type !== "subtask" ? <span className="mr-1 text-[10px] uppercase muted">{t.item_type}</span> : null}
          {t.title}
        </span>
        {t.reason_line ? <span className="block truncate text-xs muted">{t.reason_line}</span> : null}
      </button>
      <div className="flex shrink-0 items-center gap-1.5">
        {extra}
        {t.category === "waiting" ? <CategoryBadge c="waiting" /> : null}
        {kids.length ? <Badge title="Sub-tasks done">{kids.filter((k) => k.category === "done").length}/{kids.length}</Badge> : null}
        {t.recurrence_rule ? <span title={describeRule(t.recurrence_rule) ?? ""} aria-label="Repeats" className="text-xs muted">↻</span> : null}
        {t.source_type === "taskmind" || data.tmLinks.some((l) => l.pm_task_id === t.id && l.state !== "unlinked") ? <span title="Synced with TaskMind" aria-label="Synced with TaskMind" className="text-xs text-brand-600">⇄</span> : null}
        {t.story_points != null ? <Badge title="Story points">{t.story_points}</Badge> : null}
        {showSpace ? <span className="hidden max-w-28 truncate text-xs muted sm:inline">{spaceName(data, t.space_id)}</span> : null}
        {t.due_at ? (
          <span className={cx("text-xs", overdue ? "font-medium text-red-600" : "muted")}>
            {formatDue(t.due_at, t.due_has_time, tz, new Date(), data.profile?.clock24)}
          </span>
        ) : null}
        <PriorityBadge p={t.priority} labels={data.profile?.priority_labels} />
      </div>
    </div>
  );
}

const Grip = (p: Record<string, unknown>) => (
  <button type="button" aria-label="Drag to move" className="cursor-grab touch-none px-0.5 text-xs muted opacity-40 group-hover:opacity-100" {...p}>⋮⋮</button>
);

/** A row that can be dragged onto a space, sprint, Focus or a board column. */
export function DraggableTaskRow({ t, showSpace, extra }: { t: Task; showSpace?: boolean; extra?: ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `task:${t.id}`, data: { type: "task", task: t } });
  return (
    <div ref={setNodeRef} className={cx(isDragging && "opacity-40")}>
      <TaskLine t={t} showSpace={showSpace} extra={extra} handle={<Grip {...attributes} {...listeners} />} />
    </div>
  );
}

/** A row in a ranked list (Focus, backlog). */
export function SortableTaskRow({ t, showSpace, extra, container }: { t: Task; showSpace?: boolean; extra?: ReactNode; container: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `task:${t.id}`, data: { type: "task", task: t, container } });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cx(isDragging && "opacity-40")}>
      <TaskLine t={t} showSpace={showSpace} extra={extra} handle={<Grip {...attributes} {...listeners} />} />
    </div>
  );
}
