"use client";

import { useCallback, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useStore } from "@/lib/data/store";
import { buildRequest, proposalsToOps } from "@/lib/ai/context";
import { describeFilled, isThin, onlyBlanks } from "@/lib/enrichRules";
import type { AiResult } from "@shared/ai";
import type { Op } from "@/lib/types";

/** Is there a key, and is the action switched on? Without both, nothing is asked and nothing is sent. */
export function useAiReady() {
  return useQuery({
    queryKey: ["ai-ready"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const [p, s] = await Promise.all([
        supabase.from("pm_ai_provider").select("id").limit(1),
        supabase.from("pm_ai_setting").select("enabled").eq("feature", "task_enrich").maybeSingle(),
      ]);
      return { hasKey: (p.data?.length ?? 0) > 0, actionOn: (s.data as { enabled: boolean } | null)?.enabled !== false };
    },
  });
}

// ---------------------------------------------------------------------------
// A queue any screen can drop new task ids into. The listener lives in
// <AutoEnrich/>, mounted once, so a screen never has to know about AI.
// ---------------------------------------------------------------------------

const pending = new Set<string>();
const listeners = new Set<() => void>();
export function queueEnrich(ids: string[]) {
  ids.forEach((id) => pending.add(id));
  listeners.forEach((l) => l());
}

export type EnrichResult = { filled: number; fields: string[]; error?: string; fatal?: boolean };

/** What a failed Edge Function call said, in words. */
async function failure(error: unknown): Promise<{ code: string; text: string }> {
  let code = "error";
  let text = (error as Error)?.message ?? "The AI call failed";
  try {
    const body = await (error as { context?: Response }).context?.json();
    code = body?.error ?? code;
    text = body?.message ?? text;
  } catch { /* keep the generic message */ }
  if (code === "action_off") text = "“Fill in details” is switched off in Settings, AI.";
  return { code, text };
}

/** The hook behind the buttons: fill in details for these tasks now. */
export function useEnrichNow() {
  const { data, apply } = useStore();
  const dataRef = useRef(data);
  dataRef.current = data;

  return useCallback(async (ids: string[], opts: { force?: boolean; quietToast?: boolean } = {}): Promise<EnrichResult> => {
    const d = dataRef.current;
    const tasks = ids.map((id) => d.tasks.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t && !t.deleted_at && (opts.force || isThin(t))).slice(0, 8);
    if (!tasks.length) return { filled: 0, fields: [] };
    const built = buildRequest("task_enrich", d, { focusIds: tasks.map((t) => t.id) });
    const { data: res, error } = await supabase.functions.invoke("ai", { body: { op: "run", request: built.req, knownRefs: built.refs.known() } });
    if (error) {
      const f = await failure(error);
      return { filled: 0, fields: [], error: f.text, fatal: ["no_key", "daily_cap", "action_off"].includes(f.code) };
    }
    const r = res as AiResult & { call_id: string | null };
    const ops = proposalsToOps(r.proposals, built.refs, d);
    const out: Op[] = [];
    const fields: string[] = [];
    const now = new Date().toISOString();
    for (const op of ops) {
      if (op.op !== "update" || op.entity !== "task") continue;
      const t = tasks.find((x) => x.id === op.id);
      if (!t) continue;
      const { _reason, ...proposed } = (op.fields ?? {}) as Record<string, unknown>;
      const take = onlyBlanks(t, proposed);
      if (!Object.keys(take).length) continue;
      fields.push(...Object.keys(take));
      out.push({ ...op, fields: { ...take, ai_enriched_at: now, ...(typeof _reason === "string" && _reason ? { _reason } : {}) } });
    }
    if (!out.length) return { filled: 0, fields: [] };
    const label = out.length === 1
      ? `AI filled in ${describeFilled(fields)}: ${tasks.find((t) => t.id === out[0].id)?.title ?? "task"}`
      : `AI filled in details for ${out.length} tasks`;
    const applied = await apply(out, { actor: "ai", label, aiCall: r.call_id, source: "ai_enrich", quiet: opts.quietToast });
    return applied ? { filled: out.length, fields } : { filled: 0, fields: [], error: "Could not save the details" };
  }, [apply]);
}

/**
 * Mounted once. Fills in the details of new tasks a moment after they appear:
 * the ones added here, and the ones that arrive from the phone. It waits a
 * couple of seconds so a burst becomes one call, asks about at most a few at a
 * time, and stops for the session if AI is not available.
 */
export function AutoEnrich() {
  const { data } = useStore();
  const ready = useAiReady();
  const enrich = useEnrichNow();
  const dataRef = useRef(data);
  dataRef.current = data;
  const on = !!ready.data?.hasKey && !!ready.data?.actionOn && data.profile?.ai_background?.autofill !== false;
  const onRef = useRef(on);
  onRef.current = on;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(false);
  const tried = useRef(new Set<string>());
  const coolUntil = useRef(0);
  const budget = useRef(40); // tasks per visit, so a big import cannot run up a bill

  const run = useCallback(async () => {
    timer.current = null;
    if (busy.current || !onRef.current || Date.now() < coolUntil.current) return;
    const ids = [...pending].filter((id) => !tried.current.has(id)).slice(0, 6);
    if (!ids.length || budget.current <= 0) return;
    busy.current = true;
    ids.forEach((id) => { pending.delete(id); tried.current.add(id); });
    budget.current -= ids.length;
    try {
      const r = await enrich(ids);
      if (r.fatal) { coolUntil.current = Date.now() + 60 * 60_000; pending.clear(); }
      else if (r.error) coolUntil.current = Date.now() + 5 * 60_000;
    } finally {
      busy.current = false;
      if (pending.size) timer.current = setTimeout(run, 2500);
    }
  }, [enrich]);

  const kick = useCallback(() => {
    if (!onRef.current || timer.current) return;
    timer.current = setTimeout(run, 2500);
  }, [run]);

  useEffect(() => { listeners.add(kick); return () => { listeners.delete(kick); }; }, [kick]);

  // New tasks that arrive from the phone, thin and recent.
  useEffect(() => {
    if (!on) return;
    const since = Date.now() - 3 * 86400_000;
    let added = false;
    for (const t of data.tasks) {
      if (t.source_type !== "taskmind" || tried.current.has(t.id) || pending.has(t.id) || !isThin(t)) continue;
      if (Date.parse(t.created_at) < since) continue;
      pending.add(t.id);
      added = true;
    }
    if (added) kick();
  }, [data.tasks, on, kick]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return null;
}
