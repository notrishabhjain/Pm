"use client";

import { fmtStamp } from "@/lib/dates";
import { useCallback, useEffect, useState } from "react";
import { AI_ACTIONS, AI_MODULES } from "@shared/ai";
import { supabase } from "@/lib/supabase";
import { errorText, useStore } from "@/lib/data/store";
import { type AiCallLog, type AiProvider } from "@/lib/types";
import { useSession } from "@/components/AuthGate";
import { Badge, Button, Card, Check, Empty, Field, Input, Modal, Select, Textarea } from "@/components/ui";
import { useProfileSave } from "./useProfileSave";

function ReauthDialog({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const session = useSession();
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    const { error } = await supabase.auth.signInWithPassword({ email: session?.user.email ?? "", password: pw });
    if (error) { setErr("That password is not right."); return; }
    onDone();
  };
  return (
    <Modal open onClose={onClose} title="Confirm it's you" footer={<><Button onClick={onClose}>Cancel</Button><Button tone="primary" onClick={go}>Confirm</Button></>}>
      <p className="mb-2 text-base">Changing the AI key needs your password again.</p>
      <Input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} aria-label="Password" />
      {err ? <p role="alert" className="mt-2 text-base text-bad">{err}</p> : null}
    </Modal>
  );
}

export function AiTab() {
  const { data } = useStore();
  const save = useProfileSave();
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [usage, setUsage] = useState<{ tokens: number; calls: number } | null>(null);
  const [settings, setSettings] = useState<Record<string, { enabled: boolean; prompt_override: string | null }>>({});
  const [log, setLog] = useState<AiCallLog[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [p, u, s, l] = await Promise.all([
      supabase.from("pm_ai_provider").select("id, kind, base_url, model, key_last4, is_backup"),
      supabase.rpc("pm_ai_usage_today"),
      supabase.from("pm_ai_setting").select("feature, enabled, prompt_override"),
      supabase.from("pm_ai_call_log").select("*").order("at", { ascending: false }).limit(100),
    ]);
    setProviders((p.data ?? []) as AiProvider[]);
    setUsage(u.data as { tokens: number; calls: number } | null);
    setSettings(Object.fromEntries(((s.data ?? []) as { feature: string; enabled: boolean; prompt_override: string | null }[]).map((x) => [x.feature, x])));
    setLog((l.data ?? []) as AiCallLog[]);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const p = data.profile;

  const test = async (isBackup: boolean) => {
    setMsg("Testing…");
    const { data: r, error } = await supabase.functions.invoke("ai", { body: { op: "test", is_backup: isBackup } });
    if (error) {
      let text = error.message;
      try { text = (await (error as { context?: Response }).context?.json())?.message ?? text; } catch { /* keep */ }
      setMsg(`Test failed: ${text}`);
    } else {
      const secs = typeof r.ms === "number" ? r.ms / 1000 : null;
      // A one-word reply should be quick. Many seconds means a thinking model or a busy free tier: fine for an overnight job, tiring for a button.
      const speed = secs === null ? "" : secs < 4 ? ` Answered in ${secs.toFixed(1)} s: fast enough.` : secs < 10 ? ` Answered in ${secs.toFixed(1)} s: a little slow for buttons.` : ` Answered in ${secs.toFixed(1)} s: too slow for everyday use. Try a smaller, non-reasoning model, or a faster provider.`;
      setMsg(`Works: ${r.model} replied “${String(r.reply).slice(0, 40)}”.${speed}`);
    }
    void load();
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <KeyCard primary provider={providers.find((x) => !x.is_backup)} onSaved={load} onTest={() => test(false)} />
        <KeyCard primary={false} provider={providers.find((x) => x.is_backup)} onSaved={load} onTest={() => test(true)} />
      </div>
      {msg ? <p role="status" className="text-base">{msg}</p> : null}
      <Card title="Limits and privacy">
        {p ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Daily token cap" hint={usage ? `Used today: ${usage.tokens.toLocaleString()} tokens in ${usage.calls} calls` : undefined}>
              <Input type="number" min={0} step={10000} defaultValue={p.ai_daily_cap_tokens} onBlur={(e) => save({ ai_daily_cap_tokens: Number(e.target.value) })} />
            </Field>
            <div className="space-y-2 sm:col-span-2">
              <Check label="Mask phone numbers and email addresses before sending" checked={p.ai_redact} onChange={(v) => save({ ai_redact: v })} />
              <Check label="Keep the text of the last 100 calls (for the log below)" checked={p.ai_log} onChange={(v) => save({ ai_log: v })} />
              <p className="text-sm muted">Spaces marked “Never send to AI” in their settings are always left out. Your key is stored in Supabase Vault and only the server function can read it; the browser never sees it again.</p>
            </div>
          </div>
        ) : null}
      </Card>
      {p ? (
        <Card title="In the background" actions={<span className="text-sm muted">Uses your key; every change can be undone</span>}>
          <div className="space-y-2">
            <Check label="Fill in details on new tasks: a short description, the type, priority and due date" checked={p.ai_background?.autofill !== false} onChange={(v) => save({ ai_background: { ...p.ai_background, autofill: v } })} />
            <p className="-mt-1 pb-1 pl-6 text-sm muted">Runs a moment after you add a task, or one arrives from the phone. It only fills what is blank. It never rewrites your title or anything you set, and each change shows an Undo.</p>
            <Check label="Sort new Inbox items into tasks, promises and decisions" checked={!!p.ai_background?.inbox_triage} onChange={(v) => save({ ai_background: { ...p.ai_background, inbox_triage: v } })} />
            <Check label="Each day, flag promises that look likely to slip" checked={!!p.ai_background?.commitment_scan} onChange={(v) => save({ ai_background: { ...p.ai_background, commitment_scan: v } })} />
            <p className="text-sm muted">Suggestions wait in the Inbox for you to apply or dismiss. They count towards the daily cap, follow the switches below, and leave out never-send spaces.</p>
          </div>
        </Card>
      ) : null}
      <Card title="AI actions" actions={<>
        <span className="text-sm muted">Turn any off; edit its instruction</span>
        {Object.values(settings).some((x) => x.prompt_override) ? <Button size="sm" tone="ghost" onClick={async () => {
          if (!confirm("Put every edited instruction back to the default?")) return;
          for (const [feature, x] of Object.entries(settings)) if (x.prompt_override) await supabase.rpc("pm_ai_set_feature", { p_feature: feature, p_enabled: x.enabled, p_prompt: null });
          void load();
        }}>Reset all instructions</Button> : null}
      </>}>
        <p className="mb-3 text-sm muted">An edited instruction replaces the default one for that action. The reply format, the rule that every change must point at a real item, and the quote check for text the AI reads are added by the server and cannot be edited, so a bad instruction makes poorer suggestions but cannot change anything without your say-so. If an action starts giving odd answers, reset it.</p>
        <div className="space-y-3">
          {AI_MODULES.map((m) => {
            const acts = AI_ACTIONS.filter((a) => a.module === m);
            if (!acts.length) return null;
            return (
              <div key={m}>
                <h4 className="mb-1 text-base font-bold tracking-tight">{m}</h4>
                {acts.map((a) => <ActionRow key={a.id} id={a.id} label={a.label} prompt={a.prompt} s={settings[a.id]} onSaved={load} />)}
              </div>
            );
          })}
        </div>
      </Card>
      <Card title="Recent AI calls" actions={log.length ? <Button size="sm" onClick={async () => { await supabase.from("pm_ai_call_log").delete().neq("feature", ""); void load(); }}>Clear log</Button> : null}>
        {log.length ? (
          <ul className="divide-y line text-base">
            {log.map((l) => (
              <li key={l.id} className="py-2">
                <details>
                  <summary className="flex cursor-pointer flex-wrap gap-2">
                    <span className="w-36 text-sm muted">{fmtStamp(l.at)}</span>
                    <span className="font-semibold">{l.feature}</span>
                    <span className="text-sm muted">{l.model}</span>
                    <Badge className={l.ok ? "" : "bg-bad-soft text-bad"}>{l.ok ? `${l.tokens_in + l.tokens_out} tokens` : "failed"}</Badge>
                    {l.error ? <span className="text-sm text-bad">{l.error}</span> : null}
                  </summary>
                  {l.text_sent ? <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded-sm bg-surface-2 p-2 text-sm">{l.text_sent}</pre> : <p className="text-sm muted">Text not kept.</p>}
                  {l.raw_reply ? <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded-sm bg-surface-2 p-2 text-sm">{l.raw_reply}</pre> : null}
                </details>
              </li>
            ))}
          </ul>
        ) : <Empty>No AI calls yet.</Empty>}
      </Card>
    </div>
  );
}

function KeyCard({ primary, provider, onSaved, onTest }: { primary: boolean; provider?: AiProvider; onSaved: () => void; onTest: () => void }) {
  const { toast } = useStore();
  const [kind, setKind] = useState<AiProvider["kind"]>(provider?.kind ?? "anthropic");
  const [model, setModel] = useState(provider?.model ?? "claude-opus-5-5");
  const [baseUrl, setBaseUrl] = useState(provider?.base_url ?? "");
  const [key, setKey] = useState("");
  const [reauth, setReauth] = useState(false);
  useEffect(() => {
    if (!provider) return;
    setKind(provider.kind); setModel(provider.model); setBaseUrl(provider.base_url ?? "");
  }, [provider]);

  const save = async () => {
    const { error } = await supabase.rpc("pm_ai_save_key", { p_kind: kind, p_base_url: kind === "anthropic" ? null : baseUrl, p_model: model, p_key: key || null, p_is_backup: !primary });
    if (error?.code === "PM401") { setReauth(true); return; }
    if (error) { toast({ text: errorText(error), tone: "error" }); return; }
    setKey("");
    toast({ text: "AI key saved", tone: "ok" });
    onSaved();
  };
  const remove = async () => {
    const { error } = await supabase.rpc("pm_ai_delete_key", { p_is_backup: !primary });
    if (error?.code === "PM401") { setReauth(true); return; }
    if (error) toast({ text: errorText(error), tone: "error" });
    onSaved();
  };

  return (
    <Card title={primary ? "Your AI key" : "Backup key (optional)"} actions={provider ? <Badge>•••• {provider.key_last4}</Badge> : <Badge className="bg-warn-soft text-warn">none</Badge>}>
      <div className="space-y-3">
        <Field label="Provider">
          <Select className="w-full" value={kind} onChange={(e) => {
            const k = e.target.value as AiProvider["kind"];
            setKind(k);
            if (k === "anthropic" && !provider) setModel("claude-opus-5-5");
            if (k === "openai_compatible" && !provider) setModel("");
          }}>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="openai_compatible">OpenAI-compatible endpoint</option>
          </Select>
        </Field>
        {kind === "openai_compatible" ? <Field label="Base URL" hint="Must start with https://, e.g. https://api.example.com/v1"><Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} /></Field> : null}
        <Field label="Model"><Input value={model} onChange={(e) => setModel(e.target.value)} placeholder={kind === "anthropic" ? "claude-opus-5-5" : "model name"} /></Field>
        <Field label="API key" hint={provider ? "Leave empty to keep the saved key." : "Stored in Vault. Shown here only as its last four characters."}>
          <Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={provider ? "unchanged" : "paste your key"} />
        </Field>
        <div className="flex gap-2">
          <Button tone="primary" onClick={save} disabled={!model.trim() || (!provider && !key.trim())}>Save</Button>
          {provider ? <Button onClick={onTest}>Test</Button> : null}
          {provider ? <Button tone="ghost" onClick={remove}>Remove</Button> : null}
        </div>
      </div>
      {reauth ? <ReauthDialog onClose={() => setReauth(false)} onDone={() => { setReauth(false); void save(); }} /> : null}
    </Card>
  );
}

function ActionRow({ id, label, prompt, s, onSaved }: { id: string; label: string; prompt: string; s?: { enabled: boolean; prompt_override: string | null }; onSaved: () => void }) {
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState(s?.prompt_override ?? "");
  const enabled = s?.enabled ?? true;
  const set = async (en: boolean, override: string | null) => {
    await supabase.rpc("pm_ai_set_feature", { p_feature: id, p_enabled: en, p_prompt: override });
    onSaved();
  };
  return (
    <div className="py-1">
      <div className="flex items-center gap-2 text-base">
        <Check label={label} checked={enabled} onChange={(v) => set(v, s?.prompt_override ?? null)} />
        {s?.prompt_override ? <Badge>edited</Badge> : null}
        <button type="button" className="ml-auto text-sm text-brand inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline" onClick={() => setEdit((v) => !v)}>{edit ? "Close" : "Instruction"}</button>
      </div>
      {edit ? (
        <div className="ml-6 mt-1 space-y-1">
          <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={prompt} />
          {text ? <details className="text-sm muted"><summary className="cursor-pointer">Default instruction</summary><p className="mt-1 whitespace-pre-wrap">{prompt}</p></details> : null}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => set(enabled, text || null)}>Save instruction</Button>
            {s?.prompt_override ? <Button size="sm" tone="ghost" onClick={() => { setText(""); void set(enabled, null); }}>Use default</Button> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
