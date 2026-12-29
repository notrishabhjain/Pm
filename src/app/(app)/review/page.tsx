"use client";

import { useState } from "react";
import Link from "next/link";
import { useStore } from "@/lib/data/store";
import { isOpenTask, isTaskOverdue, tzOf } from "@/lib/data/select";
import { addDays, daysBetween, dueToIso, startOfWeek, todayIn, toZoned } from "@/lib/dates";
import { useReviewCount } from "@/lib/data/maybes";
import { useTaskActions } from "@/lib/data/actions";
import type { Task } from "@/lib/types";
import { useUi } from "@/components/shell/ui-state";
import { TaskLine } from "@/components/task/TaskRow";
import { Button, Card, cx, Empty, HealthDot, Icon, PageHeader, Textarea } from "@/components/ui";

const STEPS = ["Empty the Inbox", "Overdue", "Gone quiet", "Waiting on others", "Promises ahead", "Project health", "Next week"] as const;

/** The weekly review (FR-REV-1..4): a guided pass over everything that drifts. */
export default function ReviewPage() {
  const { data, apply } = useStore();
  const { openAi } = useUi();
  const { setCategory } = useTaskActions();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const week = startOfWeek(today, data.profile?.week_start ?? 1);
  const [step, setStep] = useState(0);
  const [notes, setNotes] = useState("");
  const done = data.reviews.find((r) => r.kind === "weekly" && r.period_start === week && r.completed_at);

  const open = data.tasks.filter((t) => isOpenTask(t) && t.item_type !== "epic");
  const toDecide = useReviewCount();
  const homeless = open.filter((t) => !t.space_id && !t.tm_inbox).length;
  const overdue = open.filter((t) => isTaskOverdue(t, tz));
  const stale = open.filter((t) => !isTaskOverdue(t, tz) && daysBetween(toZoned(t.last_touched_at, tz).date, today) >= 21);
  const waiting = open.filter((t) => t.category === "waiting");
  // A promise owed to you that is also a waiting task was the step before.
  const promises = data.commitments.filter((c) => !(c.direction === "owed" && c.source_type === "task" && waiting.some((t) => t.id === c.source_ref)) && ["open", "at_risk", "renegotiated"].includes(c.status) && c.due_at && toZoned(c.due_at, tz).date <= addDays(today, 14));
  const projects = data.spaces.filter((s) => s.kind === "project" && s.status === "active" && !s.archived_at);

  const move = (t: Task, days: number) => apply([{ op: "update", entity: "task", id: t.id, fields: dueToIso(addDays(today, days), t.due_has_time && t.due_at ? toZoned(t.due_at, tz).time : null, tz) }], { label: "Rescheduled" });
  const actions = (t: Task) => (
    <span className="flex gap-1">
      <Button size="sm" onClick={() => move(t, 1)}>Tomorrow</Button>
      <Button size="sm" onClick={() => move(t, 7)}>+1 week</Button>
      <Button size="sm" tone="ghost" onClick={() => setCategory(t, "dropped", `Dropped: ${t.title}`)}>Drop</Button>
    </span>
  );

  const finish = async () => {
    await apply([{ op: "create", entity: "review", fields: { kind: "weekly", period_start: week, completed_at: new Date().toISOString(), notes: { text: notes, counts: { overdue: overdue.length, stale: stale.length, waiting: waiting.length } } } }], { label: "Weekly review done" });
  };

  return (
    <div>
      <PageHeader title="Weekly review" sub={done ? "Done for this week. You can go through it again any time." : "About 15 minutes. Go step by step."}
        actions={<Button onClick={() => openAi({ action: "weekly_review_assist" })}><Icon name="sparkles" /> Help me review</Button>} />
      <ol className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
        {STEPS.map((s, i) => (
          <li key={s}><button type="button" aria-current={i === step ? "step" : undefined} onClick={() => setStep(i)} className={cx("min-h-11 whitespace-nowrap rounded-full px-4 text-sm font-semibold", i === step ? "bg-brand text-brand-ink" : i < step ? "bg-brand-soft text-brand" : "bg-surface")}>{i + 1}. {s}</button></li>
        ))}
      </ol>
      <Card title={STEPS[step]}>
        {step === 0 ? (toDecide || homeless ? (
          <p className="text-base">
            {toDecide ? <>{toDecide} to decide. </> : <>Nothing left to decide. </>}
            {homeless ? <>{homeless} task{homeless === 1 ? " has" : "s have"} no project or area; filing {homeless === 1 ? "it" : "them"} is optional. </> : null}
            <Link href="/inbox" className="text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline">Open the Inbox</Link>
          </p>
        ) : <Empty>The Inbox is empty.</Empty>) : null}
        {step === 1 ? (overdue.length ? overdue.map((t) => <TaskLine key={t.id} t={t} extra={actions(t)} />) : <Empty>Nothing overdue.</Empty>) : null}
        {step === 2 ? (stale.length ? stale.map((t) => <TaskLine key={t.id} t={t} extra={actions(t)} />) : <Empty>Nothing has gone quiet for three weeks.</Empty>) : null}
        {step === 3 ? (waiting.length ? waiting.map((t) => <TaskLine key={t.id} t={t} extra={<Button size="sm" onClick={() => apply([{ op: "update", entity: "task", id: t.id, fields: { chase_on: addDays(today, 1) } }], { label: "Chase set for tomorrow" })}>Chase tomorrow</Button>} />) : <Empty>Nothing waiting on others.</Empty>) : null}
        {step === 4 ? (promises.length ? (
          <ul className="space-y-1 text-base">{promises.map((c) => <li key={c.id}><Link href={`/commitments?id=${c.id}`} className="hover:underline inline-flex min-h-11 items-center underline-offset-4">{c.direction === "owe" ? "I owe" : "Owed"}: {c.what}</Link> <span className="text-sm muted">{toZoned(c.due_at!, tz).date}</span></li>)}</ul>
        ) : <Empty>No promises due in the next two weeks.</Empty>) : null}
        {step === 5 ? (
          <ul className="space-y-1 text-base">
            {projects.map((s) => {
              const has = data.updates.some((u) => u.space_id === s.id && u.week_of === week);
              return <li key={s.id} className="flex items-center gap-2"><HealthDot h={s.health} /><Link className="hover:underline inline-flex min-h-11 items-center underline-offset-4" href={`/s/${s.id}?tab=updates`}>{s.name}</Link>{has ? <span className="text-sm text-ok">updated</span> : <span className="text-sm text-warn">no update this week</span>}</li>;
            })}
            {!projects.length ? <Empty>No active projects.</Empty> : null}
          </ul>
        ) : null}
        {step === 6 ? (
          <div className="space-y-2">
            <p className="text-base">What matters most next week? Write it down; mark P1 for the tasks that carry it.</p>
            <Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} />
            <Button tone="primary" onClick={finish}>Finish review</Button>
          </div>
        ) : null}
        <div className="mt-4 flex justify-between border-t line pt-3">
          <Button disabled={step === 0} onClick={() => setStep(step - 1)}>Back</Button>
          {step < STEPS.length - 1 ? <Button tone="primary" onClick={() => setStep(step + 1)}>Next</Button> : null}
        </div>
      </Card>
    </div>
  );
}
