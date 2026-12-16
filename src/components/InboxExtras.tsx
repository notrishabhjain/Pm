"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { errorText, useStore } from "@/lib/data/store";
import { tzOf } from "@/lib/data/select";
import { formatDue, fmtStamp } from "@/lib/dates";
import { describeProposal, proposalsToOps, Refs } from "@/lib/ai/context";
import type { AiSuggestion, Op, TmMaybe } from "@/lib/types";
import { useQueryClient } from "@tanstack/react-query";
import { useMaybes } from "@/lib/data/maybes";
import { Badge, Button, Card, Check, Empty } from "./ui";

/**
 * FR-SYN-9: TaskMind's "maybes" (things it found but was not sure were tasks).
 * Add or turn down here; the phone applies the decision next time it syncs.
 * Turned-down ones move to the Discarded screen.
 */
export function TaskMindMaybes() {
  const { data, toast } = useStore();
  const qc = useQueryClient();
  const tz = tzOf(data);
  const { data: items, isLoading } = useMaybes();
  const [busy, setBusy] = useState<string | null>(null);
  const decide = async (m: TmMaybe, decision: "APPROVED" | "REJECTED") => {
    setBusy(m.id);
    const { error } = await supabase.rpc("pm_tm_decide", { p_id: m.id, p_decision: decision });
    setBusy(null);
    if (error) { toast({ text: errorText(error), tone: "error" }); return; }
    toast({ text: decision === "APPROVED" ? "Added. It appears here after your phone syncs." : "Moved to Discarded.", tone: "ok" });
    qc.setQueryData<TmMaybe[]>(["tm-maybes"], (xs) => (xs ?? []).filter((x) => x.id !== m.id));
    void qc.invalidateQueries({ queryKey: ["tm-discarded"] });
  };
  if (isLoading) return <p className="text-sm muted">Loading…</p>;
  if (!items?.length) {
    return <Empty>Nothing waiting from TaskMind. When your phone finds something it is not sure is a task, it shows up here instead of on your list.</Empty>;
  }
  return (
    <ul className="space-y-3">
      {items.map((m) => (
        <li key={m.id} className="panel flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
          <div className="min-w-0 flex-1">
            <div className="font-medium">{m.title}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs muted">
              <span>{m.source_label ?? m.source_type}</span>
              {m.due_at ? <span>· due {formatDue(m.due_at, false, tz)}</span> : null}
              {m.confidence != null ? <Badge>{Math.round(m.confidence * 100)}% sure</Badge> : null}
            </div>
            {m.evidence ? <p className="mt-2 border-l-2 border-brand-500 pl-2 text-xs italic">“{m.evidence.slice(0, 300)}”</p> : null}
            {m.reasoning ? <p className="mt-1 text-xs muted">{m.reasoning.slice(0, 240)}</p> : null}
          </div>
          <div className="flex shrink-0 gap-2">
            <Button tone="primary" disabled={busy === m.id} onClick={() => decide(m, "APPROVED")}>Add to my tasks</Button>
            <Button disabled={busy === m.id} onClick={() => decide(m, "REJECTED")}>Not a task</Button>
          </div>
        </li>
      ))}
    </ul>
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
    <Card title={<span>✨ {s.title} <Badge className="ml-1">{fmtStamp(s.created_at)}</Badge></span>}
      actions={<>
        <Button size="sm" onClick={() => mark("dismissed")}>Dismiss</Button>
        <Button size="sm" tone="primary" disabled={!picked.size} onClick={accept}>Apply {picked.size}</Button>
      </>}>
      {s.proposals.length ? (
        <ul className="space-y-1.5">
          {s.proposals.map((p, i) => (
            <li key={i} className="text-sm">
              <Check checked={picked.has(i)} onChange={(v) => setPicked((x) => { const n = new Set(x); if (v) n.add(i); else n.delete(i); return n; })}
                label={<span>{describeProposal(p, refs, data)}{p.reason ? <span className="block text-xs muted">{p.reason}</span> : null}</span>} />
            </li>
          ))}
        </ul>
      ) : <p className="text-sm muted">Nothing to suggest this time.</p>}
      {s.dropped.length ? <p className="mt-2 text-xs muted">{s.dropped.length} suggestion{s.dropped.length === 1 ? " was" : "s were"} left out because they did not check out.</p> : null}
      <p className="mt-2 text-xs muted">Made in the background with your key. Nothing changed until you apply.</p>
    </Card>
  );
}
