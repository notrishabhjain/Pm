"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useDndMonitor, useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useStore } from "@/lib/data/store";
import { personName, tzOf } from "@/lib/data/select";
import { addDays, formatDue, todayIn, toZoned } from "@/lib/dates";
import { ranksAfter } from "@/lib/rank";
import { mySections, SECTION_LABEL, TODAY_SECTIONS, UPCOMING_SECTIONS, type Section } from "@/lib/myTasks";
import type { Op, Task } from "@/lib/types";
import { useUi } from "@/components/shell/ui-state";
import { DraggableTaskRow, SortableTaskRow, TaskLine } from "@/components/task/TaskRow";
import { usePhoneSync } from "@/lib/data/phoneSync";
import { Button, cx, Empty, Icon, PageHeader, Spinner, Tabs } from "@/components/ui";

type View = "today" | "upcoming" | "done";

/**
 * Tasks: what you have said yes to, the same three views as on the phone.
 * What needs your yes is on Confirm, what others owe you is on Waiting.
 */
export default function TasksHome() {
  const { data, apply, loading } = useStore();
  const { openAi } = useUi();
  const phone = usePhoneSync();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const [view, setView] = useState<View>("today");

  const sections = useMemo(() => mySections(data.tasks, tz), [data.tasks, tz]);
  const done = useMemo(() => data.tasks.filter((t) => t.category === "done" && !t.deleted_at && t.item_type !== "epic")
    .sort((a, b) => (b.done_at ?? b.updated_at).localeCompare(a.done_at ?? a.updated_at)).slice(0, 100), [data.tasks]);
  // what you promised and did not make a task of: due in the next two days
  const promises = data.commitments.filter((c) => c.source_type !== "task" && c.direction === "owe" && ["open", "at_risk", "renegotiated"].includes(c.status)
    && c.due_at && toZoned(c.due_at, tz).date <= addDays(today, 2));

  // drag to reorder today's tasks
  useDndMonitor({
    onDragEnd(e) {
      const t = e.active.data.current?.task as Task | undefined;
      const over = e.over?.data.current?.task as Task | undefined;
      const list = sections.today;
      if (!t || !over || t.id === over.id) return;
      const from = list.findIndex((x) => x.id === t.id), to = list.findIndex((x) => x.id === over.id);
      if (from < 0 || to < 0) return;
      const ordered = list.filter((x) => x.id !== t.id);
      ordered.splice(to, 0, t);
      const ranks = ranksAfter(null, ordered.length);
      void apply(ordered.flatMap((x, i) => (x.focus_rank === ranks[i] ? [] : [{ op: "update", entity: "task", id: x.id, fields: { focus_rank: ranks[i] } } as Op])), { label: "Reordered" });
    },
  });
  const { setNodeRef } = useDroppable({ id: "day", data: { type: "day" } });

  if (loading) return <Spinner />;

  const count = (keys: Section[]) => keys.reduce((n, k) => n + sections[k].length, 0);
  const sync = phone.data;
  const shown = view === "today" ? TODAY_SECTIONS : UPCOMING_SECTIONS;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="My tasks" actions={<Button tone="ghost" onClick={() => openAi({ action: "plan_day" })}><Icon name="sparkles" /> Plan my day</Button>} />

      {sync && !sync.connected && !sync.paused ? (
        <Link href="/settings?tab=sync" className="mb-5 block rounded-lg bg-warn-soft px-5 py-4 text-base">
          TaskMind on your phone is not connected yet. <span className="underline">Connect it in Settings</span>.
        </Link>
      ) : null}

      <Tabs label="Which tasks" value={view} onChange={setView} tabs={[
        { id: "today", label: `Today${count(TODAY_SECTIONS) ? ` · ${count(TODAY_SECTIONS)}` : ""}` },
        { id: "upcoming", label: `Upcoming${count(UPCOMING_SECTIONS) ? ` · ${count(UPCOMING_SECTIONS)}` : ""}` },
        { id: "done", label: "Done" },
      ]} />

      {view === "done" ? (
        done.length ? <div className="panel p-3">{done.map((t) => <TaskLine key={t.id} t={t} />)}</div> : <Empty>Tasks you tick off appear here.</Empty>
      ) : (
        <div className="space-y-6">
          {shown.map((key) => (sections[key].length ? (
            <section key={key} aria-label={SECTION_LABEL[key]}>
              <h2 className={cx("mb-2 text-lg font-semibold", key === "late" && "text-bad")}>
                {SECTION_LABEL[key]}<span className="ml-2 text-base font-normal muted">{sections[key].length}</span>
              </h2>
              {key === "today" ? (
                <div ref={setNodeRef} className="panel p-3">
                  <SortableContext items={sections.today.map((t) => `task:${t.id}`)} strategy={verticalListSortingStrategy}>
                    {sections.today.map((t) => <SortableTaskRow key={t.id} t={t} container="day" />)}
                  </SortableContext>
                </div>
              ) : (
                <div className="panel p-3">{sections[key].map((t) => <DraggableTaskRow key={t.id} t={t} />)}</div>
              )}
            </section>
          ) : null))}
          {!count(shown) ? <Empty>{view === "today" ? "Nothing due today. Upcoming holds the rest." : "Nothing coming up."}</Empty> : null}
          {view === "today" && promises.length ? (
            <section aria-label="Promises due soon">
              <h2 className="mb-2 text-lg font-semibold">Promises due soon<span className="ml-2 text-base font-normal muted">{promises.length}</span></h2>
              <ul className="panel divide-y line px-3">
                {promises.map((c) => (
                  <li key={c.id}>
                    <Link href={`/commitments?id=${c.id}`} className="block px-2 py-3 text-base hover:bg-surface-2">
                      <span className="block font-semibold leading-snug">{c.what}</span>
                      <span className="text-sm muted">{[personName(data, c.person_id) && `to ${personName(data, c.person_id)}`, c.due_at && formatDue(c.due_at, false, tz)].filter(Boolean).join(" · ")}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
