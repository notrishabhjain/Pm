"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { errorText, useStore } from "@/lib/data/store";
import { tzOf } from "@/lib/data/select";
import { formatDue } from "@/lib/dates";
import { describeProposal, proposalsToOps, Refs } from "@/lib/ai/context";
import type { AiSuggestion, Op, TmMaybe } from "@/lib/types";
import { Badge, Button, Card, Check } from "./ui";

/**
 * FR-SYN-9: TaskMind's "maybes" (review items it was not sure about). Approve
 * or reject here; the phone applies the decision next time it syncs.
 */
export function TaskMindMaybes() {
  const { data, toast } = useStore();
  const tz = tzOf(data);
  const [items, setItems] = useState<TmMaybe[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data: rows, error } = await supabase.rpc("pm_tm_maybes");
    setItems(error ? [] : ((rows ?? []) as TmMaybe[]));
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!items?.length) return null;
  const decide = async (m: TmMaybe, decision: "APPROVED" | "REJECTED") => {
    setBusy(m.id);
    const { error } = await supabase.rpc("pm_tm_decide", { p_id: m.id, p_decision: decision });
    setBusy(null);
    if (error) { toast({ text: errorText(error), tone: "error" }); return; }
    toast({ text: decision === "APPROVED" ? "Approved. TaskMind adds it on the next sync." : "Rejected in TaskMind.", tone: "ok" });
    setItems((xs) => (xs ?? []).filter((x) => x.id !== m.id));
  };
  return (
    <Card className="mt-4" title={`TaskMind maybes (${items.length})`} actions={<span className="text-xs muted">Found on your phone; not sure enough to add</span>}>
      <ul className="divide-y line">
        {items.map((m) => (
          <li key={m.id} className="flex items-start gap-3 py-2">
            <div className="min-w-0 flex-1 text-sm">
              <div className="font-medium">{m.title}</div>
              <div className="text-xs muted">
                {m.source_label ?? m.source_type}{m.due_at ? ` · due ${formatDue(m.due_at, false, tz)}` : ""}{m.confidence != null ? ` · ${Math.round(m.confidence * 100)}% sure` : ""}
              </div>
              {m.evidence ? <p className="mt-1 border-l-2 border-brand-500 pl-2 text-xs italic">“{m.evidence.slice(0, 300)}”</p> : null}
              {m.reasoning ? <p className="mt-1 text-xs muted">{m.reasoning.slice(0, 240)}</p> : null}
            </div>
            <div className="flex shrink-0 gap-1">
              <Button size="sm" tone="primary" disabled={busy === m.id} onClick={() => decide(m, "APPROVED")}>Add</Button>
              <Button size="sm" disabled={busy === m.id} onClick={() => decide(m, "REJECTED")}>Not a task</Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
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
    <Card title={<span>✨ {s.title} <Badge className="ml-1">{new Date(s.created_at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}</Badge></span>}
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
