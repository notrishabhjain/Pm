"use client";

import { fmtClock, fmtDay, fmtStamp } from "@/lib/dates";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { errorText, useStore } from "@/lib/data/store";
import type { ApiToken, Webhook, WebhookDelivery } from "@/lib/types";
import { Badge, Button, Card, Check, Empty, Field, Input, Modal, Select } from "@/components/ui";

const BASE = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
const fnUrl = (path: string) => `${BASE || "https://<project>.supabase.co"}/functions/v1/${path}`;

function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button size="sm" onClick={async () => {
      await navigator.clipboard.writeText(text).catch(() => undefined);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    }}>{done ? "Copied" : label}</Button>
  );
}

function Code({ children }: { children: string }) {
  return <code className="block min-w-0 flex-1 overflow-x-auto whitespace-pre rounded-md bg-surface-2 p-2 text-sm">{children}</code>;
}

/** Settings, Automation: FR-INT-3. */
export function IntegrationsTab() {
  return (
    <div className="grid max-w-4xl gap-4">
      <ApiTokens />
      <Webhooks />
    </div>
  );
}

// ---------------------------------------------------------------------------
// FR-INT-3: personal access tokens and the REST API
// ---------------------------------------------------------------------------
function ApiTokens() {
  const { toast } = useStore();
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [calls, setCalls] = useState<{ method: string; path: string; status: number | null; at: string }[]>([]);
  const [name, setName] = useState("");
  const [write, setWrite] = useState(false);
  const [days, setDays] = useState(90);
  const [shown, setShown] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from("pm_api_token").select("id, name, prefix, scopes, expires_at, revoked_at, last_used_at, created_at").order("created_at", { ascending: false });
    setTokens((data ?? []) as ApiToken[]);
    const { data: c } = await supabase.from("pm_api_call").select("method, path, status, at").order("at", { ascending: false }).limit(10);
    setCalls((c ?? []) as typeof calls);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const create = async () => {
    const { data, error } = await supabase.rpc("pm_create_api_token", { p_name: name.trim(), p_scopes: write ? ["read", "write"] : ["read"], p_days: days });
    if (error) { toast({ text: errorText(error), tone: "error" }); return; }
    setShown((data as { token: string }).token);
    setName("");
    await load();
  };
  const live = tokens.filter((t) => !t.revoked_at && (!t.expires_at || t.expires_at > new Date().toISOString()));
  const base = fnUrl("api/v1");
  return (
    <Card title="API and personal access tokens">
      <p className="text-base muted">For your own scripts and automations (Zapier, n8n, Shortcuts). Each token is shown once and stored only as a hash. Calls are limited to 120 a minute and logged.</p>
      <div className="mt-2 flex items-center gap-2"><Code>{base}</Code><Copy text={base} /></div>
      <details className="mt-2 text-base">
        <summary className="cursor-pointer muted">Endpoints and an example</summary>
        <Code>{`GET    /v1/me
GET    /v1/spaces
GET    /v1/tasks?space_id=&category=todo,doing&updated_since=&due_before=&limit=100
GET    /v1/tasks/:id
POST   /v1/tasks          {"title": "...", "due_at": "...", "priority": "P1", "space_id": "..."}
PATCH  /v1/tasks/:id      {"category": "done"}
DELETE /v1/tasks/:id      (to Trash)
GET    /v1/commitments?status=open&direction=owe
POST   /v1/commitments    {"direction": "owe", "what": "..."}
PATCH  /v1/commitments/:id
GET    /v1/deliverables
GET    /v1/objectives
POST   /v1/inbox          {"text": "..."}

curl -H "Authorization: Bearer pmw_…" ${base}/tasks?category=todo`}</Code>
      </details>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="n8n at home" /></Field>
        <Field label="Expires">
          <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={30}>In 30 days</option><option value={90}>In 90 days</option><option value={365}>In a year</option><option value={0}>Never</option>
          </Select>
        </Field>
        <div className="pb-2"><Check label="Can write" checked={write} onChange={setWrite} /></div>
        <Button tone="primary" className="mb-1" onClick={create} disabled={!name.trim()}>Create token</Button>
      </div>
      {live.length ? (
        <div className="overflow-x-auto"><table className="sheet-table text-base">
          <thead><tr className="text-left text-sm muted"><th>Name</th><th>Token</th><th>Scopes</th><th>Last used</th><th>Expires</th><th /></tr></thead>
          <tbody>
            {live.map((t) => (
              <tr key={t.id} className="border-t line">
                <td className="py-1">{t.name}</td>
                <td className="font-mono text-sm">{t.prefix}…</td>
                <td>{t.scopes.join(", ")}</td>
                <td className="text-sm">{t.last_used_at ? fmtStamp(t.last_used_at) : "Never"}</td>
                <td className="text-sm">{t.expires_at ? fmtDay(t.expires_at) : "Never"}</td>
                <td className="text-right"><Button size="sm" tone="danger" onClick={async () => { await supabase.rpc("pm_revoke_api_token", { p_id: t.id }); await load(); }}>Revoke</Button></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <div className="mt-3"><Empty>No live tokens.</Empty></div>}
      {calls.length ? (
        <details className="mt-2 text-base">
          <summary className="cursor-pointer muted">Recent calls</summary>
          <ul className="mt-1 space-y-1 font-mono text-sm">
            {calls.map((c, i) => <li key={i}>{fmtClock(c.at)} {c.method} {c.path} → {c.status ?? "…"}</li>)}
          </ul>
        </details>
      ) : null}
      <Modal open={!!shown} onClose={() => setShown(null)} title="Your new token" footer={<Button tone="primary" onClick={() => setShown(null)}>I have copied it</Button>}>
        <p className="text-base">Copy it now. It will not be shown again; if you lose it, revoke it and make another.</p>
        <div className="mt-2 flex items-center gap-2"><Code>{shown ?? ""}</Code><Copy text={shown ?? ""} /></div>
      </Modal>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// FR-INT-3: webhooks
// ---------------------------------------------------------------------------
const EVENTS: [string, string][] = [
  ["task.*", "All task events"], ["task.created", "Task created"], ["task.completed", "Task completed"], ["task.updated", "Task changed"],
  ["task.deleted", "Task deleted"], ["commitment.*", "All commitment events"], ["commitment.closed", "Commitment kept, broken or cancelled"],
  ["deliverable.*", "All deliverable events"], ["deliverable.accepted", "Deliverable accepted"], ["inbox.created", "Inbox item captured"],
];

function Webhooks() {
  const { toast } = useStore();
  const [hooks, setHooks] = useState<Webhook[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [edit, setEdit] = useState<Webhook | "new" | null>(null);
  const [secret, setSecret] = useState<{ id: string; value: string } | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from("pm_webhook").select("id, name, url, events, active, failures, last_status, last_error, last_sent_at, created_at").order("created_at");
    setHooks((data ?? []) as Webhook[]);
    const { data: d } = await supabase.from("pm_webhook_delivery").select("id, webhook_id, event, state, attempts, status_code, error, created_at, sent_at").order("created_at", { ascending: false }).limit(15);
    setDeliveries((d ?? []) as WebhookDelivery[]);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const reveal = async (id: string, rotate = false) => {
    const { data, error } = await supabase.rpc("pm_webhook_secret", { p_id: id, p_rotate: rotate });
    if (error) toast({ text: errorText(error), tone: "error" }); else setSecret({ id, value: String(data) });
  };
  return (
    <Card title="Webhooks" actions={<Button size="sm" onClick={() => setEdit("new")} disabled={hooks.length >= 10}>Add webhook</Button>}>
      <p className="text-base muted">
        We POST JSON to your https address when something happens, signed with <code>X-PM-Signature-256: sha256=&lt;HMAC-SHA256 of the body&gt;</code>.
        Failed deliveries are retried 8 times over about 4 hours; 20 failures in a row switch a webhook off.
      </p>
      {hooks.length ? (
        <ul className="mt-2 divide-y line">
          {hooks.map((h) => (
            <li key={h.id} className="py-2 text-base">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{h.name}</span>
                <Badge className={h.active ? "" : "bg-bad-soft text-bad"}>{h.active ? "On" : "Off"}</Badge>
                <span className="break-words text-sm muted">{h.url}</span>
                <span className="ml-auto flex gap-1">
                  <Button size="sm" onClick={async () => { await supabase.rpc("pm_webhook_test", { p_id: h.id }); toast({ text: "Ping queued; it goes out within a minute", tone: "ok" }); setTimeout(load, 1500); }}>Test</Button>
                  <Button size="sm" onClick={() => reveal(h.id)}>Secret</Button>
                  <Button size="sm" onClick={() => setEdit(h)}>Edit</Button>
                </span>
              </div>
              <div className="text-sm muted">
                {h.events.join(", ")}
                {h.last_sent_at ? ` · last delivered ${fmtStamp(h.last_sent_at)}` : ""}
                {h.last_error ? ` · last error: ${h.last_error}` : ""}
                {h.failures ? ` · ${h.failures} failure${h.failures === 1 ? "" : "s"} in a row` : ""}
              </div>
            </li>
          ))}
        </ul>
      ) : <div className="mt-2"><Empty>No webhooks.</Empty></div>}
      {deliveries.length ? (
        <details className="mt-2 text-base">
          <summary className="cursor-pointer muted">Recent deliveries</summary>
          <ul className="mt-1 space-y-1 text-sm">
            {deliveries.map((d) => (
              <li key={d.id}>{fmtStamp(d.created_at)} · {d.event} · {d.state}{d.status_code ? ` (${d.status_code})` : ""}{d.error ? ` · ${d.error}` : ""}{d.attempts > 1 ? ` · try ${d.attempts}` : ""}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {edit ? <WebhookEditor hook={edit === "new" ? null : edit} onClose={() => { setEdit(null); void load(); }} /> : null}
      <Modal open={!!secret} onClose={() => setSecret(null)} title="Signing secret" footer={
        <>
          <Button className="mr-auto" onClick={() => secret && reveal(secret.id, true)}>Make a new secret</Button>
          <Button tone="primary" onClick={() => setSecret(null)}>Done</Button>
        </>
      }>
        <p className="text-base">Check each delivery by computing HMAC-SHA256 of the raw body with this secret and comparing it with the X-PM-Signature-256 header.</p>
        <div className="mt-2 flex items-center gap-2"><Code>{secret?.value ?? ""}</Code><Copy text={secret?.value ?? ""} /></div>
      </Modal>
    </Card>
  );
}

function WebhookEditor({ hook, onClose }: { hook: Webhook | null; onClose: () => void }) {
  const { toast } = useStore();
  const [name, setName] = useState(hook?.name ?? "");
  const [url, setUrl] = useState(hook?.url ?? "");
  const [events, setEvents] = useState<string[]>(hook?.events ?? ["task.*"]);
  const [active, setActive] = useState(hook?.active ?? true);
  const save = async () => {
    const { error } = await supabase.rpc("pm_webhook_save", { p_id: hook?.id ?? null, p_name: name.trim(), p_url: url.trim(), p_events: events, p_active: active });
    if (error) { toast({ text: errorText(error), tone: "error" }); return; }
    toast({ text: "Webhook saved", tone: "ok" });
    onClose();
  };
  const toggle = (e: string, on: boolean) => setEvents(on ? [...events, e] : events.filter((x) => x !== e));
  return (
    <Modal open onClose={onClose} title={hook ? "Webhook" : "New webhook"} footer={
      <>
        {hook ? <Button tone="danger" className="mr-auto" onClick={async () => { await supabase.rpc("pm_webhook_delete", { p_id: hook.id }); onClose(); }}>Delete</Button> : null}
        <Button onClick={onClose}>Cancel</Button>
        <Button tone="primary" onClick={save} disabled={!name.trim() || !/^https:\/\//.test(url.trim()) || !events.length}>Save</Button>
      </>
    }>
      <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
      <Field label="Address" hint="https only"><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://hooks.example.com/pm" /></Field>
      <fieldset className="mt-2">
        <legend className="text-base font-semibold">Events</legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">
          {EVENTS.map(([id, label]) => <Check key={id} label={label} checked={events.includes(id)} onChange={(v) => toggle(id, v)} />)}
        </div>
      </fieldset>
      <div className="mt-2"><Check label="On" checked={active} onChange={setActive} /></div>
    </Modal>
  );
}
