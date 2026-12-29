"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useStore } from "@/lib/data/store";
import { isOpenTask, tzOf } from "@/lib/data/select";
import { dayBlocks, freeSlots, hhmm, type FreeSlot } from "@/lib/agenda";
import { minutesLabel } from "@/lib/plan";
import { formatTime } from "@/lib/dates";
import type { Task } from "@/lib/types";
import { Button, Card, cx, Empty, Icon, IconButton, Select } from "@/components/ui";

/**
 * FR-PLN-2: the day's time blocks, the free time between them,
 * and a way to block time for a task in a free slot.
 */
export function DayAgenda({ day, focus }: { day: string; focus: Task[] }) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const clock24 = data.profile?.clock24;
  const timed = useMemo(() => dayBlocks(day, data.tasks, tz), [day, data.tasks, tz]);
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
    <Card title="Agenda" actions={<Link href="/calendar" className="text-sm text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline">Calendar</Link>}>
      {!timed.length && !free.length ? <Empty>No time blocked today.</Empty> : null}
      <ul className="space-y-1 text-base">
        {timed.map((a) => (
          <li key={a.id} className="rj-hue-rose flex items-center gap-2 rounded-md bg-hue-soft py-2 pl-4 pr-1">
            <span className="min-w-0 flex-1 break-words font-semibold leading-snug">{a.title}<span className="block text-sm font-normal muted">{t(a.start)} to {t(a.end)}</span></span>
            <IconButton icon="x" label={`Remove block for ${a.title}`}
              onClick={() => apply([{ op: "update", entity: "task", id: a.id, fields: { block_start: null, block_min: null } }], { label: "Block removed" })} />
          </li>
        ))}
      </ul>
      {free.length ? (
        <div className="mt-3">
          <div className="mb-1 text-sm font-semibold muted">Free time</div>
          <div className="flex flex-wrap gap-2">
            {free.map((f) => (
              <button key={f.start} type="button" onClick={() => setSlot(slot?.start === f.start ? null : f)}
                className={cx("min-h-11 rounded-full px-4 text-sm font-semibold", slot?.start === f.start ? "bg-brand-soft text-brand" : "bg-surface-2")}>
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
