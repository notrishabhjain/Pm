"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useDndMonitor, useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useStore } from "@/lib/data/store";
import { isOpenTask, isTaskOverdue, personName, tzOf } from "@/lib/data/select";
import { addDays, fmtClock, fmtLongDay, formatDue, hourIn, todayIn, toZoned, zoneShort } from "@/lib/dates";
import { ranksAfter } from "@/lib/rank";
import { suggest } from "@/lib/scoring";
import { carriedOver, dayOrder, dueNow, onDay, planFields, UNPLAN } from "@/lib/today";
import type { Commitment, Op, Task } from "@/lib/types";
import { useUi } from "@/components/shell/ui-state";
import { DraggableTaskRow, SortableTaskRow } from "@/components/task/TaskRow";
import { DayAgenda } from "@/components/DayAgenda";
import { NewFromPhone, TaskMindMaybes } from "@/components/InboxExtras";
import { newFromPhone, useMaybes } from "@/lib/data/maybes";
import { usePhoneSync } from "@/lib/data/phoneSync";
import { Button, cx, Empty, PageHeader, PriorityBadge, Spinner } from "@/components/ui";

/**
 * Today, in the same order as TaskMind's Today on the phone, so the two read
 * as one list:
 *   1. To decide            new tasks from the phone (Today, Later, Keep, Drop)
 *   2. Waiting for your yes  TaskMind's maybes
 *   3. Your day             planned for today, here or on the phone; drag to order
 *   4. Suggested            due today or late, and what scores highest, with why
 *   5. Waiting on           what others owe you, and promises due soon
 * The agenda sits on the right. Everything decided here reaches the phone.
 */
export default function TodayPage() {
  const { data, apply, loading } = useStore();
  const { openAi } = useUi();
  const maybes = useMaybes();
  const phone = usePhoneSync();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const now = new Date();

  const tasks = data.tasks;
  const day = useMemo(() => tasks.filter((t) => onDay(t, today)).sort(dayOrder), [tasks, today]);
  const dayIds = useMemo(() => new Set(day.map((t) => t.id)), [day]);
  const earlier = useMemo(() => tasks.filter((t) => carriedOver(t, today)).sort(dayOrder), [tasks, today]);
  const due = useMemo(() => tasks.filter((t) => dueNow(t, today, tz) && t.category !== "waiting")
    .sort((a, b) => (a.due_at! < b.due_at! ? -1 : 1)), [tasks, today, tz]);
  const toDecide = newFromPhone(tasks);
  const waiting = useMemo(() => tasks.filter((t) => isOpenTask(t) && t.category === "waiting" && !t.tm_inbox && !dayIds.has(t.id))
    .sort((a, b) => (a.chase_on ?? a.due_at ?? "9999") < (b.chase_on ?? b.due_at ?? "9999") ? -1 : 1), [tasks, dayIds]);
  const owed = data.commitments.filter((c) => c.direction === "owed" && ["open", "at_risk", "renegotiated"].includes(c.status)
    && ((c.chase_on && c.chase_on <= today) || (c.due_at && toZoned(c.due_at, tz).date <= today)));
  const oweSoon = data.commitments.filter((c) => c.direction === "owe" && ["open", "at_risk", "renegotiated"].includes(c.status)
    && c.due_at && toZoned(c.due_at, tz).date <= addDays(today, 2));

  // Suggested: due today or late first (each says so), then the scored picks, never twice
  const scored = useMemo(() => {
    // not what is already on the day or offered under "from earlier days"
    const candidates = tasks.filter((t) => isOpenTask(t) && !t.tm_inbox && t.category !== "waiting" && !dayIds.has(t.id) && !carriedOver(t, today));
    return suggest(candidates, [], {
      tz, spaces: data.spaces, links: data.links, people: data.people, commitments: data.commitments,
      openIds: new Set(candidates.map((t) => t.id)), weights: data.profile?.score_weights ?? undefined,
    }, dayIds, 8).filter((s) => s.kind === "task");
  }, [tasks, dayIds, today, tz, data.spaces, data.links, data.people, data.commitments, data.profile?.score_weights]);
  const suggestions: { t: Task; why: string }[] = [
    ...due.map((t) => ({ t, why: isTaskOverdue(t, tz, now) ? "Overdue" : "Due today" })),
    ...scored.filter((s) => !due.some((d) => d.id === s.item.id)).map((s) => ({ t: s.item as Task, why: s.reason })),
  ].slice(0, 6);

  const plan = (list: Task[], label: string) => {
    const ranks = ranksAfter(day.at(-1)?.focus_rank ?? null, list.length);
    return apply(list.map((t, i) => ({ op: "update", entity: "task", id: t.id, fields: { ...planFields(today, null), focus_rank: ranks[i] } }) as Op), { label });
  };

  // drag into Your day, or reorder within it
  useDndMonitor({
    onDragEnd(e) {
      const t = e.active.data.current?.task as Task | undefined;
      const over = e.over;
      if (!t || !over) return;
      if (!(over.id === "day" || over.data.current?.container === "day")) return;
      const overTask = over.data.current?.task as Task | undefined;
      const list = day.filter((x) => x.id !== t.id);
      let idx = overTask ? list.findIndex((x) => x.id === overTask.id) : list.length;
      if (idx < 0) idx = list.length;
      if (overTask && dayIds.has(t.id) && day.findIndex((x) => x.id === t.id) < day.findIndex((x) => x.id === overTask.id)) idx += 1;
      // give everything a rank, so a task the phone planned (no rank yet) keeps its place
      const ordered = [...list.slice(0, idx), t, ...list.slice(idx)];
      const ranks = ranksAfter(null, ordered.length);
      const ops: Op[] = ordered.flatMap((x, i) => (x.focus_rank === ranks[i] && x.id !== t.id ? [] : [{
        op: "update", entity: "task", id: x.id, fields: x.id === t.id && !dayIds.has(t.id) ? { ...planFields(today, null), focus_rank: ranks[i] } : { focus_rank: ranks[i] },
      } as Op]));
      void apply(ops, { label: dayIds.has(t.id) ? "Reordered" : `On your day: ${t.title}` });
    },
  });
  const { setNodeRef, isOver } = useDroppable({ id: "day", data: { type: "day" } });

  if (loading) return <Spinner />;

  const hr = hourIn(tz, now);
  const hello = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  const decideCount = toDecide.length + (maybes.data?.length ?? 0);
  const sync = phone.data;

  return (
    <div>
      <PageHeader title={`${hello}${data.profile?.display_name ? `, ${data.profile.display_name}` : ""}`}
        sub={`${fmtLongDay(now, tz)} · ${fmtClock(now, tz)} ${zoneShort(tz)}${decideCount ? ` · ${decideCount} to decide` : ""} · ${day.length} on your day`}
        actions={<Button onClick={() => openAi({ action: "plan_day" })}>✨ Plan my day</Button>} />

      {sync && !sync.connected && !sync.paused ? (
        <Link href="/settings?tab=sync" className="mb-4 block rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm dark:border-amber-700 dark:bg-amber-950/30">
          TaskMind on your phone is not connected yet, so its tasks are not shown here. <span className="underline">Connect it in Settings</span>.
        </Link>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          {/* 1. To decide */}
          {toDecide.length ? <NewFromPhone limit={3} /> : null}

          {/* 2. Waiting for your yes */}
          {maybes.data?.length ? (
            <Section title="Waiting for your yes" count={maybes.data.length}
              note="TaskMind was not sure these are tasks. Add or say no, here or on your phone.">
              <TaskMindMaybes limit={3} />
            </Section>
          ) : null}

          {/* 3. Your day */}
          <Section title="Your day" count={day.length} countLabel="left"
            note="Planned for today here or on your phone. Drag to put them in order; tick when done.">
            <div ref={setNodeRef} className={cx("panel min-h-16 p-1", isOver && "ring-2 ring-brand-500")}>
              <SortableContext items={day.map((t) => `task:${t.id}`)} strategy={verticalListSortingStrategy}>
                {day.map((t) => (
                  <SortableTaskRow key={t.id} t={t} container="day" extra={
                    <button type="button" aria-label={`Take ${t.title} off today`} title="Off today (stays on your list)"
                      className="rounded px-1 text-xs muted hover:bg-black/5"
                      onClick={() => apply([{ op: "update", entity: "task", id: t.id, fields: UNPLAN }], { label: "Off today" })}>✕</button>
                  } />
                ))}
              </SortableContext>
              {!day.length ? <Empty>Nothing planned yet. Add from Suggested below, drag a task here, or press ✨ Plan my day.</Empty> : null}
            </div>
            {earlier.length ? (
              <div className="mt-3 rounded-lg border line px-3 py-2">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">Still open from earlier days · {earlier.length}</span>
                  <span className="flex gap-1.5">
                    <Button size="sm" onClick={() => plan(earlier, `${earlier.length} moved to today`)}>All to today</Button>
                    <Button size="sm" tone="ghost" onClick={() => apply(earlier.map((t) => ({ op: "update", entity: "task", id: t.id, fields: UNPLAN }) as Op), { label: "Unplanned" })}>Unplan all</Button>
                  </span>
                </div>
                {earlier.slice(0, 5).map((t) => (
                  <DraggableTaskRow key={t.id} t={t} extra={<Button size="sm" onClick={() => plan([t], `Today: ${t.title}`)}>Today</Button>} />
                ))}
                {earlier.length > 5 ? <p className="px-2 text-xs muted">and {earlier.length - 5} more</p> : null}
              </div>
            ) : null}
          </Section>

          {/* 4. Suggested */}
          {suggestions.length ? (
            <Section title="Suggested" count={suggestions.length}
              note="Not planned yet. Add the ones that belong to today."
              action={<Button size="sm" onClick={() => plan(suggestions.map((s) => s.t), `${suggestions.length} added to today`)}>Add all</Button>}>
              <div className="panel p-1">
                {suggestions.map(({ t, why }) => (
                  <DraggableTaskRow key={t.id} t={t} extra={
                    <span className="flex items-center gap-1.5">
                      <span className={cx("hidden whitespace-nowrap text-xs sm:inline", why === "Overdue" ? "font-medium text-red-600" : "muted")}>{why}</span>
                      <Button size="sm" onClick={() => plan([t], `Today: ${t.title}`)} aria-label={`Add ${t.title} to today`}>＋ Today</Button>
                    </span>
                  } />
                ))}
              </div>
            </Section>
          ) : null}

          {/* 5. Waiting on */}
          {waiting.length || owed.length ? (
            <Section title="Waiting on" count={waiting.length + owed.length}
              more={waiting.length > 5 ? { href: "/tasks?list=waiting", label: "See all" } : undefined}>
              <div className="panel p-1">
                {waiting.slice(0, 5).map((t) => <DraggableTaskRow key={t.id} t={t} />)}
                {owed.map((c) => <CommitmentLine key={c.id} c={c} tz={tz} />)}
              </div>
            </Section>
          ) : null}
        </div>

        <div className="min-w-0 space-y-6">
          <DayAgenda day={today} focus={day} />
          {oweSoon.length ? (
            <Section title="Promises due soon" count={oweSoon.length}>
              <div className="panel p-1">{oweSoon.map((c) => <CommitmentLine key={c.id} c={c} tz={tz} />)}</div>
            </Section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** A section of Today: a heading with its count, a short note, and an optional link or action. */
function Section({ title, count, countLabel, note, more, action, children }: {
  title: string; count?: number; countLabel?: string; note?: string; more?: { href: string; label: string }; action?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section aria-label={title}>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">
          {title}{count != null ? <span className="ml-1.5 text-sm font-normal muted">{count}{countLabel ? ` ${countLabel}` : ""}</span> : null}
        </h2>
        <span className="flex items-center gap-2">
          {action}
          {more ? <Link href={more.href} className="text-sm text-brand-600 hover:underline">{more.label} →</Link> : null}
        </span>
      </div>
      {note ? <p className="mb-2 text-xs muted">{note}</p> : null}
      {children}
    </section>
  );
}

function CommitmentLine({ c, tz }: { c: Commitment; tz: string }) {
  const { data } = useStore();
  const area = c.space_id ? data.spaces.find((x) => x.id === c.space_id) : null;
  const who = personName(data, c.person_id);
  return (
    <Link href={`/commitments?id=${c.id}`} className="flex items-start gap-2.5 rounded-lg px-2 py-2 text-sm hover:bg-black/[0.03] dark:hover:bg-white/[0.04]">
      <span aria-hidden className="mt-0.5 w-4 shrink-0 text-center text-xs">🤝</span>
      <span className="min-w-0 flex-1">
        <span className="block whitespace-normal break-words">{c.what}</span>
        <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs muted">
          <span className="font-medium text-[var(--ink)]/70">{c.direction === "owe" ? "I owe" : "Owed to me"}</span>
          {who ? <span>{c.direction === "owe" ? "to" : "from"} {who}</span> : null}
          <span className="inline-flex items-center gap-1">
            <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: area?.colour ?? "#9ca3af" }} />{area ? area.name : "Unfiled"}
          </span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {c.due_at ? <span className="whitespace-nowrap text-xs muted">{formatDue(c.due_at, false, tz)}</span> : null}
        <PriorityBadge p={c.priority} />
      </span>
    </Link>
  );
}
