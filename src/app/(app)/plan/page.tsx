"use client";

import { useMemo, useState } from "react";
import { useDndMonitor, useDroppable } from "@dnd-kit/core";
import { useStore } from "@/lib/data/store";
import { isOpenTask, tzOf } from "@/lib/data/select";
import { addDays, startOfWeek, todayIn } from "@/lib/dates";
import { minutesLabel, plannedDay, weekLoad, type DayLoad } from "@/lib/plan";
import { compareRank } from "@/lib/rank";
import type { Space, Task, WeeklyOutcome } from "@/lib/types";
import { DraggableTaskRow } from "@/components/task/TaskRow";
import { Button, Card, cx, Empty, Input, PageHeader, Select, Spinner, Stat } from "@/components/ui";

/**
 * FR-PRI-5: the week. Each project's top outcomes, and estimated minutes per
 * day against working hours. Over capacity shows the overage; nothing is blocked.
 */
export default function PlanPage() {
  const { data, apply, loading } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const [week, setWeek] = useState(() => startOfWeek(today, data.profile?.week_start ?? 1));
  const load = useMemo(() => weekLoad(week, data.tasks, data.profile?.working_hours, tz), [week, data.tasks, data.profile?.working_hours, tz]);
  const unplanned = useMemo(() => data.tasks.filter((t) => isOpenTask(t) && t.item_type !== "epic" && !plannedDay(t, tz)).sort(compareRank).slice(0, 60), [data.tasks, tz]);
  const projects = data.spaces.filter((s) => !s.archived_at && s.kind === "project" && ["active", "planned"].includes(s.status)).sort(compareRank);

  useDndMonitor({
    onDragEnd(e) {
      const t = e.active.data.current?.task as Task | undefined;
      const od = e.over?.data.current as { type?: string; day?: string | null } | undefined;
      if (!t || od?.type !== "planday") return;
      void apply([{ op: "update", entity: "task", id: t.id, fields: { planned_for: od.day ?? null } }], { label: od.day ? `Planned for ${od.day}` : "Unplanned" });
    },
  });

  if (loading) return <Spinner />;
  const weekEnd = addDays(week, 6);
  return (
    <div>
      <PageHeader title="Week plan" sub={`${new Date(week).toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${new Date(weekEnd).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`}
        actions={<>
          <Button aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}>←</Button>
          <Button onClick={() => setWeek(startOfWeek(today, data.profile?.week_start ?? 1))}>This week</Button>
          <Button aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}>→</Button>
        </>} />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Available" value={minutesLabel(load.available)} />
        <Stat label="Planned" value={minutesLabel(load.planned)} />
        <Stat label="Over capacity" value={load.over ? minutesLabel(load.over) : "—"} tone={load.over ? "red" : "green"} />
        <Stat label="Without estimate" value={load.unestimated} tone={load.unestimated ? "amber" : undefined} />
      </div>
      {load.unestimated ? <p className="-mt-2 mb-4 text-xs muted">Tasks without an estimate count as 30 minutes.</p> : null}

      <h2 className="mb-2 text-sm font-semibold">Outcomes this week</h2>
      <div className="mb-6 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {projects.map((s) => <Outcomes key={s.id} week={week} space={s} />)}
        <Outcomes week={week} space={null} />
      </div>

      <h2 className="mb-2 text-sm font-semibold">Days <span className="font-normal muted max-sm:hidden">· drag tasks onto a day</span></h2>
      <div className="grid gap-2 md:grid-cols-7">
        {load.days.map((d) => <PlanDay key={d.day} d={d} today={today} />)}
      </div>

      <div className="mt-6">
        <UnplannedDrop>
          <Card title={`Not planned (${unplanned.length}${unplanned.length === 60 ? "+" : ""})`} actions={<span className="text-xs muted">No planned or due date</span>}>
            {unplanned.length ? unplanned.map((t) => <DraggableTaskRow key={t.id} t={t} />) : <Empty>Everything open has a day.</Empty>}
          </Card>
        </UnplannedDrop>
      </div>
    </div>
  );
}

function PlanDay({ d, today }: { d: DayLoad; today: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: `planday:${d.day}`, data: { type: "planday", day: d.day } });
  const pct = d.available ? Math.min(100, Math.round((d.planned / d.available) * 100)) : d.planned ? 100 : 0;
  const date = new Date(`${d.day}T12:00:00`);
  return (
    <section ref={setNodeRef} aria-label={date.toDateString()} className={cx("panel min-h-16 p-1.5 md:min-h-40", d.day === today && "ring-2 ring-brand-500", isOver && "bg-brand-50 dark:bg-white/10")}>
      <div className="mb-1 flex items-baseline justify-between text-xs">
        <span className="font-medium">{date.toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}</span>
        <span className={cx("tabular-nums", d.over ? "font-medium text-red-600" : "muted")}>{minutesLabel(d.planned)} / {minutesLabel(d.available)}</span>
      </div>
      <div className="mb-1 h-1.5 overflow-hidden rounded bg-black/10 dark:bg-white/10" aria-hidden>
        <div className={cx("h-full", d.over ? "bg-red-500" : "bg-brand-500")} style={{ width: `${pct}%` }} />
      </div>
      {d.over ? <p className="mb-1 text-[11px] text-red-600">{minutesLabel(d.over)} over</p> : null}
      {d.tasks.map((t) => <DraggableTaskRow key={t.id} t={t} showSpace={false} compact />)}
    </section>
  );
}

function UnplannedDrop({ children }: { children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: "planday:none", data: { type: "planday", day: null } });
  return <div ref={setNodeRef} className={cx("rounded-xl", isOver && "ring-2 ring-brand-500")}>{children}</div>;
}

function Outcomes({ week, space }: { week: string; space: Space | null }) {
  const { data, apply } = useStore();
  const plan = data.weeklyPlans.find((p) => p.week_start === week && (p.space_id ?? null) === (space?.id ?? null));
  const outcomes = plan?.outcomes ?? [];
  const [text, setText] = useState("");
  const tasks = data.tasks.filter((t) => isOpenTask(t) && (t.space_id ?? null) === (space?.id ?? null) && t.item_type !== "subtask");
  const save = (next: WeeklyOutcome[], label?: string) => apply([plan
    ? { op: "update", entity: "weekly_plan", id: plan.id, fields: { outcomes: next } }
    : { op: "create", entity: "weekly_plan", fields: { week_start: week, space_id: space?.id ?? null, outcomes: next } }], { label: label ?? "Saved", quiet: !label });
  const add = async () => {
    if (!text.trim()) return;
    if (await save([...outcomes, { text: text.trim() }], "Outcome added")) setText("");
  };
  return (
    <Card title={<span className="flex items-center gap-2">{space ? <span className="h-2.5 w-2.5 rounded-sm" style={{ background: space.colour }} aria-hidden /> : null}{space?.name ?? "Personal and other"}</span>}
      actions={outcomes.length > 3 ? <span className="text-xs text-amber-600">More than 3 is a lot</span> : null}>
      <ul className="space-y-1">
        {outcomes.map((o, i) => (
          <li key={i} className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={!!o.done} aria-label={`Done: ${o.text}`} onChange={(e) => save(outcomes.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)), e.target.checked ? "Outcome done" : undefined)} />
            <span className={cx("min-w-0 flex-1 truncate", o.done && "line-through muted")}>{o.text}{!o.done && o.task_id && data.tasks.find((t) => t.id === o.task_id)?.category === "done" ? <span className="ml-1 text-xs text-green-600">task done</span> : null}</span>
            <Select aria-label="Linked task" className="max-w-32 py-0.5 text-xs" value={o.task_id ?? ""} onChange={(e) => save(outcomes.map((x, j) => (j === i ? { ...x, task_id: e.target.value || null } : x)))}>
              <option value="">No task</option>
              {tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </Select>
            <button type="button" aria-label={`Remove ${o.text}`} className="text-xs muted" onClick={() => save(outcomes.filter((_, j) => j !== i), "Outcome removed")}>✕</button>
          </li>
        ))}
      </ul>
      {!outcomes.length ? <p className="text-xs muted">What must be true by the end of the week?</p> : null}
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Input className="min-w-0 flex-1" placeholder="Add an outcome" value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" disabled={!text.trim()}>Add</Button>
      </form>
    </Card>
  );
}

