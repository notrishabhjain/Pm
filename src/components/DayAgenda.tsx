"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useStore } from "@/lib/data/store";
import { isOpenTask, tzOf } from "@/lib/data/select";
import { dayAgenda, freeSlots, hhmm, type FreeSlot } from "@/lib/agenda";
import { minutesLabel } from "@/lib/plan";
import { formatTime } from "@/lib/dates";
import type { Task } from "@/lib/types";
import { Button, Card, cx, Empty, Select } from "@/components/ui";

/**
 * FR-PLN-2: the day's meetings and time blocks, the free time between them,
 * and a way to block time for a task in a free slot.
 */
export function DayAgenda({ day, focus }: { day: string; focus: Task[] }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const clock24 = data.profile?.clock24;
  const { allDay, timed } = useMemo(() => dayAgenda(day, data.events, data.tasks, tz), [day, data.events, data.tasks, tz]);
  const free = useMemo(() => freeSlots(day, timed, data.profile?.working_hours, tz), [day, timed, data.profile?.working_hours, tz]);
  const [slot, setSlot] = useState<FreeSlot | null>(null);
  const [taskId, setTaskId] = useState("");
  const t = (iso: string) => formatTime(hhmm(iso, tz), clock24);

  const candidates = useMemo(() => {
    const open = data.tasks.filter((x) => isOpenTask(x) && x.item_type !== "epic" && !x.block_start);
    const ids = new Set(focus.map((f) => f.id));
    return [...focus.filter((f) => !f.block_start), ...open.filter((x) => !ids.has(x.id)).slice(0, 40)];
  }, [data.tasks, focus]);

  const block = async () => {
    const task = data.tasks.find((x) => x.id === taskId);
    if (!slot || !task) return;
    const min = Math.max(5, Math.min(slot.minutes, task.estimate_min ?? 60, 720));
    await apply([{ op: "update", entity: "task", id: task.id, fields: { block_start: slot.start, block_min: min } }], { label: `Blocked ${minutesLabel(min)} for ${task.title}` });
    setSlot(null);
    setTaskId("");
  };

  return (
    <Card title="Your day" actions={<Link href="/calendar" className="text-xs text-brand-600">Calendar</Link>}>
      {allDay.map((e) => <div key={e.id} className="mb-1 rounded bg-black/5 px-2 py-1 text-xs dark:bg-white/10">{e.title} · all day</div>)}
      {!timed.length && !free.length ? <Empty>No meetings or blocks today.</Empty> : null}
      <ul className="space-y-1 text-sm">
        {timed.map((a) => (
          <li key={`${a.kind}:${a.id}`} className={cx("flex items-center gap-2 rounded-lg px-2 py-1", a.kind === "block" ? "bg-brand-50 dark:bg-brand-900/30" : "bg-black/5 dark:bg-white/5")}>
            <span className="w-24 shrink-0 text-xs muted">{t(a.start)}–{t(a.end)}</span>
            <span className="min-w-0 flex-1 truncate">{a.kind === "block" ? `⏱ ${a.title}` : a.title}</span>
            {a.kind === "event" ? (
              <>
                <Link href={`/prep?event=${a.id}`} className="text-xs text-brand-600">Prep</Link>
                <Link href={`/notes?event=${a.id}`} className="text-xs text-brand-600">Notes</Link>
              </>
            ) : (
              <button type="button" className="text-xs muted" aria-label={`Remove block for ${a.title}`}
                onClick={() => apply([{ op: "update", entity: "task", id: a.id, fields: { block_start: null, block_min: null } }], { label: "Block removed" })}>✕</button>
            )}
          </li>
        ))}
      </ul>
      {free.length ? (
        <div className="mt-3">
          <div className="mb-1 text-xs font-medium muted">Free time</div>
          <div className="flex flex-wrap gap-1.5">
            {free.map((f) => (
              <button key={f.start} type="button" onClick={() => setSlot(slot?.start === f.start ? null : f)}
                className={cx("rounded-full border px-2 py-0.5 text-xs", slot?.start === f.start ? "border-brand-500 bg-brand-50 dark:bg-brand-900/30" : "border-black/10 dark:border-white/15")}>
                {t(f.start)} · {minutesLabel(f.minutes)}
              </button>
            ))}
          </div>
          {slot ? (
            <div className="mt-2 flex gap-2">
              <Select aria-label="Task to block time for" value={taskId} onChange={(e) => setTaskId(e.target.value)} className="min-w-0 flex-1">
                <option value="">Block time for…</option>
                {candidates.map((c) => <option key={c.id} value={c.id}>{c.title}{c.estimate_min ? ` (${minutesLabel(c.estimate_min)})` : ""}</option>)}
              </Select>
              <Button size="sm" tone="primary" disabled={!taskId} onClick={block}>Block</Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
