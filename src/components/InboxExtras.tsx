"use client";

import { useState } from "react";
import Link from "next/link";
import { queueEnrich } from "@/lib/data/enrich";
import { supabase } from "@/lib/supabase";
import { errorText, useStore } from "@/lib/data/store";
import { tzOf } from "@/lib/data/select";
import { formatDue, fmtStamp, todayIn } from "@/lib/dates";
import { ranksAfter } from "@/lib/rank";
import { dayOrder, onDay, planFields } from "@/lib/today";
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
 * Turned-down ones move to the Discarded screen.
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
        : decision === "REJECTED" ? "Moved to Discarded."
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
      <p className="text-sm font-semibold text-warn">Is this a task?</p>
      <div className="mt-1 whitespace-normal break-words text-base font-semibold">{m.title}</div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm muted">
        <span>{m.source_label ?? m.source_type}</span>
        {m.occurred_at ? <span>· {fmtStamp(m.occurred_at)}</span> : null}
        {m.due_at ? <span>· due {formatDue(m.due_at, false, tz)}</span> : null}
        {m.confidence != null ? <Badge>{Math.round(m.confidence * 100)}% sure</Badge> : null}
      </div>
      {m.notes ? <p className="mt-2 whitespace-pre-wrap break-words text-sm">{m.notes}</p> : null}
      {m.evidence ? <p className="mt-2 whitespace-pre-wrap break-words border-l-2 border-brand pl-2 text-sm italic muted">“{m.evidence}”</p> : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" tone="primary" disabled={busy} onClick={() => decide("APPROVED")}>Add to my tasks</Button>
        <Button size="sm" tone="ghost" disabled={busy} onClick={() => decide("REJECTED")}>Not a task</Button>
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
        <Button size="sm" tone="primary" onClick={() => complete(t)}>Yes, done</Button>
        <Button size="sm" tone="ghost" onClick={() => update(t, { tags: t.tags.filter((x) => x !== LOOKS_DONE) }, `Still open: ${t.title}`)}>Not yet</Button>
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
 * To decide: the one list of what needs a yes or no, the same as on the phone.
 * First the tasks a chat says are finished (Done, Not yet), then
 * the tasks the phone made on its own (Today, Later, Keep, Drop), then
 * the ones it was not sure of. A choice here clears it on the phone too, so
 * nothing stays in the list after it was decided. [limit] shows the newest
 * few, for Today, with the notes captured here counted in, so the number is
 * the same as on the Inbox badge.
 */
export function ToDecide({ limit }: { limit?: number } = {}) {
  const { data, apply } = useStore();
  const tz = tzOf(data);
  const today = todayIn(tz);
  const tasks = newFromPhone(data.tasks).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const { data: maybes, isLoading } = useMaybes();
  const finished = looksDone(data.tasks);
  const sure = tasks.length, unsure = maybes?.length ?? 0;
  const captured = limit ? data.inbox.filter((i) => !i.triaged_at).length : 0;
  const total = finished.length + sure + unsure + captured;
  if (!total) return limit ? null : isLoading ? <p className="text-base muted">Loading…</p>
    : <Empty>Nothing to decide. New tasks from your phone, and the ones it is not sure about, show up here.</Empty>;
  const last = data.tasks.filter((t) => onDay(t, today)).sort(dayOrder).at(-1)?.focus_rank ?? null;

  const todayOps = (ids: string[]): Op[] => {
    const ranks = ranksAfter(last, ids.length);
    return ids.map((id, i) => ({ op: "update", entity: "task", id, fields: { ...planFields(today, null), focus_rank: ranks[i] } }) as Op);
  };
  const later = (ids: string[]): Op[] => ids.map((id) => ({ op: "update", entity: "task", id, fields: { tm_inbox: false, later_at: new Date().toISOString() } }) as Op);
  const keep = (ids: string[]): Op[] => ids.map((id) => ({ op: "update", entity: "task", id, fields: { tm_inbox: false } }) as Op);
  const drop = (ids: string[]): Op[] => ids.map((id) => ({ op: "delete", entity: "task", id }) as Op);
  const all = tasks.map((t) => t.id);
  const ended = limit ? finished.slice(0, 2) : finished;
  const shown = limit ? tasks.slice(0, Math.max(1, limit - ended.length)) : tasks;
  // always at least one unsure one, so they are not hidden behind the others
  const asked = (maybes ?? []).slice(0, limit ? Math.max(1, limit - ended.length - shown.length) : undefined);

  return (
    <section aria-label="To decide" className={limit ? undefined : "mb-6"}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">To decide<span className="ml-2 text-base font-normal muted">{total}</span></h2>
        <span className="flex items-center gap-2">
          {sure > 1 ? <>
            <Button size="sm" title="Keep every new task on your list, with no day" onClick={() => apply(keep(all), { label: `Kept ${all.length} on your list` })}>Keep all new</Button>
            <Button size="sm" onClick={() => apply(later(all), { label: `${all.length} kept for later` })}>All for later</Button>
          </> : null}
          {limit && total > ended.length + shown.length + asked.length ? <Link href="/inbox" className="text-base text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline">See all</Link> : null}
        </span>
      </div>
      <p className="mb-2 text-sm muted">From TaskMind on your phone. Decide here or there; it counts in both.</p>
      {ended.length || shown.length || asked.length ? <ul className="panel divide-y line px-3">
        {ended.map((t) => <LooksDoneItem key={t.id} t={t} />)}
        {shown.map((t) => (
          <li key={t.id}>
            <TaskLine t={t} full />
            {/* the choices on their own row, so the title keeps the full width on a phone */}
            <div className="flex flex-wrap gap-2 px-2 pb-3 sm:pl-9">
              <Button size="sm" tone="primary" onClick={() => apply(todayOps([t.id]), { label: `Today: ${t.title}` })}>Today</Button>
              <Button size="sm" onClick={() => apply(later([t.id]), { label: `Later: ${t.title}` })}>Later</Button>
              <Button size="sm" onClick={() => apply(keep([t.id]), { label: `Kept: ${t.title}` })} title="Keep it on your list with no day">Keep</Button>
              <Button size="sm" tone="ghost" onClick={() => apply(drop([t.id]), { label: "Moved to Trash" })}>Drop</Button>
            </div>
          </li>
        ))}
        {asked.map((m) => <MaybeItem key={m.id} m={m} />)}
      </ul> : null}
      {captured ? <p className="mt-2 text-base"><Link className="text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline" href="/inbox?tab=captured">{captured} captured note{captured === 1 ? "" : "s"} to sort</Link></p> : null}
    </section>
  );
}
