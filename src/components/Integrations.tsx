"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { errorText, useStore } from "@/lib/data/store";
import { useSession } from "@/components/AuthGate";
import type { ApiToken, IntegrationRow, Webhook, WebhookDelivery } from "@/lib/types";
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
  return <code className="block overflow-x-auto whitespace-pre rounded-lg bg-black/5 p-2 text-xs dark:bg-white/10">{children}</code>;
}

/** Settings, Integrations: FR-INT-1, FR-INT-2, FR-INT-3. */
export function IntegrationsTab() {
  const [rows, setRows] = useState<IntegrationRow[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase.from("pm_integration").select("owner, kind, config, secret_last4, updated_at");
    setRows((data ?? []) as IntegrationRow[]);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const row = (k: IntegrationRow["kind"]) => rows.find((r) => r.kind === k);
  return (
    <div className="grid max-w-4xl gap-4">
      <ForwardEmail />
      <Slack row={row("slack")} onSaved={load} />
      <PreviewTokens rows={rows} onSaved={load} />
      <ApiTokens />
      <Webhooks />
    </div>
  );
}

// ---------------------------------------------------------------------------
// FR-INT-2: forward-to-inbox
// ---------------------------------------------------------------------------
function ForwardEmail() {
  const { data, reload, toast } = useStore();
  const session = useSession();
  const token = data.profile?.inbound_token ?? null;
  const [senders, setSenders] = useState((data.profile?.inbound_senders ?? []).join(", "));
  const [log, setLog] = useState<{ kind: string; sender: string | null; accepted: boolean; reason: string | null; created_at: string }[]>([]);
  useEffect(() => { setSenders((data.profile?.inbound_senders ?? []).join(", ")); }, [data.profile?.inbound_senders]);
  useEffect(() => {
    void supabase.from("pm_inbound_log").select("kind, sender, accepted, reason, created_at").order("created_at", { ascending: false }).limit(8)
      .then(({ data: d }) => setLog((d ?? []) as typeof log));
  }, [token]);
  const rotate = async () => {
    const { error } = await supabase.rpc("pm_rotate_inbound_token");
    if (error) toast({ text: errorText(error), tone: "error" });
    else toast({ text: token ? "New addresses made; the old ones stop working now" : "Addresses made", tone: "ok" });
    await reload();
  };
  const saveSenders = async () => {
    const list = senders.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
    const { error } = await supabase.from("pm_profile").update({ inbound_senders: list }).eq("owner", session?.user.id ?? "");
    if (error) toast({ text: errorText(error), tone: "error" }); else toast({ text: "Allow list saved", tone: "ok" });
    await reload();
  };
  const url = token ? fnUrl(`inbound/email?t=${token}`) : null;
  return (
    <Card title="Forward email to your Inbox">
      <p className="text-sm muted">
        Mail you forward becomes an Inbox item with the subject and what was written (the quoted thread and signature are dropped).
        Your email provider posts each message to the address below; the guide in SETUP.md shows Postmark, SendGrid, Mailgun, Resend and Cloudflare.
      </p>
      {url ? (
        <div className="mt-2 flex items-center gap-2"><Code>{url}</Code><Copy text={url} /></div>
      ) : <p className="mt-2 text-sm">No address yet.</p>}
      <div className="mt-2 flex gap-2">
        <Button onClick={rotate}>{token ? "Make new addresses" : "Make my addresses"}</Button>
        {token ? <span className="self-center text-xs muted">Making new ones also changes the Slack address.</span> : null}
      </div>
      <Field label="Also accept mail from" hint={`Your sign-in address (${session?.user.email ?? "your email"}) is always accepted. Anything else is refused and logged.`} className="mt-3">
        <div className="flex gap-2">
          <Input value={senders} placeholder="boss@company.com, assistant@company.com" onChange={(e) => setSenders(e.target.value)} />
          <Button onClick={saveSenders}>Save</Button>
        </div>
      </Field>
      {log.length ? (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer muted">Recent messages</summary>
          <ul className="mt-1 space-y-0.5 text-xs">
            {log.map((l, i) => (
              <li key={i}>{new Date(l.created_at).toLocaleString()} · {l.kind} · {l.sender ?? "?"} · {l.accepted ? "added" : `refused: ${l.reason}`}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// FR-INT-2: Slack message shortcut
// ---------------------------------------------------------------------------
function Slack({ row, onSaved }: { row?: IntegrationRow; onSaved: () => void }) {
  const { data, toast } = useStore();
  const [secret, setSecret] = useState("");
  const token = data.profile?.inbound_token ?? null;
  const url = token ? fnUrl(`inbound/slack?t=${token}`) : null;
  const manifest = `display_information:
  name: PM Inbox
features:
  bot_user:
    display_name: PM Inbox
  shortcuts:
    - name: Add to PM Inbox
      type: message
      callback_id: pm_inbox
      description: Send this message to your PM Workspace Inbox
oauth_config:
  scopes:
    bot:
      - commands
settings:
  interactivity:
    is_enabled: true
    request_url: ${url ?? "<make your addresses first>"}`;
  const save = async () => {
    const { error } = await supabase.rpc("pm_set_integration", { p_kind: "slack", p_secret: secret, p_config: {} });
    if (error) toast({ text: errorText(error), tone: "error" });
    else { toast({ text: "Signing secret saved", tone: "ok" }); setSecret(""); onSaved(); }
  };
  return (
    <Card title="Slack: send a message to your Inbox" actions={row?.secret_last4 ? <Badge>Connected · …{row.secret_last4}</Badge> : null}>
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        <li>At api.slack.com/apps choose <b>Create New App</b>, <b>From an app manifest</b>, pick your workspace and paste this manifest:</li>
      </ol>
      <div className="mt-1 flex items-start gap-2"><Code>{manifest}</Code><Copy text={manifest} /></div>
      <ol start={2} className="mt-2 list-decimal space-y-1 pl-5 text-sm">
        <li>Install it to your workspace.</li>
        <li>From <b>Basic Information</b>, copy the <b>Signing Secret</b> and save it here. Requests without a valid signature are refused.</li>
        <li>On any message, open <b>More actions</b> (⋯) and choose <b>Add to PM Inbox</b>. Only you see the confirmation.</li>
      </ol>
      <div className="mt-2 flex gap-2">
        <Input type="password" autoComplete="off" placeholder={row?.secret_last4 ? "Replace the signing secret" : "Signing secret"} value={secret} onChange={(e) => setSecret(e.target.value)} />
        <Button onClick={save} disabled={!secret.trim()}>Save</Button>
        {row ? <Button tone="ghost" onClick={async () => { await supabase.rpc("pm_clear_integration", { p_kind: "slack" }); onSaved(); }}>Disconnect</Button> : null}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// FR-INT-1: read-only tokens for link previews
// ---------------------------------------------------------------------------
function PreviewTokens({ rows, onSaved }: { rows: IntegrationRow[]; onSaved: () => void }) {
  const { toast } = useStore();
  const [gh, setGh] = useState("");
  const [ln, setLn] = useState("");
  const jira = rows.find((r) => r.kind === "jira");
  const [jSite, setJSite] = useState(jira?.config?.site ?? "");
  const [jEmail, setJEmail] = useState(jira?.config?.email ?? "");
  const [jTok, setJTok] = useState("");
  useEffect(() => { setJSite(jira?.config?.site ?? ""); setJEmail(jira?.config?.email ?? ""); }, [jira?.config?.site, jira?.config?.email]);
  const save = async (kind: "github" | "linear" | "jira", secret: string, config: Record<string, string> = {}) => {
    const { error } = await supabase.rpc("pm_set_integration", { p_kind: kind, p_secret: secret || null, p_config: config });
    if (error) toast({ text: errorText(error), tone: "error" }); else { toast({ text: "Saved", tone: "ok" }); onSaved(); }
  };
  const clear = async (kind: string) => { await supabase.rpc("pm_clear_integration", { p_kind: kind }); onSaved(); };
  const last4 = (k: string) => rows.find((r) => r.kind === k)?.secret_last4;
  return (
    <Card title="Link previews">
      <p className="text-sm muted">
        Paste a Jira, Linear, GitHub or Google Docs link in a task&apos;s notes or the Inbox to see its title and status.
        It only reads. Use read-only tokens; they are kept in Supabase Vault and used only by the link-preview function.
        Public GitHub links and public pages work without any token.
      </p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Field label="GitHub" hint={last4("github") ? `Saved …${last4("github")}` : "A fine-grained token with read access to Issues and Pull requests"}>
          <div className="flex gap-2">
            <Input type="password" autoComplete="off" value={gh} onChange={(e) => setGh(e.target.value)} placeholder="github_pat_…" />
            <Button onClick={() => { void save("github", gh); setGh(""); }} disabled={!gh}>Save</Button>
            {last4("github") ? <Button tone="ghost" onClick={() => clear("github")}>Remove</Button> : null}
          </div>
        </Field>
        <Field label="Linear" hint={last4("linear") ? `Saved …${last4("linear")}` : "A personal API key (Settings, Security & access)"}>
          <div className="flex gap-2">
            <Input type="password" autoComplete="off" value={ln} onChange={(e) => setLn(e.target.value)} placeholder="lin_api_…" />
            <Button onClick={() => { void save("linear", ln); setLn(""); }} disabled={!ln}>Save</Button>
            {last4("linear") ? <Button tone="ghost" onClick={() => clear("linear")}>Remove</Button> : null}
          </div>
        </Field>
      </div>
      <fieldset className="mt-3 rounded-lg border line p-3">
        <legend className="px-1 text-sm font-medium">Jira Cloud {last4("jira") ? <Badge>Saved …{last4("jira")}</Badge> : null}</legend>
        <div className="grid gap-2 md:grid-cols-3">
          <Field label="Site"><Input value={jSite} onChange={(e) => setJSite(e.target.value)} placeholder="https://acme.atlassian.net" /></Field>
          <Field label="Email"><Input value={jEmail} onChange={(e) => setJEmail(e.target.value)} placeholder="you@company.com" /></Field>
          <Field label="API token"><Input type="password" autoComplete="off" value={jTok} onChange={(e) => setJTok(e.target.value)} /></Field>
        </div>
        <div className="mt-2 flex gap-2">
          <Button onClick={() => { void save("jira", jTok, { site: jSite.trim(), email: jEmail.trim() }); setJTok(""); }}
            disabled={!/^https:\/\//.test(jSite.trim()) || !jEmail.includes("@") || (!jTok && !jira)}>Save</Button>
          {jira ? <Button tone="ghost" onClick={() => clear("jira")}>Remove</Button> : null}
        </div>
      </fieldset>
    </Card>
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
      <p className="text-sm muted">For your own scripts and automations (Zapier, n8n, Shortcuts). Each token is shown once and stored only as a hash. Calls are limited to 120 a minute and logged.</p>
      <div className="mt-2 flex items-center gap-2"><Code>{base}</Code><Copy text={base} /></div>
      <details className="mt-2 text-sm">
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
        <table className="mt-3 w-full text-sm">
          <thead><tr className="text-left text-xs muted"><th>Name</th><th>Token</th><th>Scopes</th><th>Last used</th><th>Expires</th><th /></tr></thead>
          <tbody>
            {live.map((t) => (
              <tr key={t.id} className="border-t line">
                <td className="py-1">{t.name}</td>
                <td className="font-mono text-xs">{t.prefix}…</td>
                <td>{t.scopes.join(", ")}</td>
                <td className="text-xs">{t.last_used_at ? new Date(t.last_used_at).toLocaleString() : "Never"}</td>
                <td className="text-xs">{t.expires_at ? new Date(t.expires_at).toLocaleDateString() : "Never"}</td>
                <td className="text-right"><Button size="sm" tone="danger" onClick={async () => { await supabase.rpc("pm_revoke_api_token", { p_id: t.id }); await load(); }}>Revoke</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <div className="mt-3"><Empty>No live tokens.</Empty></div>}
      {calls.length ? (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer muted">Recent calls</summary>
          <ul className="mt-1 space-y-0.5 font-mono text-xs">
            {calls.map((c, i) => <li key={i}>{new Date(c.at).toLocaleTimeString()} {c.method} {c.path} → {c.status ?? "…"}</li>)}
          </ul>
        </details>
      ) : null}
      <Modal open={!!shown} onClose={() => setShown(null)} title="Your new token" footer={<Button tone="primary" onClick={() => setShown(null)}>I have copied it</Button>}>
        <p className="text-sm">Copy it now. It will not be shown again; if you lose it, revoke it and make another.</p>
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
      <p className="text-sm muted">
        We POST JSON to your https address when something happens, signed with <code>X-PM-Signature-256: sha256=&lt;HMAC-SHA256 of the body&gt;</code>.
        Failed deliveries are retried 8 times over about 4 hours; 20 failures in a row switch a webhook off.
      </p>
      {hooks.length ? (
        <ul className="mt-2 divide-y line">
          {hooks.map((h) => (
            <li key={h.id} className="py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{h.name}</span>
                <Badge className={h.active ? "" : "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300"}>{h.active ? "On" : "Off"}</Badge>
                <span className="truncate text-xs muted">{h.url}</span>
                <span className="ml-auto flex gap-1">
                  <Button size="sm" onClick={async () => { await supabase.rpc("pm_webhook_test", { p_id: h.id }); toast({ text: "Ping queued; it goes out within a minute", tone: "ok" }); setTimeout(load, 1500); }}>Test</Button>
                  <Button size="sm" onClick={() => reveal(h.id)}>Secret</Button>
                  <Button size="sm" onClick={() => setEdit(h)}>Edit</Button>
                </span>
              </div>
              <div className="text-xs muted">
                {h.events.join(", ")}
                {h.last_sent_at ? ` · last delivered ${new Date(h.last_sent_at).toLocaleString()}` : ""}
                {h.last_error ? ` · last error: ${h.last_error}` : ""}
                {h.failures ? ` · ${h.failures} failure${h.failures === 1 ? "" : "s"} in a row` : ""}
              </div>
            </li>
          ))}
        </ul>
      ) : <div className="mt-2"><Empty>No webhooks.</Empty></div>}
      {deliveries.length ? (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer muted">Recent deliveries</summary>
          <ul className="mt-1 space-y-0.5 text-xs">
            {deliveries.map((d) => (
              <li key={d.id}>{new Date(d.created_at).toLocaleString()} · {d.event} · {d.state}{d.status_code ? ` (${d.status_code})` : ""}{d.error ? ` · ${d.error}` : ""}{d.attempts > 1 ? ` · try ${d.attempts}` : ""}</li>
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
        <p className="text-sm">Check each delivery by computing HMAC-SHA256 of the raw body with this secret and comparing it with the X-PM-Signature-256 header.</p>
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
        <legend className="text-sm font-medium">Events</legend>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">
          {EVENTS.map(([id, label]) => <Check key={id} label={label} checked={events.includes(id)} onChange={(v) => toggle(id, v)} />)}
        </div>
      </fieldset>
      <div className="mt-2"><Check label="On" checked={active} onChange={setActive} /></div>
    </Modal>
  );
}
