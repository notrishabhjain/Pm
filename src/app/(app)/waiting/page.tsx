"use client";

import Link from "next/link";
import { useStore } from "@/lib/data/store";
import { useTaskActions } from "@/lib/data/actions";
import { personName, tzOf } from "@/lib/data/select";
import { formatDue } from "@/lib/dates";
import { waitingTasks } from "@/lib/myTasks";
import { useUi } from "@/components/shell/ui-state";
import { Button, cx, Empty, PageHeader, Spinner } from "@/components/ui";

/** Waiting: what others owe you, each with Nudge and Received. The same as on the phone. */
export default function WaitingPage() {
  const { data, apply, loading } = useStore();
  const { openTask, openFollowUp } = useUi();
  const { complete } = useTaskActions();
  const tz = tzOf(data);
  if (loading) return <Spinner />;
  const tasks = waitingTasks(data.tasks, tz);
  // a promise that follows a task is shown as that task, never a second time
  const owed = data.commitments.filter((c) => c.source_type !== "task" && c.direction === "owed" && ["open", "at_risk", "renegotiated"].includes(c.status));
  const line = (who: string, due: string | null) => [who && `From ${who}`, due && formatDue(due, false, tz)].filter(Boolean).join(" · ");
  const late = (due: string | null) => !!due && new Date(due) < new Date();

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Waiting on others" />
      {tasks.length || owed.length ? (
        <ul className="space-y-3">
          {tasks.map((t) => (
            <li key={t.id} className="panel p-4">
              <button type="button" className="block min-h-11 w-full text-left" onClick={() => openTask(t.id)}>
                <span className="block break-words text-base font-semibold leading-snug">{t.title}</span>
                <span className={cx("mt-1 block text-sm", late(t.due_at) ? "font-semibold text-bad" : "muted")}>{line(personName(data, t.waiting_person_id ?? t.from_person_id ?? null), t.due_at) || "Promised to you"}</span>
              </button>
              <div className="mt-3 flex gap-2">
                <Button size="sm" tone="primary" onClick={() => openFollowUp({ task: t.id })}>Nudge</Button>
                <Button size="sm" onClick={() => complete(t)}>Received</Button>
              </div>
            </li>
          ))}
          {owed.map((c) => (
            <li key={c.id} className="panel p-4">
              <Link href={`/commitments?id=${c.id}`} className="block">
                <span className="block break-words text-base font-semibold leading-snug">{c.what}</span>
                <span className={cx("mt-1 block text-sm", late(c.due_at) ? "font-semibold text-bad" : "muted")}>{line(personName(data, c.person_id), c.due_at) || "Promised to you"}</span>
              </Link>
              <div className="mt-3 flex gap-2">
                <Button size="sm" tone="primary" onClick={() => openFollowUp({ commitment: c.id })}>Nudge</Button>
                <Button size="sm" onClick={() => apply([{ op: "update", entity: "commitment", id: c.id, fields: { status: "kept" } }], { label: "Received" })}>Received</Button>
              </div>
            </li>
          ))}
        </ul>
      ) : <Empty>Nobody owes you anything. Promises made to you show up here.</Empty>}
    </div>
  );
}
