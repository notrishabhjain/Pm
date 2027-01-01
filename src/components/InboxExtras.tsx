"use client";

import { useState } from "react";
import { queueEnrich } from "@/lib/data/enrich";
import { supabase } from "@/lib/supabase";
import { errorText, useStore } from "@/lib/data/store";
import { categoryFields, tzOf } from "@/lib/data/select";
import { formatDue, fmtStamp, todayIn } from "@/lib/dates";
import { ranksAfter } from "@/lib/rank";
import { dayOrder, onDay, planFields } from "@/lib/today";
import { useUi } from "./shell/ui-state";
import { TaskLine } from "./task/TaskRow";
import { describeProposal, proposalsToOps, Refs } from "@/lib/ai/context";
import type { AiSuggestion, Op, Task, TmMaybe } from "@/lib/types";
import { useQueryClient } from "@tanstack/react-query";
import { useTaskActions } from "@/lib/data/actions";
import { newFromPhone, useMaybes } from "@/lib/data/maybes";
import { LOOKS_DONE, looksDone, looksDoneQuote } from "@/lib/followUp";
import { Badge, Button, Card, Check, Empty, Icon } from "./ui";

/**
 * FR-SYN-9: TaskMind's "maybes" (things it found but was not sure were tasks).
 * "Add" makes the task here at once (pm_tm_approve); the phone adds its own
 * copy when it next syncs and the two are linked, so it is never added twice.
 * Turned-down ones move to the Skipped and dropped screen.
 */
function MaybeItem({ m }: { m: TmMaybe }) {
  const { data, toast, reload } = useStore();
  const qc = useQueryClient();
  const tz = tzOf(data);
  const [busy, setBusy] = useState(false);
  const decide = async (decision: "APPROVED" | "REJECTED") => {
    setBusy(true);
    let done: unknown = null;
    let error: { message?: string; code?: string } | null = null;
    let added: string | null = null;
    if (decision === "APPROVED") {
      const r = await supabase.rpc("pm_tm_approve", { p_id: m.id });
      if (r.error && (r.error.code === "PGRST202" || r.error.code === "42883")) {
        // the database update with pm_tm_approve is not deployed yet: the old way, through the phone
        const old = await supabase.rpc("pm_tm_decide", { p_id: m.id, p_decision: decision });
        done = old.data; error = old.error;
      } else {
        error = r.error; added = (r.data as string | null) ?? null; done = added !== null;
      }
    } else {
      const r = await supabase.rpc("pm_tm_decide", { p_id: m.id, p_decision: decision });
      done = r.data; error = r.error;
    }
    setBusy(false);
    if (error) { toast({ text: errorText(error), tone: "error" }); return; }
    // false: it was already decided (on the phone, or in another tab). Say so instead of pretending.
    toast({
      text: done === false ? "That one was already decided. The list is refreshed."
        : decision === "REJECTED" ? "Moved to Skipped and dropped."
        : added ? `Added to your tasks: ${m.title}`
        : "Added. The task appears here once your phone syncs.",
      tone: "ok",
    });
    qc.setQueryData<TmMaybe[]>(["tm-maybes"], (xs) => (xs ?? []).filter((x) => x.id !== m.id));
    void qc.invalidateQueries({ queryKey: ["tm-discarded"] });
    void qc.invalidateQueries({ queryKey: ["tm-maybes"] });
    if (added) { await reload(); queueEnrich([added]); }
  };
  return (
    <li className="px-2 py-3">
      <div className="whitespace-normal break-words text-base font-semibold">{m.title}</div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm muted">
        <span>{m.source_label ?? m.source_type}</span>
        {m.occurred_at ? <span>· {fmtStamp(m.occurred_at)}</span> : null}
        {m.due_at ? <span>· due {formatDue(m.due_at, false, tz)}</span> : null}
      </div>
      {m.notes ? <p className="mt-2 whitespace-pre-wrap break-words text-sm">{m.notes}</p> : null}
      {m.evidence ? <p className="mt-2 whitespace-pre-wrap break-words border-l-2 border-brand pl-2 text-sm italic muted">“{m.evidence}”</p> : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" tone="primary" disabled={busy} onClick={() => decide("APPROVED")}>Yes, add</Button>
        <Button size="sm" tone="ghost" disabled={busy} onClick={() => decide("REJECTED")}>No</Button>
      </div>
    </li>
  );
}

/** A task a chat, call or mail says is finished. Yes closes it here and on the phone; no only takes the question away. */
function LooksDoneItem({ t }: { t: Task }) {
  const { complete, update } = useTaskActions();
  const quote = looksDoneQuote(t.notes);
  return (
    <li>
      <p className="px-2 pt-3 text-sm font-semibold text-ok">Is this done?</p>
      <TaskLine t={t} />
      {quote ? <p className="ml-9 mr-2 whitespace-pre-wrap break-words border-l-2 border-ok pl-2 text-sm italic muted">{quote}</p> : null}
      <div className="mt-2 flex flex-wrap gap-2 px-2 pb-3 sm:pl-9">
        <Button size="sm" tone="primary" onClick={() => complete(t)}>Mark done</Button>
        <Button size="sm" tone="ghost" onClick={() => update(t, { tags: t.tags.filter((x) => x !== LOOKS_DONE) }, `Still open: ${t.title}`)}>Still open</Button>
      </div>
    </li>
  );
}

/**
 * FR-AI-9: suggestions the background assistant left. Nothing was changed;
 * pick what to keep and it goes through the one door as AI.
 */
export function AiSuggestions() {
  const { data } = useStore();
  const list = data.suggestions.filter((s) => s.status === "pending");
  if (!list.length) return null;
  return (
    <div className="mt-4 space-y-3">
      {list.map((s) => <Suggestion key={s.id} s={s} />)}
    </div>
  );
}

function Suggestion({ s }: { s: AiSuggestion }) {
  const { data, apply, reload, toast } = useStore();
  const refs = Refs.from(s.known_refs);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(s.proposals.map((_, i) => i)));
  const mark = async (status: "applied" | "dismissed") => {
    const { error } = await supabase.from("pm_ai_suggestion").update({ status, decided_at: new Date().toISOString() }).eq("id", s.id);
    if (error) toast({ text: errorText(error), tone: "error" });
    await reload();
  };
  const accept = async () => {
    const chosen = s.proposals.filter((_, i) => picked.has(i));
    const ops: Op[] = proposalsToOps(chosen, refs, data);
    if (s.action === "inbox_split") {
      // file the Inbox items the accepted proposals were made from
      const quotes = chosen.map((p) => (p.quote ?? "").trim().toLowerCase()).filter(Boolean);
      for (const i of data.inbox.filter((x) => !x.triaged_at)) {
        const t = i.text.toLowerCase();
        if (quotes.some((q) => t.includes(q) || q.includes(t))) ops.push({ op: "update", entity: "inbox", id: i.id, fields: { triaged_at: new Date().toISOString(), outcome: "ai" } });
      }
    }
    if (!ops.length) return mark("dismissed");
    const res = await apply(ops, { actor: "ai", source: "ai-background", aiCall: s.ai_call_id, label: `Applied ${chosen.length} suggestion${chosen.length === 1 ? "" : "s"}` });
    if (res) await mark("applied");
  };
  return (
    <Card title={<span><Icon name="sparkles" /> {s.title} <Badge className="ml-1">{fmtStamp(s.created_at)}</Badge></span>}
      actions={<>
        <Button size="sm" onClick={() => mark("dismissed")}>Dismiss</Button>
        <Button size="sm" tone="primary" disabled={!picked.size} onClick={accept}>Apply {picked.size}</Button>
      </>}>
      {s.proposals.length ? (
        <ul className="space-y-2">
          {s.proposals.map((p, i) => (
            <li key={i} className="text-base">
              <Check checked={picked.has(i)} onChange={(v) => setPicked((x) => { const n = new Set(x); if (v) n.add(i); else n.delete(i); return n; })}
                label={<span>{describeProposal(p, refs, data)}{p.reason ? <span className="block text-sm muted">{p.reason}</span> : null}</span>} />
            </li>
          ))}
        </ul>
      ) : <p className="text-base muted">Nothing to suggest this time.</p>}
      {s.dropped.length ? <p className="mt-2 text-sm muted">{s.dropped.length} suggestion{s.dropped.length === 1 ? " was" : "s were"} left out because they did not check out.</p> : null}
      <p className="mt-2 text-sm muted">Made in the background with your key. Nothing changed until you apply.</p>
    </Card>
  );
}

/**
 * Everything from the phone that needs your yes or no, the same three groups as
 * TaskMind's Confirm tab: new tasks, the ones it was not sure of, and the ones
 * that look finished. A choice here clears it on the phone too.
 */
export function ToConfirm() {
  const { data, apply, loading, toast, reload } = useStore();
  const { openTask } = useUi();
  const qc = useQueryClient();
  const tz = tzOf(data);
  const [clearing, setClearing] = useState(false);
  const tasks = newFromPhone(data.tasks).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const { data: maybes } = useMaybes();
  const finished = looksDone(data.tasks);
  if (!tasks.length && !maybes?.length && !finished.length) {
    return loading ? <p className="text-base muted">Loading…</p>
      : <Empty>Nothing to confirm. New tasks from your phone show up here.</Empty>;
  }
  const keep = (ids: string[]): Op[] => ids.map((id) => ({ op: "update", entity: "task", id, fields: { tm_inbox: false } }) as Op);
  const rejectAll = async (ids: string[]) => {
    setClearing(true);
    const results = await Promise.all(ids.map((id) => supabase.rpc("pm_tm_decide", { p_id: id, p_decision: "REJECTED" })));
    setClearing(false);
    const failed = results.find((r) => r.error)?.error;
    toast(failed ? { text: errorText(failed), tone: "error" } : { text: "Moved to Skipped and dropped.", tone: "ok" });
    void qc.invalidateQueries({ queryKey: ["tm-maybes"] });
    void qc.invalidateQueries({ queryKey: ["tm-discarded"] });
    void reload();
  };
  const theirs = (t: Task): Op => ({ op: "update", entity: "task", id: t.id, fields: { tm_inbox: false, ...categoryFields(data, t, "waiting") } });

  return (
    <div className="space-y-6">
      {tasks.length ? (
        <section aria-label="New tasks">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">New tasks<span className="ml-2 text-base font-normal muted">{tasks.length}</span></h2>
            {tasks.length > 1 ? <Button size="sm" onClick={() => apply(keep(tasks.map((t) => t.id)), { label: `Added ${tasks.length} tasks` })}>Yes to all new</Button> : null}
          </div>
          <ul className="space-y-3">
            {tasks.map((t) => (
              <li key={t.id} className="panel p-4">
                <button type="button" className="block min-h-11 w-full text-left" onClick={() => openTask(t.id)}>
                  <span className="block break-words text-base font-semibold leading-snug">{t.title}</span>
                  {t.evidence ? <span className="mt-2 block whitespace-pre-wrap break-words border-l-2 border-brand pl-2 text-sm italic muted">“{t.evidence}”</span> : null}
                  <span className="mt-2 block text-sm muted">{[t.source_label, t.due_at && `due ${formatDue(t.due_at, t.due_has_time, tz)}`].filter(Boolean).join(" · ")}</span>
                </button>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" tone="primary" onClick={() => apply(keep([t.id]), { label: `Added: ${t.title}` })}>Yes, add</Button>
                  <Button size="sm" onClick={() => apply([{ op: "delete", entity: "task", id: t.id }], { label: "Moved to Trash" })}>No</Button>
                  <Button size="sm" tone="ghost" onClick={() => apply([theirs(t)], { label: "Theirs - under Waiting" })}>Theirs, I am waiting</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {maybes?.length ? (
        <section aria-label="Not sure this is a task">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Not sure these are tasks<span className="ml-2 text-base font-normal muted">{maybes.length}</span></h2>
            {maybes.length > 1 ? <Button size="sm" disabled={clearing} onClick={() => rejectAll(maybes.map((m) => m.id))}>No to all</Button> : null}
          </div>
          <ul className="panel divide-y line px-3">{maybes.map((m) => <MaybeItem key={m.id} m={m} />)}</ul>
        </section>
      ) : null}
      {finished.length ? (
        <section aria-label="Looks done">
          <h2 className="mb-2 text-lg font-semibold">Looks done?<span className="ml-2 text-base font-normal muted">{finished.length}</span></h2>
          <ul className="panel divide-y line px-3">{finished.map((t) => <LooksDoneItem key={t.id} t={t} />)}</ul>
        </section>
      ) : null}
    </div>
  );
}
