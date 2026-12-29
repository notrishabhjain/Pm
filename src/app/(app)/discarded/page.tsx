"use client";

import { Suspense, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useStore } from "@/lib/data/store";
import { statusFor, tzOf } from "@/lib/data/select";
import { useDiscardedMaybes } from "@/lib/data/maybes";
import { formatDue, fmtDay } from "@/lib/dates";
import { TrashList } from "@/components/TrashList";
import { Button, Empty, KindBadge, PageHeader, Tabs } from "@/components/ui";
import { kindOf } from "@/lib/data/select";

type Tab = "dropped" | "maybes" | "notes" | "deleted";

/** Discarded: everything you turned down or dropped, out of the way, and easy to bring back. */
export default function DiscardedPage() {
  return <Suspense><Discarded /></Suspense>;
}

function Discarded() {
  const { data, apply } = useStore();
  const params = useSearchParams();
  const router = useRouter();
  const maybes = useDiscardedMaybes();
  const tz = tzOf(data);
  const tab = (params.get("tab") as Tab) || "dropped";

  const dropped = useMemo(() => data.tasks.filter((t) => t.category === "dropped" && !t.deleted_at)
    .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1)), [data.tasks]);
  const notes = useMemo(() => data.inbox.filter((i) => i.triaged_at && i.outcome === "dismissed")
    .sort((a, b) => ((a.triaged_at ?? "") < (b.triaged_at ?? "") ? 1 : -1)), [data.inbox]);

  const restoreTask = (id: string, spaceId: string | null) => {
    const sid = statusFor(data, spaceId, "todo");
    return apply([{ op: "update", entity: "task", id, fields: sid ? { status_id: sid } : { category: "todo" } }], { label: "Brought back" });
  };

  return (
    <div>
      <PageHeader title="Discarded" sub="Things you dropped or turned down. They stay out of your way, and nothing here is ever lost." />
      <Tabs label="Discarded" value={tab} onChange={(t) => router.replace(`/discarded?tab=${t}`)} tabs={[
        { id: "dropped", label: `Dropped tasks${dropped.length ? ` (${dropped.length})` : ""}` },
        { id: "maybes", label: `TaskMind maybes${maybes.data?.length ? ` (${maybes.data.length})` : ""}` },
        { id: "notes", label: `Captured notes${notes.length ? ` (${notes.length})` : ""}` },
        { id: "deleted", label: "Deleted" },
      ]} />

      {tab === "dropped" ? (
        dropped.length ? (
          <ul className="panel divide-y line">
            {dropped.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-3 text-base">
                <span className="min-w-0 flex-1 break-words muted line-through">{t.title}</span>
                <KindBadge k={kindOf(t)} by={t.kind_source} />
                <span className="hidden text-sm muted sm:inline">{t.updated_at ? fmtDay(t.updated_at) : ""}</span>
                <Button size="sm" onClick={() => restoreTask(t.id, t.space_id)}>Bring back</Button>
              </li>
            ))}
          </ul>
        ) : <Empty>No dropped tasks.</Empty>
      ) : null}

      {tab === "maybes" ? (
        maybes.data?.length ? (
          <>
            <p className="mb-3 text-base muted">Found by your phone and turned down, here or on the phone. If one was a real task after all, add it here.</p>
            <ul className="space-y-3">
              {maybes.data.map((m) => (
                <li key={m.id} className="panel flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{m.title}</div>
                    <div className="mt-1 text-sm muted">{m.source_label ?? m.source_type}{m.due_at ? ` · due ${formatDue(m.due_at, false, tz)}` : ""}</div>
                    {m.evidence ? <p className="mt-2 border-l-2 line pl-2 text-sm italic">“{m.evidence.slice(0, 240)}”</p> : null}
                  </div>
                  <Button onClick={() => apply([{ op: "create", entity: "task", fields: {
                    title: m.title.slice(0, 500), notes: m.notes, due_at: m.due_at, source_type: "pm", source_label: "TaskMind maybe",
                  } }], { label: "Added as a task" })}>Add as a task</Button>
                </li>
              ))}
            </ul>
          </>
        ) : <Empty>No turned-down maybes.</Empty>
      ) : null}

      {tab === "notes" ? (
        notes.length ? (
          <ul className="panel divide-y line">
            {notes.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-4 py-3 text-base">
                <span className="min-w-0 flex-1 break-words">{i.text}</span>
                <Button size="sm" onClick={() => apply([{ op: "update", entity: "inbox", id: i.id, fields: { triaged_at: null, outcome: null } }], { label: "Back in To review" })}>Back to review</Button>
              </li>
            ))}
          </ul>
        ) : <Empty>No discarded notes.</Empty>
      ) : null}

      {tab === "deleted" ? <TrashList /> : null}
    </div>
  );
}
