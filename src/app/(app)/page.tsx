"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useDndMonitor, useDroppable } from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useStore } from "@/lib/data/store";
import { isOpenTask, isTaskOverdue, tzOf, personName } from "@/lib/data/select";
import { addDays, dueToIso, fmtClock, fmtLongDay, formatDate, formatDue, hourIn, todayIn, toZoned, zoneShort } from "@/lib/dates";
import { rankBetween, ranksAfter } from "@/lib/rank";
import { suggest } from "@/lib/scoring";
import type { Commitment, Op, Task } from "@/lib/types";
import { useUi } from "@/components/shell/ui-state";
import { DraggableTaskRow, SortableTaskRow } from "@/components/task/TaskRow";
import { DayAgenda } from "@/components/DayAgenda";
import { TaskMindMaybes } from "@/components/InboxExtras";
import { useMaybes, useReviewCount } from "@/lib/data/maybes";
import { listOf } from "@/lib/taskLists";
import { Button, Card, Collapsible, cx, Empty, PageHeader, PriorityBadge, Spinner } from "@/components/ui";

const byFocus = (a: Task, b: Task) => ((a.focus_rank ?? "") < (b.focus_rank ?? "") ? -1 : (a.focus_rank ?? "") > (b.focus_rank ?? "") ? 1 : 0);

/** Today (FR-TOD-1..8): Focus, what is due, chases, and suggestions with reasons. */
export default function TodayPage() {
  const { data, apply, loading, toast } = useStore();
  const { openAi } = useUi();
  const maybes = useMaybes();
  const toReview = useReviewCount();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const now = new Date();
  const focusSize = data.profile?.focus_size ?? 10;

  // Only your own live lists: not what still needs a yes, and not what you set aside for later
  const open = useMemo(() => data.tasks.filter((t) => isOpenTask(t) && t.item_type !== "epic" && ["active", "waiting"].includes(listOf(t, tz))), [data.tasks, tz]);
  const focus = open.filter((t) => t.focus_on === today).sort(byFocus);
  const focusIds = new Set(focus.map((t) => t.id));
  const dueToday = open.filter((t) => !focusIds.has(t.id) && t.due_at && toZoned(t.due_at, tz).date === today && !isTaskOverdue(t, tz, now));
  const overdue = open.filter((t) => !focusIds.has(t.id) && isTaskOverdue(t, tz, now)).sort((a, b) => (a.due_at! < b.due_at! ? -1 : 1));
  const chases = open.filter((t) => t.category === "waiting" && t.chase_on && t.chase_on <= today);
  const owedChases = data.commitments.filter((c) => c.direction === "owed" && ["open", "at_risk", "renegotiated"].includes(c.status) && ((c.chase_on && c.chase_on <= today) || (c.due_at && toZoned(c.due_at, tz).date <= today)));
  const oweSoon = data.commitments.filter((c) => c.direction === "owe" && ["open", "at_risk", "renegotiated"].includes(c.status) && c.due_at && toZoned(c.due_at, tz).date <= addDays(today, 2));
  const unfinishedFocus = data.tasks.filter((t) => isOpenTask(t) && t.focus_on && t.focus_on < today);

  const activeOnly = useMemo(() => open.filter((t) => t.category !== "waiting"), [open]);
  const suggestions = useMemo(() => suggest(activeOnly, data.commitments, {
    tz, spaces: data.spaces, links: data.links, people: data.people, commitments: data.commitments,
    openIds: new Set(open.map((t) => t.id)), weights: data.profile?.score_weights ?? undefined,
  }, focusIds), [activeOnly, open, data.commitments, data.spaces, data.links, data.people, data.profile?.score_weights, tz, focus.length]);
  // FR-RSK-4: assumptions whose validate-by date has come
  const toValidate = data.raid.filter((r) => r.kind === "assumption" && r.status === "open" && r.validate_by && r.validate_by <= today);

  const addToFocus = async (t: Task, index = focus.length) => {
    if (focus.length >= focusSize && !focusIds.has(t.id)) {
      toast({ text: `Focus holds ${focusSize}. Finish or remove one first.` });
      return null;
    }
    const list = focus.filter((x) => x.id !== t.id);
    const rank = rankBetween(list[index - 1]?.focus_rank ?? null, list[index]?.focus_rank ?? null);
    return apply([{ op: "update", entity: "task", id: t.id, fields: { focus_on: today, focus_rank: rank } }], { label: focusIds.has(t.id) ? "Reordered" : `On Focus: ${t.title}` });
  };

  // drag into Focus, or reorder within it (FR-DND-4)
  useDndMonitor({
    onDragEnd(e) {
      const t = e.active.data.current?.task as Task | undefined;
      const over = e.over;
      if (!t || !over) return;
      const inFocus = over.id === "focus" || over.data.current?.container === "focus";
      if (!inFocus) return;
      const overTask = over.data.current?.task as Task | undefined;
      const list = focus.filter((x) => x.id !== t.id);
      let idx = overTask ? list.findIndex((x) => x.id === overTask.id) : list.length;
      if (idx < 0) idx = list.length;
      if (overTask && focusIds.has(t.id)) {
        const from = focus.findIndex((x) => x.id === t.id);
        const to = focus.findIndex((x) => x.id === overTask.id);
        if (from < to) idx += 1;
      }
      if (!focusIds.has(t.id) && focus.length >= focusSize) return;
      void addToFocus(t, idx);
    },
  });

  const { setNodeRef, isOver } = useDroppable({ id: "focus", data: { type: "focus" } });

  const moveAll = (list: Task[], date: string, label: string) => {
    const ops: Op[] = list.map((t) => {
      const time = t.due_has_time && t.due_at ? toZoned(t.due_at, tz).time : null;
      return { op: "update", entity: "task", id: t.id, fields: dueToIso(date, time, tz) };
    });
    return apply(ops, { label });
  };

  if (loading) return <Spinner />;

  const hr = hourIn(tz, now);
  const hello = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  const closeTime = data.profile?.closeout_time ?? "18:30";
  const nowTime = toZoned(now, tz).time;

  return (
    <div>
      <PageHeader title={`${hello}${data.profile?.display_name ? `, ${data.profile.display_name}` : ""}`}
        sub={`${fmtLongDay(now, tz)} · ${fmtClock(now, tz)} ${zoneShort(tz)}`}
        actions={<>
          <Button onClick={() => openAi({ action: "morning_brief" })}>✨ Morning brief</Button>
          <Button tone="primary" onClick={() => openAi({ action: "plan_day" })}>✨ Plan my day</Button>
        </>} />

      {unfinishedFocus.length ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm dark:border-amber-700 dark:bg-amber-950/30">
          <span>{unfinishedFocus.length} item{unfinishedFocus.length === 1 ? "" : "s"} from an earlier Focus {unfinishedFocus.length === 1 ? "is" : "are"} not done.</span>
          <Button size="sm" onClick={() => {
            const take = unfinishedFocus.slice(0, Math.max(0, focusSize - focus.length));
            const ranks = ranksAfter(focus.at(-1)?.focus_rank ?? null, take.length);
            return apply(take.map((t, i) => ({ op: "update", entity: "task", id: t.id, fields: { focus_on: today, focus_rank: ranks[i] } })), { label: "Carried over" });
          }}>Carry to today</Button>
          <Button size="sm" tone="ghost" onClick={() => apply(unfinishedFocus.map((t) => ({ op: "update", entity: "task", id: t.id, fields: { focus_on: null, focus_rank: null } })), { label: "Cleared" })}>Clear</Button>
        </div>
      ) : null}

      {toReview > 0 ? (
        <Link href="/inbox" className="mb-4 flex items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm hover:bg-brand-100 dark:border-white/10 dark:bg-white/5">
          <span aria-hidden className="text-lg">📥</span>
          <span className="min-w-0 flex-1">
            <strong>{toReview} to review</strong>
            <span className="muted"> · {(maybes.data?.length ?? 0) + data.tasks.filter((t) => t.tm_inbox && !t.deleted_at).length ? `${(maybes.data?.length ?? 0) + data.tasks.filter((t) => t.tm_inbox && !t.deleted_at).length} from TaskMind` : "captured items"}. Decide when you have a minute; none of it is on today&apos;s list.</span>
          </span>
          <span aria-hidden className="muted">→</span>
        </Link>
      ) : null}

      {maybes.data?.length ? (
        // TaskMind's maybes, decided right here: Add puts the task on your list at once,
        // and the phone follows. The same list is on the phone's Today.
        <Card className="mb-5 border-amber-300 dark:border-amber-500/40"
          title={<span>Waiting for your yes · {maybes.data.length}</span>}
          actions={<span className="hidden text-xs muted sm:inline">TaskMind was not sure these are tasks. Add or say no, here or on your phone.</span>}>
          <TaskMindMaybes limit={5} />
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="min-w-0 space-y-5 lg:col-span-2">
          <Card title={`Do now · ${focus.length}/${focusSize}`} actions={<span className="hidden text-xs muted sm:inline">Your top picks for today. Drag to reorder.</span>}>
            <div ref={setNodeRef} className={cx("min-h-16 rounded-lg", isOver && "ring-2 ring-brand-500")}>
              <SortableContext items={focus.map((t) => `task:${t.id}`)} strategy={verticalListSortingStrategy}>
                {focus.map((t) => (
                  <SortableTaskRow key={t.id} t={t} container="focus" extra={
                    <button type="button" aria-label="Remove from Focus" className="text-xs muted opacity-0 group-hover:opacity-100"
                      onClick={() => apply([{ op: "update", entity: "task", id: t.id, fields: { focus_on: null, focus_rank: null } }], { label: "Off Focus" })}>✕</button>
                  } />
                ))}
              </SortableContext>
              {!focus.length ? <Empty>Pick up to {focusSize} things that matter most today. Add from the list below, or from Suggested.</Empty> : null}
              {focus.length >= focusSize ? <p className="mt-2 text-xs muted">That is a full day. Finish or remove one to add another.</p> : null}
            </div>
          </Card>

          {overdue.length + dueToday.length + chases.length + owedChases.length > 0 ? (
            <Card title={`Needs action · ${overdue.length + dueToday.length + chases.length + owedChases.length}`}>
              <div className="space-y-4">
                {overdue.length ? (
                  <section aria-label="Overdue">
                    <div className="mb-1 flex items-center justify-between">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-red-600">Overdue · {overdue.length}</h3>
                      <span className="flex gap-1.5">
                        <Button size="sm" onClick={() => moveAll(overdue, today, "Moved to today")}>All to today</Button>
                        <Button size="sm" onClick={() => moveAll(overdue, addDays(today, 1), "Moved to tomorrow")}>All to tomorrow</Button>
                      </span>
                    </div>
                    {overdue.map((t) => <DraggableTaskRow key={t.id} t={t} />)}
                  </section>
                ) : null}
                {dueToday.length ? (
                  <section aria-label="Due today">
                    <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide muted">Due today · {dueToday.length}</h3>
                    {dueToday.map((t) => <DraggableTaskRow key={t.id} t={t} />)}
                  </section>
                ) : null}
                {chases.length || owedChases.length ? (
                  <section aria-label="Chase today">
                    <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide muted">Chase today · {chases.length + owedChases.length}</h3>
                    {chases.map((t) => <DraggableTaskRow key={t.id} t={t} />)}
                    {owedChases.map((c) => <CommitmentLine key={c.id} c={c} tz={tz} />)}
                  </section>
                ) : null}
              </div>
            </Card>
          ) : (
            <Card><Empty>Nothing overdue or due today. Enjoy it, or pick something from Suggested.</Empty></Card>
          )}

          {oweSoon.length || toValidate.length || nowTime >= closeTime ? (
            <Collapsible title="Also worth a look" count={oweSoon.length + toValidate.length + (nowTime >= closeTime ? 1 : 0)} defaultOpen={nowTime >= closeTime}>
              <div className="space-y-4">
                {oweSoon.length ? (
                  <section aria-label="Promises due soon">
                    <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide muted">Promises due soon</h3>
                    {oweSoon.map((c) => <CommitmentLine key={c.id} c={c} tz={tz} />)}
                  </section>
                ) : null}
                {toValidate.length ? (
                  <section aria-label="Check assumptions">
                    <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide muted">Check assumptions</h3>
                    <ul className="space-y-2">
                      {toValidate.map((r) => (
                        <li key={r.id} className="text-sm">
                          <div className="truncate">{r.title}</div>
                          <div className="flex items-center gap-1.5 text-xs muted">
                            <span className="min-w-0 flex-1 truncate">{data.spaces.find((s) => s.id === r.space_id)?.name} · check by {formatDate(r.validate_by)}</span>
                            <Button size="sm" onClick={() => apply([{ op: "update", entity: "raid", id: r.id, fields: { status: "validated" } }], { label: "Assumption confirmed" })}>Confirmed</Button>
                            <Button size="sm" onClick={() => apply([{ op: "update", entity: "raid", id: r.id, fields: { status: "invalid" } }], { label: "Assumption marked wrong" })}>Wrong</Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                {nowTime >= closeTime ? (
                  <section aria-label="Close out the day">
                    <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide muted">Close out the day</h3>
                    <p className="mb-2 text-sm muted">{focus.filter((t) => t.category !== "done").length} Focus item(s) still open.</p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => moveAll(focus.filter((t) => t.due_at && toZoned(t.due_at, tz).date <= today), addDays(today, 1), "Due dates moved to tomorrow")}>Move due ones to tomorrow</Button>
                      <Button size="sm" onClick={() => apply(focus.map((t) => ({ op: "update", entity: "task", id: t.id, fields: { focus_on: addDays(today, 1) } })), { label: "Focus set for tomorrow" })}>Keep Focus for tomorrow</Button>
                    </div>
                  </section>
                ) : null}
              </div>
            </Collapsible>
          ) : null}
        </div>

        <div className="min-w-0 space-y-5">
          <DayAgenda day={today} focus={focus} />

          <Card title="Suggested" actions={<span className="text-xs muted">and why</span>}>
            {suggestions.length ? (
              <ul className="space-y-1.5">
                {suggestions.slice(0, 4).map((s) => (
                  <li key={s.item.id} className="flex items-start gap-2 rounded-lg px-1 py-1">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{s.kind === "task" ? (s.item as Task).title : `I owe: ${(s.item as Commitment).what}`}</div>
                      <div className="text-xs muted">{s.reason}</div>
                    </div>
                    {s.kind === "task" ? (
                      <Button size="sm" disabled={focus.length >= focusSize} onClick={() => addToFocus(s.item as Task)} aria-label="Add to Focus">＋</Button>
                    ) : <Link href="/commitments" className="text-xs text-brand-600">Open</Link>}
                  </li>
                ))}
              </ul>
            ) : <Empty>Nothing pressing.</Empty>}
          </Card>
        </div>
      </div>
    </div>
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
        <span className="block truncate">{c.what}</span>
        <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs muted">
          <span className="font-medium text-[var(--ink)]/70">{c.direction === "owe" ? "I owe" : "Owed to me"}</span>
          {who ? <span>{c.direction === "owe" ? "to" : "from"} {who}</span> : null}
          <span className="inline-flex items-center gap-1">
            <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: area?.colour ?? "#9ca3af" }} />{area ? area.name : "Unfiled"}
          </span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {c.due_at ? <span className="whitespace-nowrap text-xs muted">{formatDue(c.due_at, false, tz)}</span> : <span className="whitespace-nowrap text-xs muted opacity-60">No date</span>}
        <PriorityBadge p={c.priority} />
      </span>
    </Link>
  );
}
