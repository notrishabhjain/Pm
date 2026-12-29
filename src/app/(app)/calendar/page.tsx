"use client";

import { useState } from "react";
import Link from "next/link";
import { useDndMonitor, useDroppable } from "@dnd-kit/core";
import { useStore } from "@/lib/data/store";
import { isOpenTask, tzOf } from "@/lib/data/select";
import { addDays, addMonths, dueToIso, endOfMonth, formatTime, startOfMonth, startOfWeek, todayIn, toZoned } from "@/lib/dates";
import type { Task } from "@/lib/types";
import { useUi } from "@/components/shell/ui-state";
import { DraggableTaskRow } from "@/components/task/TaskRow";
import { Button, cx, Icon, PageHeader, Tabs } from "@/components/ui";

/** Calendar (FR-CAL-1..3, FR-PLN-2): time blocks, tasks, promises and deliverables by date; drag to reschedule. */
export default function CalendarPage() {
  const { data, apply } = useStore();
  const blocksOn = (d: string) => data.tasks.filter((t) => !t.deleted_at && t.block_start && t.block_min && toZoned(t.block_start, tz).date === d && t.category !== "dropped");
  const { openTask } = useUi();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const ws = data.profile?.week_start ?? 1;
  const [mode, setMode] = useState<"week" | "month">("week");
  const [anchor, setAnchor] = useState(today);

  const from = mode === "week" ? startOfWeek(anchor, ws) : startOfWeek(startOfMonth(anchor), ws);
  const to = mode === "week" ? addDays(from, 6) : addDays(startOfWeek(endOfMonth(anchor), ws), 6);
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);

  const tasksOn = (d: string) => data.tasks.filter((t) => isOpenTask(t) && t.due_at && toZoned(t.due_at, tz).date === d)
    .sort((a, b) => (a.due_at! < b.due_at! ? -1 : 1));
  const comOn = (d: string) => data.commitments.filter((c) => c.source_type !== "task" && ["open", "at_risk", "renegotiated"].includes(c.status) && c.due_at && toZoned(c.due_at, tz).date === d);
  const delOn = (d: string) => data.deliverables.filter((x) => !["accepted", "dropped", "delivered"].includes(x.status) && x.due_at && toZoned(x.due_at, tz).date === d);

  useDndMonitor({
    onDragEnd(e) {
      const t = e.active.data.current?.task as Task | undefined;
      const od = e.over?.data.current as { type?: string; day?: string } | undefined;
      if (!t || od?.type !== "day" || !od.day) return;
      const time = t.due_has_time && t.due_at ? toZoned(t.due_at, tz).time : null;
      void apply([{ op: "update", entity: "task", id: t.id, fields: dueToIso(od.day, time, tz) }], { label: `Moved to ${od.day}` });
    },
  });

  const step = (n: number) => setAnchor(mode === "week" ? addDays(anchor, 7 * n) : addMonths(anchor, n));
  const title = mode === "week"
    ? `${new Date(from).toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${new Date(to).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`
    : new Date(anchor).toLocaleDateString(undefined, { month: "long", year: "numeric" });

  return (
    <div>
      <PageHeader title="Calendar" sub={title} actions={<>
        <Button onClick={() => step(-1)} aria-label="Previous"><Icon name="chevron-left" /></Button>
        <Button onClick={() => setAnchor(today)}>Today</Button>
        <Button onClick={() => step(1)} aria-label="Next"><Icon name="chevron-right" /></Button>
      </>} />
      <Tabs label="View" value={mode} onChange={setMode} tabs={[{ id: "week", label: "Week" }, { id: "month", label: "Month" }]} />
      <div className={cx("grid gap-2", mode === "week" ? "grid-cols-1 lg:grid-cols-7" : "grid-cols-7")}>
        {days.map((d) => (
          <Day key={d} day={d} today={today} dim={mode === "month" && d.slice(5, 7) !== anchor.slice(5, 7)} compact={mode === "month"}>
            {mode === "week" ? blocksOn(d).map((t) => (
              <button key={`b${t.id}`} type="button" onClick={() => openTask(t.id)} className="rj-hue-rose block w-full break-words rounded-sm bg-hue-soft p-2 min-h-11 max-lg:py-3 text-left text-sm font-semibold text-hue">
                <Icon name="clock" className="size-4" /> {formatTime(toZoned(t.block_start!, tz).time, data.profile?.clock24)} {t.title}
              </button>
            )) : null}
            {delOn(d).map((x) => <Link key={x.id} href={`/s/${x.space_id}?tab=deliverables`} className="rj-hue-blue block break-words rounded-sm bg-hue-soft p-2 min-h-11 max-lg:py-3 text-sm font-semibold text-hue"><Icon name="package" className="size-4" /> {x.name}</Link>)}
            {comOn(d).map((c) => <Link key={c.id} href={`/commitments?id=${c.id}`} className="rj-hue-indigo block break-words rounded-sm bg-hue-soft p-2 min-h-11 max-lg:py-3 text-sm font-semibold text-hue">{c.direction === "owe" ? "I owe" : "Owed"}: {c.what}</Link>)}
            {mode === "week"
              ? tasksOn(d).map((t) => <DraggableTaskRow key={t.id} t={t} showSpace={false} compact extra={t.due_has_time ? <span className="text-sm muted">{formatTime(toZoned(t.due_at!, tz).time, data.profile?.clock24)}</span> : null} />)
              : (() => {
                const ts = tasksOn(d);
                return <>
                  {ts.slice(0, 3).map((t) => <button key={t.id} type="button" onClick={() => openTask(t.id)} className="block w-full truncate text-left text-sm hover:underline min-h-11 underline-offset-4">{t.title}</button>)}
                  {ts.length > 3 ? <span className="text-sm muted">+{ts.length - 3} more</span> : null}
                </>;
              })()}
          </Day>
        ))}
      </div>
    </div>
  );
}

function Day({ day, today, dim, compact, children }: { day: string; today: string; dim?: boolean; compact?: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${day}`, data: { type: "day", day } });
  const d = new Date(`${day}T12:00:00`);
  return (
    <section ref={setNodeRef} aria-label={d.toDateString()}
      className={cx("rounded-md bg-surface p-2", compact ? "min-h-20" : "min-h-12 lg:min-h-64", day === today && "ring-2 ring-brand", dim && "bg-transparent", isOver && "bg-brand-soft")}>
      <div className="mb-1 text-sm font-semibold">{compact ? d.getDate() : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}</div>
      <div className="space-y-1">{children}</div>
    </section>
  );
}
