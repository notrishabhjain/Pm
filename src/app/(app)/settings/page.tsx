"use client";

import { COMMON_ZONES, fmtStamp, offsetLabel, zoneLabel } from "@/lib/dates";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AI_ACTIONS, AI_MODULES } from "@shared/ai";
import { supabase } from "@/lib/supabase";
import { errorText, useStore } from "@/lib/data/store";
import { usePhoneSync, useSyncNow } from "@/lib/data/phoneSync";
import { ago, syncSummary } from "@/lib/syncText";
import { MAPPING_TABLE } from "@/lib/sync/mapping";
import { WEIGHT_KEYS } from "@/lib/scoring";
import { pushConfigured, pushSupported, subscribePush, unsubscribePush } from "@/lib/push";
import { PRIORITIES, type AiCallLog, type AiProvider, type Profile, type SyncLogRow, type TmMapping } from "@/lib/types";
import { useSession } from "@/components/AuthGate";
import { IntegrationsTab } from "@/components/Integrations";
import { Badge, Button, Card, Check, cx, download, Empty, Field, Input, Modal, PageHeader, Select, Tabs, Textarea } from "@/components/ui";

type Tab = "profile" | "ai" | "sync" | "calendar" | "notifications" | "integrations" | "account" | "data";

export default function SettingsPage() {
  return <Suspense><Settings /></Suspense>;
}

function Settings() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = (params.get("tab") as Tab) || "profile";
  return (
    <div>
      <PageHeader title="Settings" />
      <Tabs label="Settings" value={tab} onChange={(t) => router.replace(`/settings?tab=${t}`)} tabs={[
        { id: "profile", label: "Profile" }, { id: "ai", label: "AI" }, { id: "sync", label: "TaskMind sync" }, { id: "calendar", label: "Calendar" },
        { id: "notifications", label: "Notifications" }, { id: "integrations", label: "Integrations" }, { id: "account", label: "Account" }, { id: "data", label: "Your data" },
      ]} />
      {tab === "profile" ? <ProfileTab /> : null}
      {tab === "ai" ? <AiTab /> : null}
      {tab === "sync" ? <SyncTab /> : null}
      {tab === "calendar" ? <CalendarTab /> : null}
      {tab === "notifications" ? <NotifyTab /> : null}
      {tab === "integrations" ? <IntegrationsTab /> : null}
      {tab === "account" ? <AccountTab /> : null}
      {tab === "data" ? <DataTab /> : null}
    </div>
  );
}

function useProfileSave() {
  const { reload, toast } = useStore();
  const session = useSession();
  return useCallback(async (fields: Partial<Profile>) => {
    const { error } = await supabase.from("pm_profile").update(fields).eq("owner", session?.user.id ?? "");
    if (error) toast({ text: errorText(error), tone: "error" });
    await reload();
  }, [reload, toast, session]);
}

const ALL_ZONES: string[] = (() => {
  try { return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf("timeZone"); } catch { return ["Asia/Kolkata", "UTC"]; }
})();

/** India first, then the common zones, then everything else. */
function ZonePicker({ value, onChange }: { value: string; onChange: (z: string) => void }) {
  const common = new Set(COMMON_ZONES.map(([z]) => z));
  const known = common.has(value) || ALL_ZONES.includes(value);
  return (
    <Select className="w-full" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Time zone">
      <optgroup label="Common">
        {COMMON_ZONES.map(([z, label]) => <option key={z} value={z}>{label}, {offsetLabel(z)}</option>)}
      </optgroup>
      <optgroup label="All zones">
        {!known ? <option value={value}>{value}</option> : null}
        {ALL_ZONES.filter((z) => !common.has(z)).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")} ({offsetLabel(z)})</option>)}
      </optgroup>
    </Select>
  );
}

function ProfileTab() {
  const { data } = useStore();
  const p = data.profile;
  const save = useProfileSave();
  if (!p) return <Empty>Loading…</Empty>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="You">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Display name" className="col-span-2"><Input defaultValue={p.display_name ?? ""} onBlur={(e) => save({ display_name: e.target.value || null })} /></Field>
          <Field label="Time zone" className="col-span-2" hint={`Due times, reminders, briefs and quiet hours all follow this. Now: ${zoneLabel(p.time_zone)}.`}><ZonePicker value={p.time_zone} onChange={(z) => save({ time_zone: z })} /></Field>
          <Field label="Week starts on"><Select className="w-full" value={p.week_start} onChange={(e) => save({ week_start: Number(e.target.value) })}>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field>
          <Field label="Working hours from"><Input type="time" value={p.working_hours.start} onChange={(e) => save({ working_hours: { ...p.working_hours, start: e.target.value } })} /></Field>
          <Field label="to"><Input type="time" value={p.working_hours.end} onChange={(e) => save({ working_hours: { ...p.working_hours, end: e.target.value } })} /></Field>
          <Field label="Day size (most tasks ✨ Plan my day picks)"><Select className="w-full" value={p.focus_size} onChange={(e) => save({ focus_size: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 7, 10, 12, 15, 20, 25, 30].map((n) => <option key={n}>{n}</option>)}</Select></Field>
          <Field label="Close out the day at"><Input type="time" value={p.closeout_time} onChange={(e) => save({ closeout_time: e.target.value })} /></Field>
        </div>
      </Card>
      <Card title="Look and words">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Theme"><Select className="w-full" value={p.theme} onChange={(e) => save({ theme: e.target.value as Profile["theme"] })}><option value="system">Follow the device</option><option value="light">Light</option><option value="dark">Dark</option></Select></Field>
          <Field label="Clock"><Select className="w-full" value={p.clock24 ? "24" : "12"} onChange={(e) => save({ clock24: e.target.value === "24" })}><option value="12">12-hour</option><option value="24">24-hour</option></Select></Field>
          {PRIORITIES.map((k) => (
            <Field key={k} label={`${k} means`}><Input defaultValue={p.priority_labels[k]} onBlur={(e) => save({ priority_labels: { ...p.priority_labels, [k]: e.target.value } })} /></Field>
          ))}
        </div>
      </Card>
      <Card title="What Today suggests" className="lg:col-span-2" actions={p.score_weights ? <Button size="sm" tone="ghost" onClick={() => save({ score_weights: null })}>Reset</Button> : null}>
        <p className="mb-3 text-sm muted">How much each reason counts when Today picks suggestions. 0 turns a reason off; 2 counts it double.</p>
        <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
          {WEIGHT_KEYS.map(({ key, label }) => {
            const v = p.score_weights?.[key] ?? 1;
            return (
              <label key={key} className="flex items-center gap-2 text-sm">
                <span className="w-40 shrink-0">{label}</span>
                <input type="range" min={0} max={3} step={0.5} value={v} aria-label={`${label} weight`} className="min-w-0 flex-1 accent-brand-600"
                  onChange={(e) => save({ score_weights: { ...(p.score_weights ?? {}), [key]: Number(e.target.value) } })} />
                <span className="w-8 text-right tabular-nums text-xs muted">×{v}</span>
              </label>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// AI (FR-AI-1, FR-AI-9, FR-AI-11)
// ---------------------------------------------------------------------------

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
      <p className="mb-2 text-sm">Changing the AI key needs your password again.</p>
      <Input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} aria-label="Password" />
      {err ? <p role="alert" className="mt-2 text-sm text-red-600">{err}</p> : null}
    </Modal>
  );
}

function AiTab() {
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
      {msg ? <p role="status" className="text-sm">{msg}</p> : null}
      <Card title="Limits and privacy">
        {p ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Daily token cap" hint={usage ? `Used today: ${usage.tokens.toLocaleString()} tokens in ${usage.calls} calls` : undefined}>
              <Input type="number" min={0} step={10000} defaultValue={p.ai_daily_cap_tokens} onBlur={(e) => save({ ai_daily_cap_tokens: Number(e.target.value) })} />
            </Field>
            <div className="space-y-2 sm:col-span-2">
              <Check label="Mask phone numbers and email addresses before sending" checked={p.ai_redact} onChange={(v) => save({ ai_redact: v })} />
              <Check label="Keep the text of the last 100 calls (for the log below)" checked={p.ai_log} onChange={(v) => save({ ai_log: v })} />
              <p className="text-xs muted">Spaces marked “Never send to AI” in their settings are always left out. Your key is stored in Supabase Vault and only the server function can read it; the browser never sees it again.</p>
            </div>
          </div>
        ) : null}
      </Card>
      {p ? (
        <Card title="In the background" actions={<span className="text-xs muted">Uses your key; every change can be undone</span>}>
          <div className="space-y-2">
            <Check label="Fill in details on new tasks: a short description, the type, priority and due date" checked={p.ai_background?.autofill !== false} onChange={(v) => save({ ai_background: { ...p.ai_background, autofill: v } })} />
            <p className="-mt-1 pb-1 pl-6 text-xs muted">Runs a moment after you add a task, or one arrives from the phone. It only fills what is blank. It never rewrites your title or anything you set, and each change shows an Undo.</p>
            <Check label="Sort new Inbox items into tasks, promises and decisions" checked={!!p.ai_background?.inbox_triage} onChange={(v) => save({ ai_background: { ...p.ai_background, inbox_triage: v } })} />
            <Check label="Each day, flag promises that look likely to slip" checked={!!p.ai_background?.commitment_scan} onChange={(v) => save({ ai_background: { ...p.ai_background, commitment_scan: v } })} />
            <p className="text-xs muted">Suggestions wait in the Inbox for you to apply or dismiss. They count towards the daily cap, follow the switches below, and leave out never-send spaces.</p>
          </div>
        </Card>
      ) : null}
      <Card title="AI actions" actions={<>
        <span className="text-xs muted">Turn any off; edit its instruction</span>
        {Object.values(settings).some((x) => x.prompt_override) ? <Button size="sm" tone="ghost" onClick={async () => {
          if (!confirm("Put every edited instruction back to the default?")) return;
          for (const [feature, x] of Object.entries(settings)) if (x.prompt_override) await supabase.rpc("pm_ai_set_feature", { p_feature: feature, p_enabled: x.enabled, p_prompt: null });
          void load();
        }}>Reset all instructions</Button> : null}
      </>}>
        <p className="mb-3 text-xs muted">An edited instruction replaces the default one for that action. The reply format, the rule that every change must point at a real item, and the quote check for text the AI reads are added by the server and cannot be edited, so a bad instruction makes poorer suggestions but cannot change anything without your say-so. If an action starts giving odd answers, reset it.</p>
        <div className="space-y-3">
          {AI_MODULES.map((m) => {
            const acts = AI_ACTIONS.filter((a) => a.module === m);
            if (!acts.length) return null;
            return (
              <div key={m}>
                <h4 className="mb-1 text-xs font-semibold uppercase muted">{m}</h4>
                {acts.map((a) => <ActionRow key={a.id} id={a.id} label={a.label} prompt={a.prompt} s={settings[a.id]} onSaved={load} />)}
              </div>
            );
          })}
        </div>
      </Card>
      <Card title="Recent AI calls" actions={log.length ? <Button size="sm" onClick={async () => { await supabase.from("pm_ai_call_log").delete().neq("feature", ""); void load(); }}>Clear log</Button> : null}>
        {log.length ? (
          <ul className="divide-y line text-sm">
            {log.map((l) => (
              <li key={l.id} className="py-1.5">
                <details>
                  <summary className="flex cursor-pointer flex-wrap gap-2">
                    <span className="w-36 text-xs muted">{fmtStamp(l.at)}</span>
                    <span className="font-medium">{l.feature}</span>
                    <span className="text-xs muted">{l.model}</span>
                    <Badge className={l.ok ? "" : "bg-red-100 text-red-800"}>{l.ok ? `${l.tokens_in + l.tokens_out} tokens` : "failed"}</Badge>
                    {l.error ? <span className="text-xs text-red-700">{l.error}</span> : null}
                  </summary>
                  {l.text_sent ? <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded bg-black/5 p-2 text-[11px]">{l.text_sent}</pre> : <p className="text-xs muted">Text not kept.</p>}
                  {l.raw_reply ? <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded bg-black/5 p-2 text-[11px]">{l.raw_reply}</pre> : null}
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
    <Card title={primary ? "Your AI key" : "Backup key (optional)"} actions={provider ? <Badge>•••• {provider.key_last4}</Badge> : <Badge className="bg-amber-100 text-amber-800">none</Badge>}>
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
    <div className="py-0.5">
      <div className="flex items-center gap-2 text-sm">
        <Check label={label} checked={enabled} onChange={(v) => set(v, s?.prompt_override ?? null)} />
        {s?.prompt_override ? <Badge>edited</Badge> : null}
        <button type="button" className="ml-auto text-xs text-brand-600" onClick={() => setEdit((v) => !v)}>{edit ? "Close" : "Instruction"}</button>
      </div>
      {edit ? (
        <div className="ml-6 mt-1 space-y-1">
          <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={prompt} />
          {text ? <details className="text-xs muted"><summary className="cursor-pointer">Default instruction</summary><p className="mt-1 whitespace-pre-wrap">{prompt}</p></details> : null}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => set(enabled, text || null)}>Save instruction</Button>
            {s?.prompt_override ? <Button size="sm" tone="ghost" onClick={() => { setText(""); void set(enabled, null); }}>Use default</Button> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// TaskMind sync (FR-SYN-1..12)
// ---------------------------------------------------------------------------

function SyncTab() {
  const { data, reload, toast } = useStore();
  const [maps, setMaps] = useState<TmMapping[]>([]);
  const [log, setLog] = useState<SyncLogRow[]>([]);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [m, l] = await Promise.all([
      supabase.from("pm_tm_mapping").select("*").order("kind").order("tm_value"),
      supabase.from("pm_sync_log").select("*").order("at", { ascending: false }).limit(100),
    ]);
    setMaps((m.data ?? []) as TmMapping[]);
    setLog((l.data ?? []) as SyncLogRow[]);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const phone = usePhoneSync();
  const syncNow = useSyncNow();
  const paused = data.profile?.tm_sync_paused ?? false;
  const linked = data.tmLinks.filter((l) => l.state === "linked").length;
  const pending = data.tmLinks.filter((l) => l.state === "pending").length;
  const conflicts = log.filter((l) => l.outcome === "conflict" && !l.seen);
  const rpc = async (fn: string, args: Record<string, unknown> = {}, ok?: string) => {
    setBusy(true);
    const { data: r, error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (error) toast({ text: errorText(error), tone: "error" });
    else if (ok) toast({ text: `${ok}${r && typeof r === "object" ? `: ${JSON.stringify(r)}` : ""}`, tone: "ok" });
    await Promise.all([load(), reload()]);
  };
  return (
    <div className="space-y-4">
      <Card title="Sync now" actions={<span className="text-xs muted">Last phone sync: {ago(phone.data?.last_phone_sync ?? null)}</span>}>
        <p className="mb-3 text-sm">
          Changes made here reach the phone within seconds and changes on the phone reach PM the same way. If something looks out of step, press this: it compares every linked task, keeps the later edit, and queues anything new for the phone.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button tone="primary" disabled={syncNow.isPending || paused}
            onClick={() => syncNow.mutate(undefined, {
              onSuccess: (r) => { toast({ text: syncSummary(r), tone: "ok" }); void load(); },
              onError: (e) => toast({ text: errorText(e), tone: "error" }),
            })}>{syncNow.isPending ? "Syncing…" : "Sync now"}</Button>
          {paused ? <span className="text-xs muted">Sync is paused. Resume it below first.</span> : null}
          {phone.data?.waiting ? <span className="text-xs muted">{phone.data.waiting} waiting for the phone to pick up.</span> : null}
        </div>
        <p className="mt-3 text-xs muted">
          The phone checks on its own every few minutes (you choose how often in TaskMind, under Settings → Web access) and instantly when something changes. It works on mobile data as well as Wi-Fi.
        </p>
      </Card>
      <Card title="Status" actions={<Badge className={paused ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}>{paused ? "paused" : "on"}</Badge>}>
        <p className="mb-3 text-sm">{linked} tasks linked · {pending} waiting for the phone to pick them up · {conflicts.length} unseen conflict{conflicts.length === 1 ? "" : "s"}.</p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => rpc("pm_tm_set_paused", { p_paused: !paused }, paused ? "Resumed and caught up" : "Paused")}>{paused ? "Resume sync" : "Pause sync"}</Button>
          <Button disabled={busy} onClick={() => rpc("pm_tm_backfill", {}, "Imported from TaskMind")}>Bring in all TaskMind tasks</Button>
        </div>
        <p className="mt-3 text-xs muted">
          Status, title, notes, due date, reminder, priority and tags flow both ways. Tasks made on the phone arrive here; tasks made here reach the phone within seconds.
          The phone needs the TaskMind update that keeps the web id of new tasks (schema v7, <code>web_origin_id</code>) to link them without a title match.
        </p>
      </Card>
      <Card title="Where TaskMind tasks go" actions={<span className="text-xs muted">Matters and areas from the phone</span>}>
        {maps.length ? (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs muted"><th className="py-1">On the phone</th><th>Goes to</th><th>Ignore</th></tr></thead>
            <tbody>
              {maps.map((m) => (
                <tr key={m.id} className="border-t line">
                  <td className="py-1.5"><Badge>{m.kind}</Badge> {m.tm_label ?? m.tm_value}</td>
                  <td>
                    <Select aria-label="Space" className="py-0.5 text-xs" value={m.space_id ?? ""} onChange={(e) => rpc("pm_tm_set_mapping", { p_kind: m.kind, p_value: m.tm_value, p_space: e.target.value || null, p_ignored: m.ignored }, "Mapping saved")}>
                      <option value="">Inbox</option>
                      {data.spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </Select>
                  </td>
                  <td><input type="checkbox" aria-label="Ignore" checked={m.ignored} onChange={(e) => rpc("pm_tm_set_mapping", { p_kind: m.kind, p_value: m.tm_value, p_space: m.space_id, p_ignored: e.target.checked }, "Mapping saved")} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>No matters or areas seen yet. They appear when TaskMind tasks arrive.</Empty>}
      </Card>
      <Card title="Field mapping">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs muted"><th className="py-1">Here</th><th>To TaskMind</th><th>Back</th></tr></thead>
          <tbody>{MAPPING_TABLE.map((r) => <tr key={r.here} className="border-t line"><td className="py-1">{r.here}</td><td>{r.out}</td><td>{r.back}</td></tr>)}</tbody>
        </table>
      </Card>
      <Card title="Sync log" actions={conflicts.length ? <Button size="sm" onClick={async () => { await supabase.from("pm_sync_log").update({ seen: true }).eq("seen", false); void load(); }}>Mark all seen</Button> : null}>
        {log.length ? (
          <ul className="divide-y line text-sm">
            {log.map((l) => (
              <li key={l.id} className={cx("flex flex-wrap gap-2 py-1.5", l.outcome === "conflict" && !l.seen && "bg-amber-50 dark:bg-amber-950/30")}>
                <span className="w-36 text-xs muted">{fmtStamp(l.at)}</span>
                <Badge>{l.direction === "in" ? "← phone" : "→ phone"}</Badge>
                <span className="font-medium">{l.outcome}</span>
                <span className="min-w-0 flex-1 truncate text-xs muted">{l.detail}{l.lost_value ? ` · lost: ${JSON.stringify(l.lost_value)}` : ""}</span>
                {l.pm_task_id && data.tasks.some((t) => t.id === l.pm_task_id) ? (
                  <span className="flex gap-1">
                    <button type="button" className="text-xs text-brand-600" onClick={() => rpc("pm_tm_resync", { p_task: l.pm_task_id }, "Sent again")}>Resend</button>
                    <button type="button" className="text-xs muted" onClick={() => rpc("pm_tm_unlink", { p_task: l.pm_task_id }, "Unlinked")}>Unlink</button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : <Empty>Nothing has synced yet.</Empty>}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Notifications, account, data
// ---------------------------------------------------------------------------

function NotifyTab() {
  const { data } = useStore();
  const save = useProfileSave();
  const [msg, setMsg] = useState<string | null>(null);
  const p = data.profile;
  if (!p) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="How to reach you">
        <div className="space-y-2">
          <Check label="In the app (the bell)" checked={p.notify.in_app} onChange={(v) => save({ notify: { ...p.notify, in_app: v } })} />
          <Check label="Push to this and other devices" checked={p.notify.push} onChange={(v) => save({ notify: { ...p.notify, push: v } })} />
          <Check label="Email" checked={p.notify.email} onChange={(v) => save({ notify: { ...p.notify, email: v } })} />
          <Field label="Remind me before a timed due date (minutes)"><Input type="number" min={0} defaultValue={p.notify.before_due_min} onBlur={(e) => save({ notify: { ...p.notify, before_due_min: Number(e.target.value) } })} /></Field>
        </div>
      </Card>
      <Card title="This device">
        <p className="mb-2 text-sm muted">{!pushSupported() ? "This browser cannot get push notifications. On iPhone, add the app to the Home Screen and open it from there." : !pushConfigured() ? "Push is not set up on this deployment yet (see SETUP.md)." : "Allow notifications to get reminders even when the app is closed."}</p>
        <div className="flex gap-2">
          <Button tone="primary" disabled={!pushSupported() || !pushConfigured()} onClick={async () => setMsg(await subscribePush())}>Turn on for this device</Button>
          <Button onClick={async () => setMsg(await unsubscribePush())}>Turn off</Button>
        </div>
        {msg ? <p role="status" className="mt-2 text-sm">{msg}</p> : null}
      </Card>
      <Card title="Briefs" actions={<span className="text-xs muted">In the bell, and by push or email if on</span>}>
        <div className="space-y-3">
          {([["morning", "Morning brief", "Focus, what is due and what to chase"], ["evening", "Evening close-out", "What is still open, and tomorrow"]] as const).map(([k, label, help]) => (
            <div key={k} className="flex items-center gap-3">
              <div className="min-w-0 flex-1"><Check label={label} checked={p.briefs[k].on} onChange={(v) => save({ briefs: { ...p.briefs, [k]: { ...p.briefs[k], on: v } } })} /><span className="ml-6 block text-xs muted">{help}</span></div>
              <Input type="time" aria-label={`${label} time`} className="w-32" value={p.briefs[k].at ?? (k === "morning" ? "08:30" : "18:30")} disabled={!p.briefs[k].on}
                onChange={(e) => save({ briefs: { ...p.briefs, [k]: { ...p.briefs[k], at: e.target.value } } })} />
            </div>
          ))}
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1"><Check label="Weekly review reminder" checked={p.briefs.weekly.on} onChange={(v) => save({ briefs: { ...p.briefs, weekly: { ...p.briefs.weekly, on: v } } })} /><span className="ml-6 block text-xs muted">Promises slipping, projects not updated</span></div>
            <Select aria-label="Weekly day" value={p.briefs.weekly.day ?? 5} disabled={!p.briefs.weekly.on} onChange={(e) => save({ briefs: { ...p.briefs, weekly: { ...p.briefs.weekly, day: Number(e.target.value) } } })}>
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d, i) => <option key={d} value={i}>{d}</option>)}
            </Select>
            <Input type="time" aria-label="Weekly time" className="w-32" value={p.briefs.weekly.at ?? "16:00"} disabled={!p.briefs.weekly.on}
              onChange={(e) => save({ briefs: { ...p.briefs, weekly: { ...p.briefs.weekly, at: e.target.value } } })} />
          </div>
          <p className="text-xs muted">A brief with nothing to say is not sent.</p>
        </div>
      </Card>
      <Card title="Quiet hours">
        <div className="grid grid-cols-2 gap-3">
          <Check label="No push or email during quiet hours" checked={p.quiet_hours.enabled} onChange={(v) => save({ quiet_hours: { ...p.quiet_hours, enabled: v } })} />
          <span />
          <Field label="From"><Input type="time" value={p.quiet_hours.start} onChange={(e) => save({ quiet_hours: { ...p.quiet_hours, start: e.target.value } })} /></Field>
          <Field label="To"><Input type="time" value={p.quiet_hours.end} onChange={(e) => save({ quiet_hours: { ...p.quiet_hours, end: e.target.value } })} /></Field>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Calendar (FR-PLN-2, FR-MTG-4): read-only ICS feeds
// ---------------------------------------------------------------------------

function CalendarTab() {
  const { data, apply, reload, toast } = useStore();
  const save = useProfileSave();
  const [name, setName] = useState("Work");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const p = data.profile;
  const valid = /^(https|webcal):\/\/[^\s]+$/i.test(url.trim());
  const sync = async () => {
    setBusy(true);
    const { data: res, error } = await supabase.functions.invoke("calendar", { body: {} });
    setBusy(false);
    const r = res as { ok?: number; failed?: number } | null;
    if (error) toast({ text: `Sync failed: ${errorText(error)}`, tone: "error" });
    else if (r?.failed) toast({ text: `${r.failed} calendar${r.failed === 1 ? "" : "s"} could not be read. See the error below.`, tone: "error" });
    else toast({ text: "Calendar synced", tone: "ok" });
    await reload();
  };
  const add = async () => {
    if (!valid) return;
    const res = await apply([{ op: "create", entity: "calendar_source", fields: { name: name.trim() || "Calendar", ics_url: url.trim() } }], { label: "Calendar added" });
    if (res) { setUrl(""); await sync(); }
  };
  if (!p) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Calendars" actions={data.calendarSources.length ? <Button size="sm" onClick={sync} disabled={busy}>{busy ? "Syncing…" : "Sync now"}</Button> : null}>
        <ul className="space-y-2">
          {data.calendarSources.map((c) => (
            <li key={c.id} className="flex items-start gap-2 text-sm">
              <input type="color" aria-label={`${c.name} colour`} className="mt-0.5 h-5 w-6 shrink-0 cursor-pointer" value={c.colour ?? "#64748b"}
                onChange={(e) => apply([{ op: "update", entity: "calendar_source", id: c.id, fields: { colour: e.target.value } }], { quiet: true })} />
              <div className="min-w-0 flex-1">
                <div className="font-medium">{c.name}</div>
                <div className="truncate text-xs muted">{c.ics_url.replace(/(\/\/[^/]+\/).{8,}/, "$1…")}</div>
                <div className={cx("text-xs", c.last_error ? "text-red-600" : "muted")}>
                  {c.last_error ? `Last sync failed: ${c.last_error}` : c.last_synced_at ? `Synced ${fmtStamp(c.last_synced_at)}` : "Not synced yet"}
                </div>
              </div>
              <button type="button" className="text-xs muted" aria-label={`Remove ${c.name}`} onClick={() => { if (confirm(`Remove ${c.name}? Its meetings disappear from the app.`)) void apply([{ op: "delete", entity: "calendar_source", id: c.id }], { label: "Calendar removed" }); }}>✕</button>
            </li>
          ))}
          {!data.calendarSources.length ? <li className="text-sm muted">No calendars yet.</li> : null}
        </ul>
        <div className="mt-4 grid gap-2 border-t line pt-3">
          <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Secret ICS address" hint="In Outlook: Settings → Calendar → Shared calendars → Publish a calendar → ICS. In Google Calendar: Settings → your calendar → Secret address in iCal format. The app only reads it.">
            <Input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/calendar.ics" />
          </Field>
          <div><Button tone="primary" onClick={add} disabled={!valid || busy}>Add and sync</Button></div>
        </div>
        <p className="mt-3 text-xs muted">Meetings from 30 days back to 60 days ahead are kept, and refreshed every few minutes. The address is a secret: anyone with it can read the calendar.</p>
      </Card>
      <Card title="Meeting prompts">
        <div className="space-y-2">
          <Check label="Remind me to prepare, 30 minutes before a meeting" checked={p.meeting_prompts.prep} onChange={(v) => save({ meeting_prompts: { ...p.meeting_prompts, prep: v } })} />
          <Check label="After a meeting with no notes, ask what was agreed" checked={p.meeting_prompts.agreed} onChange={(v) => save({ meeting_prompts: { ...p.meeting_prompts, agreed: v } })} />
          <p className="text-xs muted">Turn either off for one meeting from the Calendar page.</p>
        </div>
      </Card>
    </div>
  );
}

function AccountTab() {
  const session = useSession();
  const router = useRouter();
  const { toast } = useStore();
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [factors, setFactors] = useState<{ id: string; status: string }[]>([]);
  const loadFactors = useCallback(async () => {
    const f = await supabase.auth.mfa.listFactors();
    setFactors((f.data?.totp ?? []).map((x) => ({ id: x.id, status: x.status })));
  }, []);
  useEffect(() => { void loadFactors(); }, [loadFactors]);

  const changePw = async () => {
    if (pw.length < 10) { toast({ text: "Use at least 10 characters.", tone: "error" }); return; }
    const { error: e1 } = await supabase.auth.signInWithPassword({ email: session?.user.email ?? "", password: cur });
    if (e1) { toast({ text: "The current password is not right.", tone: "error" }); return; }
    const { error } = await supabase.auth.updateUser({ password: pw });
    toast({ text: error ? error.message : "Password changed. TaskMind on the phone uses the same password.", tone: error ? "error" : "ok" });
    setCur(""); setPw("");
  };
  const startEnroll = async () => {
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "PM Workspace" });
    if (error) { toast({ text: error.message, tone: "error" }); return; }
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };
  const verify = async () => {
    if (!enroll) return;
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code });
    if (error) { toast({ text: "That code did not work.", tone: "error" }); return; }
    setEnroll(null); setCode("");
    toast({ text: "Two-factor sign-in is on.", tone: "ok" });
    void loadFactors();
  };
  const verified = factors.filter((f) => f.status === "verified");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Password">
        <div className="space-y-2">
          <Field label="Current password"><Input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
          <Field label="New password"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          <Button tone="primary" onClick={changePw} disabled={!cur || !pw}>Change password</Button>
        </div>
      </Card>
      <Card title="Two-factor sign-in">
        {verified.length ? (
          <div className="space-y-2 text-sm">
            <p>On. You are asked for a code from your authenticator app when you sign in.</p>
            <Button tone="ghost" onClick={async () => { for (const f of verified) await supabase.auth.mfa.unenroll({ factorId: f.id }); void loadFactors(); }}>Turn off</Button>
          </div>
        ) : enroll ? (
          <div className="space-y-2 text-sm">
            <p>Scan this with an authenticator app, then type the code it shows.</p>
            <img src={enroll.qr} alt="QR code for your authenticator app" className="h-40 w-40 bg-white p-1" />
            <p className="break-all text-xs muted">Or enter: {enroll.secret}</p>
            <Input inputMode="numeric" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} />
            <Button tone="primary" onClick={verify}>Verify</Button>
          </div>
        ) : (
          <div className="space-y-2 text-sm"><p className="muted">Off. Recommended, because this app can hold an AI key.</p><Button onClick={startEnroll}>Turn on</Button></div>
        )}
      </Card>
      <Card title="Sessions">
        <p className="mb-2 text-sm muted">Signed in as {session?.user.email}.</p>
        <div className="flex gap-2">
          <Button onClick={async () => { await supabase.auth.signOut({ scope: "local" }); router.replace("/login"); }}>Sign out</Button>
          <Button tone="danger" onClick={async () => { await supabase.auth.signOut({ scope: "global" }); router.replace("/login"); }}>Sign out everywhere</Button>
        </div>
        <p className="mt-2 text-xs muted">“Sign out” ends only this browser. “Everywhere” also ends the TaskMind web page and the phone’s sync — the phone then shows “Signed out by the server” until you sign in again there.</p>
      </Card>
    </div>
  );
}

const EXPORT_TABLES = [
  "pm_profile", "pm_space", "pm_workflow_status", "pm_task", "pm_commitment", "pm_commitment_change", "pm_deliverable", "pm_person", "pm_project_person",
  "pm_sprint", "pm_sprint_snapshot", "pm_phase", "pm_link", "pm_raid_item", "pm_decision", "pm_note", "pm_status_update", "pm_inbox_item", "pm_review",
  "pm_saved_view", "pm_report_template", "pm_tm_mapping", "pm_tm_link",
  "pm_custom_field", "pm_routine", "pm_deliverable_review", "pm_deliverable_version", "pm_weekly_plan",
  "pm_calendar_source", "pm_calendar_event", "pm_attachment", "pm_ai_suggestion",
];

function DataTab() {
  const [busy, setBusy] = useState<string | null>(null);
  const exportAll = async (withFiles: boolean) => {
    setBusy("Reading tables…");
    try {
      const out: Record<string, unknown[]> = {};
      for (const t of EXPORT_TABLES) {
        const rows: unknown[] = [];
        for (let from = 0; ; from += 1000) {
          const { data, error } = await supabase.from(t).select("*").range(from, from + 999);
          if (error || !data) break;
          rows.push(...data);
          if (data.length < 1000) break;
        }
        out[t] = rows;
      }
      const day = new Date().toISOString().slice(0, 10);
      const json = JSON.stringify({ exported_at: new Date().toISOString(), version: 2, tables: out }, null, 2);
      if (!withFiles) { download(`pm-workspace-export-${day}.json`, json, "application/json"); return; }
      // FR-DAT-5: a zip with data.json and every attachment still stored
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      zip.file("data.json", json);
      const files = (out.pm_attachment ?? []) as { id: string; name: string; path: string; deleted_at: string | null }[];
      let n = 0, missing = 0;
      for (const f of files) {
        setBusy(`Adding files ${++n} of ${files.length}…`);
        const { data: blob, error } = await supabase.storage.from("pm-attachments").download(f.path);
        if (error || !blob) { missing++; continue; }
        zip.file(`attachments/${f.id}-${f.name.replace(/[\\/:*?"<>|]+/g, "_")}`, blob);
      }
      if (missing) zip.file("attachments/MISSING.txt", `${missing} file(s) could not be read and are not included.`);
      setBusy("Packing…");
      download(`pm-workspace-export-${day}.zip`, await zip.generateAsync({ type: "blob" }), "application/zip");
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card title="Export everything">
      <p className="mb-3 text-sm muted">Every table of yours, including deleted items still in Trash, and the files attached to items. Your AI key is not included.</p>
      <div className="flex flex-wrap gap-2">
        <Button tone="primary" onClick={() => exportAll(true)} disabled={!!busy}>Download zip (data and files)</Button>
        <Button onClick={() => exportAll(false)} disabled={!!busy}>Data only (JSON)</Button>
      </div>
      {busy ? <p role="status" className="mt-2 text-sm muted">{busy}</p> : null}
    </Card>
  );
}
