"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { actionById, buildMessages, prepareRequest, type AiResult } from "@shared/ai";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { buildRequest, describeProposal, proposalsToOps, type Refs } from "@/lib/ai/context";
import { useUi } from "../shell/ui-state";
import { Button, Check, Icon, Modal, Spinner, Textarea } from "../ui";

interface Reply extends AiResult { call_id: string | null; model?: string; tokens?: number; ms?: number }

/**
 * The AI panel (FR-AI-3..8): what will be sent is shown first, exactly;
 * proposals come back as a checklist and nothing changes until accepted.
 * Accepted proposals go through the one door with actor "ai".
 */
export function AiPanel() {
  const { ai, openAi } = useUi();
  const { data, apply } = useStore();
  const [input, setInput] = useState("");
  const [stage, setStage] = useState<"compose" | "running" | "result" | "error">("compose");
  const [showPreview, setShowPreview] = useState(false);
  const [reply, setReply] = useState<Reply | null>(null);
  const [err, setErr] = useState<{ code: string; text: string } | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [refs, setRefs] = useState<Refs | null>(null);
  const [override, setOverride] = useState<string | null>(null);

  useEffect(() => {
    setInput(ai?.input ?? "");
    setStage("compose");
    setReply(null);
    setErr(null);
    setShowPreview(false);
    if (ai) {
      supabase.from("pm_ai_setting").select("prompt_override").eq("feature", ai.action).maybeSingle()
        .then(({ data: s }) => setOverride((s as { prompt_override: string | null } | null)?.prompt_override ?? null));
    }
  }, [ai]);

  const action = ai ? actionById(ai.action) : undefined;
  const built = useMemo(() => (ai ? buildRequest(ai.action, data, { ...ai, input: input || ai.input }) : null), [ai, data, input]);
  const preview = useMemo(() => {
    if (!built || !action) return null;
    const never = data.spaces.filter((s) => s.never_send_ai).map((s) => s.id);
    const prepared = prepareRequest(built.req, never, data.profile?.ai_redact ?? true);
    const m = buildMessages(action, prepared, override);
    return { ...m, dropped: built.req.items.length - prepared.items.length, count: prepared.items.length };
  }, [built, action, data.spaces, data.profile, override]);

  if (!ai || !action) return null;
  const close = () => openAi(null);

  const run = async () => {
    if (!built) return;
    setStage("running");
    setRefs(built.refs);
    const { data: res, error } = await supabase.functions.invoke("ai", { body: { op: "run", request: built.req, knownRefs: built.refs.known() } });
    if (error) {
      let code = "error";
      let text = error.message;
      try {
        const body = await (error as { context?: Response }).context?.json();
        code = body?.error ?? code;
        text = body?.message ?? text;
      } catch { /* keep the generic message */ }
      if (code === "action_off") text = "This AI action is switched off in Settings, AI.";
      setErr({ code, text });
      setStage("error");
      return;
    }
    const r = res as Reply;
    setReply(r);
    setPicked(new Set(r.proposals.map((_, i) => i)));
    setStage("result");
    if (action.kind === "text" && ai.onText && r.answer) ai.onText(r.answer);
  };

  const accept = async () => {
    if (!reply || !refs) return;
    const chosen = reply.proposals.filter((_, i) => picked.has(i));
    const ops = proposalsToOps(chosen, refs, data);
    const res = await apply(ops, { actor: "ai", source: `ai:${action.id}`, aiCall: reply.call_id, label: `AI: ${chosen.length} change${chosen.length === 1 ? "" : "s"} applied` });
    if (res) close();
  };

  const ask = ai.ask ?? (["command", "search_nl", "report_qa", "inbox_split", "commitments_extract", "decision_draft", "space_draft_structure", "history_explain"].includes(action.id)
    ? "What should it work on?" : undefined);

  return (
    <Modal open onClose={close} wide title={<span><Icon name="sparkles" /> {ai.title ?? action.label}</span>}
      footer={
        stage === "result" && reply?.proposals.length ? (
          <>
            <Button onClick={close}>Discard</Button>
            <Button tone="primary" disabled={!picked.size} onClick={accept}>Apply {picked.size} selected</Button>
          </>
        ) : stage === "compose" || stage === "error" ? (
          <>
            <Button onClick={close}>Cancel</Button>
            <Button tone="primary" onClick={run}>{stage === "error" ? "Try again" : "Send to AI"}</Button>
          </>
        ) : <Button onClick={close}>Close</Button>
      }>
      {stage === "compose" || stage === "error" ? (
        <div className="space-y-3">
          {ask ? (
            <label className="block text-base">
              <span className="mb-1 block text-sm font-semibold muted">{ask}</span>
              <Textarea rows={ai.source ? 3 : 5} value={input} onChange={(e) => setInput(e.target.value)} autoFocus
                placeholder={action.id === "command" ? "e.g. Move all P1 Payments tasks to Sprint 12" : action.quotes ? "Paste text (English, Hindi or Hinglish)" : ""} />
            </label>
          ) : null}
          <p className="text-sm muted">
            Sends {preview?.count ?? 0} item{preview?.count === 1 ? "" : "s"} to your own AI provider
            {preview?.dropped ? `; ${preview.dropped} from never-send spaces are left out` : ""}
            {data.profile?.ai_redact !== false ? "; phone numbers and email addresses are masked" : ""}.{" "}
            <button type="button" className="text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline" onClick={() => setShowPreview((v) => !v)}>{showPreview ? "Hide" : "See exactly what is sent"}</button>
          </p>
          {showPreview && preview ? (
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-surface-2 p-3 text-sm">{`SYSTEM\n${preview.system}\n\nUSER\n${preview.user}`}</pre>
          ) : null}
          {err ? (
            <div role="alert" className="rounded-md bg-bad-soft p-3 text-base text-bad">
              {err.text}
              {err.code === "no_key" ? <> <Link href="/settings?tab=ai" className="font-semibold underline tap" onClick={close}>Add your key</Link></> : null}
            </div>
          ) : null}
        </div>
      ) : stage === "running" ? (
        <div className="py-8"><Spinner label="Asking your AI… usually a few seconds" /></div>
      ) : reply ? (
        <div className="space-y-3">
          {reply.answer ? (
            <div className="whitespace-pre-wrap rounded-md bg-surface-2 p-3 text-base">
              {reply.answer}
              {action.kind !== "changeset" ? (
                <div className="mt-2"><Button size="sm" onClick={() => navigator.clipboard.writeText(reply.answer)}>Copy</Button></div>
              ) : null}
            </div>
          ) : null}
          {reply.proposals.length ? (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-base font-semibold">Proposed changes</h3>
                <div className="flex gap-2 text-sm">
                  <button type="button" className="text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline" onClick={() => setPicked(new Set(reply.proposals.map((_, i) => i)))}>All</button>
                  <button type="button" className="text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline" onClick={() => setPicked(new Set())}>None</button>
                </div>
              </div>
              <ul className="space-y-2">
                {reply.proposals.map((p, i) => (
                  <li key={i} className="inset">
                    <Check checked={picked.has(i)} onChange={(v) => setPicked((s) => { const n = new Set(s); if (v) n.add(i); else n.delete(i); return n; })}
                      label={<span className="text-base">{refs ? describeProposal(p, refs, data) : p.entity}</span>} />
                    {p.reason ? <p className="ml-6 mt-1 text-sm muted">Why: {p.reason}</p> : null}
                    {p.quote ? <p className="ml-6 mt-1 border-l-2 border-brand pl-2 text-sm italic">“{p.quote}”</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : action.kind === "changeset" ? <p className="text-base muted">No changes proposed.</p> : null}
          {reply.dropped.length ? (
            <details className="text-sm muted">
              <summary>{reply.dropped.length} proposal{reply.dropped.length === 1 ? " was" : "s were"} set aside by the checks</summary>
              <ul className="mt-1 list-disc pl-5">{reply.dropped.map((d, i) => <li key={i}>{d.why}</li>)}</ul>
            </details>
          ) : null}
          <p className="text-sm muted">{reply.model}{reply.tokens ? ` · ${reply.tokens.toLocaleString()} tokens` : ""}{reply.ms ? ` · ${(reply.ms / 1000).toFixed(1)} s` : ""}</p>
        </div>
      ) : null}
    </Modal>
  );
}
