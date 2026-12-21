"use client";

import { useState } from "react";
import Link from "next/link";
import { useDndMonitor, useDroppable } from "@dnd-kit/core";
import { useStore } from "@/lib/data/store";
import { isOpenTask, tzOf } from "@/lib/data/select";
import { addDays, addMonths, dueToIso, endOfMonth, formatTime, startOfMonth, startOfWeek, todayIn, toZoned } from "@/lib/dates";
import { supabase } from "@/lib/supabase";
import type { CalendarEvent, Task } from "@/lib/types";
import { useUi } from "@/components/shell/ui-state";
import { DraggableTaskRow } from "@/components/task/TaskRow";
import { Button, Check, cx, Modal, PageHeader, Tabs } from "@/components/ui";

/** Calendar (FR-CAL-1..3, FR-PLN-2): meetings, time blocks, tasks, promises and deliverables by date; drag to reschedule. */
export default function CalendarPage() {
  const { data, apply } = useStore();
  const [event, setEvent] = useState<CalendarEvent | null>(null);
  const colourOf = (e: CalendarEvent) => data.calendarSources.find((s) => s.id === e.source_id)?.colour ?? "#64748b";
  const eventsOn = (d: string) => data.events.filter((e) => toZoned(e.starts_at, tz).date <= d && (toZoned(e.ends_at, tz).date > d || (toZoned(e.starts_at, tz).date === d)))
    .sort((a, b) => Number(b.all_day) - Number(a.all_day) || a.starts_at.localeCompare(b.starts_at));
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
  const comOn = (d: string) => data.commitments.filter((c) => ["open", "at_risk", "renegotiated"].includes(c.status) && c.due_at && toZoned(c.due_at, tz).date === d);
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
        <Button onClick={() => step(-1)} aria-label="Previous">←</Button>
        <Button onClick={() => setAnchor(today)}>Today</Button>
        <Button onClick={() => step(1)} aria-label="Next">→</Button>
      </>} />
      <Tabs label="View" value={mode} onChange={setMode} tabs={[{ id: "week", label: "Week" }, { id: "month", label: "Month" }]} />
      <div className={cx("grid gap-2", mode === "week" ? "grid-cols-1 md:grid-cols-7" : "grid-cols-7")}>
        {days.map((d) => (
          <Day key={d} day={d} today={today} dim={mode === "month" && d.slice(5, 7) !== anchor.slice(5, 7)} compact={mode === "month"}>
            {eventsOn(d).slice(0, mode === "month" ? 2 : 20).map((e) => (
              <button key={e.id} type="button" onClick={() => setEvent(e)} className="block w-full truncate rounded border-l-2 bg-black/[0.04] px-1 text-left text-[11px] hover:bg-black/10 dark:bg-white/5" style={{ borderColor: colourOf(e) }}>
                {e.all_day ? "" : `${formatTime(toZoned(e.starts_at, tz).time, data.profile?.clock24)} `}{e.title}
              </button>
            ))}
            {mode === "month" && eventsOn(d).length > 2 ? <span className="block text-[11px] muted">+{eventsOn(d).length - 2} meetings</span> : null}
            {mode === "week" ? blocksOn(d).map((t) => (
              <button key={`b${t.id}`} type="button" onClick={() => openTask(t.id)} className="block w-full truncate rounded bg-brand-50 px-1 text-left text-[11px] text-brand-800 dark:bg-brand-900/30 dark:text-brand-100">
                ⏱ {formatTime(toZoned(t.block_start!, tz).time, data.profile?.clock24)} {t.title}
              </button>
            )) : null}
            {delOn(d).map((x) => <Link key={x.id} href={`/s/${x.space_id}?tab=deliverables`} className="block truncate rounded bg-brand-100 px-1 text-[11px] text-brand-800">◆ {x.name}</Link>)}
            {comOn(d).map((c) => <Link key={c.id} href={`/commitments?id=${c.id}`} className="block truncate rounded bg-amber-100 px-1 text-[11px] text-amber-900">{c.direction === "owe" ? "I owe" : "Owed"}: {c.what}</Link>)}
            {mode === "week"
              ? tasksOn(d).map((t) => <DraggableTaskRow key={t.id} t={t} showSpace={false} compact extra={t.due_has_time ? <span className="text-[10px] muted">{formatTime(toZoned(t.due_at!, tz).time, data.profile?.clock24)}</span> : null} />)
              : (() => {
                const ts = tasksOn(d);
                return <>
                  {ts.slice(0, 3).map((t) => <button key={t.id} type="button" onClick={() => openTask(t.id)} className="block w-full truncate text-left text-[11px] hover:underline">{t.title}</button>)}
                  {ts.length > 3 ? <span className="text-[11px] muted">+{ts.length - 3} more</span> : null}
                </>;
              })()}
          </Day>
        ))}
      </div>
      {!data.calendarSources.length ? <p className="mt-3 text-xs muted">Add your work calendar&apos;s ICS link in <Link href="/settings?tab=calendar" className="text-brand-600">Settings → Calendar</Link> to see meetings here.</p> : null}
      {event ? <EventDialog e={data.events.find((x) => x.id === event.id) ?? event} onClose={() => setEvent(null)} /> : null}
    </div>
  );
}

/** One meeting: when, who, and its prep and follow-up prompts (FR-MTG-4). */
function EventDialog({ e, onClose }: { e: CalendarEvent; onClose: () => void }) {
  const { data, reload, toast } = useStore();
  const tz = tzOf(data);
  const c24 = data.profile?.clock24;
  const s = toZoned(e.starts_at, tz), en = toZoned(e.ends_at, tz);
  const note = data.notes.find((n) => n.calendar_event_id === e.id && !n.deleted_at);
  const set = async (fields: Partial<Pick<CalendarEvent, "prep_prompt" | "agreed_prompt">>) => {
    const { error } = await supabase.from("pm_calendar_event").update(fields).eq("id", e.id);
    if (error) toast({ text: error.message, tone: "error" });
    await reload();
  };
  return (
    <Modal open onClose={onClose} title={e.title} footer={<>
      <Link href={`/prep?event=${e.id}`} className="rounded-lg border line px-3 py-1.5 text-sm hover:bg-black/5">Prep sheet</Link>
      <Link href={`/notes?event=${e.id}`} className="rounded-lg border line px-3 py-1.5 text-sm hover:bg-black/5">{note ? "Open notes" : "Take notes"}</Link>
      <span className="flex-1" />
      <Button onClick={onClose}>Close</Button>
    </>}>
      <div className="space-y-2 text-sm">
        <p>{e.all_day ? `${s.date} · all day` : `${s.date} · ${formatTime(s.time, c24)}–${formatTime(en.time, c24)}`}</p>
        {e.location ? <p className="muted">{e.location}</p> : null}
        {e.attendees.length ? <p className="text-xs muted">With {e.attendees.slice(0, 12).join(", ")}{e.attendees.length > 12 ? ` and ${e.attendees.length - 12} more` : ""}</p> : null}
        <div className="space-y-1 border-t line pt-2">
          <Check label="Remind me to prepare (30 minutes before)" checked={e.prep_prompt} onChange={(v) => set({ prep_prompt: v })} />
          <Check label="Ask me what was agreed, after it ends" checked={e.agreed_prompt} onChange={(v) => set({ agreed_prompt: v })} />
          {!data.profile?.meeting_prompts.prep && !data.profile?.meeting_prompts.agreed ? <p className="text-xs muted">Meeting prompts are off in Settings → Calendar.</p> : null}
        </div>
      </div>
    </Modal>
  );
}

function Day({ day, today, dim, compact, children }: { day: string; today: string; dim?: boolean; compact?: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${day}`, data: { type: "day", day } });
  const d = new Date(`${day}T12:00:00`);
  return (
    <section ref={setNodeRef} aria-label={d.toDateString()}
      className={cx("panel p-1.5", compact ? "min-h-20" : "min-h-12 md:min-h-64", day === today && "ring-2 ring-brand-500", dim && "opacity-50", isOver && "bg-brand-50 dark:bg-white/10")}>
      <div className="mb-1 text-xs font-medium">{compact ? d.getDate() : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}</div>
      <div className="space-y-0.5">{children}</div>
    </section>
  );
}
