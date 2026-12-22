"use client";

import { useMemo } from "react";
import { useDndMonitor, useDroppable } from "@dnd-kit/core";
import { useStore } from "@/lib/data/store";
import { isOpenTask, tzOf } from "@/lib/data/select";
import { addDays, formatDate, todayIn, toZoned } from "@/lib/dates";
import type { Priority, Space, Task } from "@/lib/types";
import { DraggableTaskRow } from "@/components/task/TaskRow";
import { cx, Empty } from "@/components/ui";

type Quad = "do" | "plan" | "soon" | "later";
const QUADS: { id: Quad; title: string; help: string; important: boolean; urgent: boolean }[] = [
  { id: "do", title: "Urgent and important", help: "Do these first", important: true, urgent: true },
  { id: "plan", title: "Important, not urgent", help: "Plan time for these", important: true, urgent: false },
  { id: "soon", title: "Urgent, not important", help: "Do quickly or hand over", important: false, urgent: true },
  { id: "later", title: "Neither", help: "Later, or drop", important: false, urgent: false },
];

const isImportant = (p: Priority) => p === "P0" || p === "P1";

/**
 * FR-PRI-4: the priority matrix. Importance is the priority (P0 and P1 are
 * important); urgency is the due date (overdue or due within two days).
 * Dragging an item to the other row changes its priority.
 */
export function Matrix({ space }: { space: Space }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const soon = addDays(today, 2);
  const open = useMemo(() => data.tasks.filter((t) => t.space_id === space.id && isOpenTask(t) && t.item_type !== "epic"), [data.tasks, space.id]);
  const isUrgent = (t: Task) => !!t.due_at && toZoned(t.due_at, tz).date <= soon;
  const quadOf = (t: Task): Quad => (isImportant(t.priority) ? (isUrgent(t) ? "do" : "plan") : (isUrgent(t) ? "soon" : "later"));

  useDndMonitor({
    onDragEnd(e) {
      const t = e.active.data.current?.task as Task | undefined;
      const over = String(e.over?.id ?? "");
      if (!t || !over.startsWith(`matrix:${space.id}:`)) return;
      const q = QUADS.find((x) => x.id === over.split(":")[2]);
      if (!q) return;
      if (q.important === isImportant(t.priority)) return; // only the row changes priority
      const priority: Priority = q.important ? "P1" : "P2";
      void apply([{ op: "update", entity: "task", id: t.id, fields: { priority } }], { label: `${t.title}: ${priority}` });
    },
  });

  return (
    <div>
      <p className="mb-3 text-sm muted">Important means priority P0 or P1. Urgent means overdue or due by {formatDate(soon)}. <span className="max-sm:hidden">Drag an item up or down to change its priority; change the due date to change its urgency.</span></p>
      <div className="grid gap-3 md:grid-cols-2">
        {QUADS.map((q) => <Quadrant key={q.id} spaceId={space.id} q={q} items={open.filter((t) => quadOf(t) === q.id)} />)}
      </div>
    </div>
  );
}

function Quadrant({ spaceId, q, items }: { spaceId: string; q: (typeof QUADS)[number]; items: Task[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: `matrix:${spaceId}:${q.id}`, data: { type: "matrix" } });
  return (
    <section ref={setNodeRef} aria-label={q.title} className={cx("panel min-h-40 p-2", isOver && "ring-2 ring-brand-500", q.id === "do" && "border-red-300 dark:border-red-800")}>
      <header className="mb-1 flex items-baseline gap-2 px-2">
        <h3 className="text-sm font-semibold">{q.title}</h3>
        <span className="text-xs muted">{q.help} · {items.length}</span>
      </header>
      {items.length ? items.map((t) => <DraggableTaskRow key={t.id} t={t} showSpace={false} />) : <Empty>Nothing here.</Empty>}
    </section>
  );
}
