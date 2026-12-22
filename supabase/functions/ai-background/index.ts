// Supabase Edge Function: ai-background (FR-AI-9)
//
// Off by default. When switched on in Settings, AI, it runs on a schedule
// with the user's own key:
//   * inbox_triage: new Inbox items since the last run are split into
//     proposed tasks, promises and decisions (the "inbox_split" action);
//   * commitment_scan: once a day, open commitments likely to slip are
//     proposed as "at risk" (the "commitments_slip_risk" action).
// It changes nothing. Proposals are stored in pm_ai_suggestion and wait in
// the Inbox until you accept or dismiss them. The daily token cap, per-action
// switches, never-send spaces and redaction all apply, and every call is
// logged like any other.
//
// Only the scheduler may call it: the Authorization header must carry the
// service-role key. Schedule it hourly from Supabase Cron (see SETUP.md).
// Deploy: supabase functions deploy ai-background
import { createClient } from "npm:@supabase/supabase-js@2";
import { actionById, budgetFor, buildMessages, checkReply, extractJson, prepareRequest, type ContextItem } from "../_shared/ai.ts";
import { callWithFallback, type Provider } from "../_shared/providers.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE);

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Refs as the browser makes them: s1, t1, c1, p1 ... */
class Refs {
  map: Record<string, { entity: string; id: string }> = {};
  private n: Record<string, number> = {};
  private seen = new Map<string, string>();
  ref(entity: string, prefix: string, id: string | null | undefined): string | undefined {
    if (!id) return undefined;
    const have = this.seen.get(id);
    if (have) return have;
    this.n[prefix] = (this.n[prefix] ?? 0) + 1;
    const r = `${prefix}${this.n[prefix]}`;
    this.map[r] = { entity, id };
    this.seen.set(id, r);
    return r;
  }
}

const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ""));

interface Profile { owner: string; time_zone: string; ai_redact: boolean; ai_log: boolean; ai_daily_cap_tokens: number; ai_background: { inbox_triage?: boolean; commitment_scan?: boolean }; ai_background_state: { inbox_until?: string; commitments_at?: string } | null }

/**
 * Whether the model has answered, so the same items are not sent again. An
 * answer with nothing to propose is an answer: before this only a stored
 * suggestion counted, and quiet items were paid for again every hour.
 */
const answered = (r: string) => r === "ok" || r === "no_proposals" || r === "bad_reply";
const remember = async (p: Profile, patch: Record<string, string>) => {
  p.ai_background_state = { ...(p.ai_background_state ?? {}), ...patch };
  await admin.from("pm_profile").update({ ai_background_state: p.ai_background_state }).eq("owner", p.owner);
};

async function run(p: Profile, actionId: string, title: string, items: ContextItem[], refs: Refs, source: string | undefined, input: string | undefined) {
  const owner = p.owner;
  const action = actionById(actionId)!;
  const { data: setting } = await admin.from("pm_ai_setting").select("enabled, prompt_override").eq("owner", owner).eq("feature", actionId).maybeSingle();
  if (setting && setting.enabled === false) return "action_off";
  const { data: usage } = await admin.rpc("pm_ai_usage_today", { p_owner: owner });
  if ((usage?.tokens ?? 0) >= (p.ai_daily_cap_tokens ?? 200000)) return "daily_cap";
  const { data: providers } = await admin.from("pm_ai_provider").select("kind, base_url, model, is_backup").eq("owner", owner);
  const list = ((providers ?? []) as Provider[]).sort((a, b) => Number(a.is_backup) - Number(b.is_backup));
  if (!list.length) return "no_key";
  const { data: blocked } = await admin.from("pm_space").select("id").eq("owner", owner).eq("never_send_ai", true);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: p.time_zone });
  const prepared = prepareRequest({ action: actionId, items, source, input, facts: { today, time_zone: p.time_zone, background: true } },
    (blocked ?? []).map((s: { id: string }) => s.id), p.ai_redact ?? true);
  if (!prepared.items.length && !prepared.source) return "nothing";
  const m = buildMessages(action, prepared, setting?.prompt_override);
  const bud = budgetFor(action);
  const { out, used, errors } = await callWithFallback(admin, owner, list, m.system, m.user, { maxTokens: bud.maxTokens, timeoutMs: bud.timeoutMs, json: true });
  const { data: logged } = await admin.from("pm_ai_call_log").insert({
    owner, feature: actionId, provider: used?.kind ?? list[0].kind, model: used?.model ?? list[0].model,
    text_sent: p.ai_log === false ? null : `${m.system}\n\n---\n\n${m.user}`, raw_reply: p.ai_log === false ? null : out?.text ?? null,
    tokens_in: out?.tokensIn ?? 0, tokens_out: out?.tokensOut ?? 0, ok: !!out, error: out ? null : errors.join("; "),
  }).select("id").single();
  await admin.rpc("pm_ai_trim_log", { p_owner: owner });
  if (!out) return "provider_error";
  let result: { proposals: unknown[]; dropped: unknown[] };
  try {
    result = checkReply(action, extractJson(out.text), new Set(Object.keys(refs.map)), prepared.source) as typeof result;
  } catch {
    return "bad_reply";
  }
  if (!result.proposals.length) return "no_proposals";
  await admin.from("pm_ai_suggestion").insert({
    owner, action: actionId, title, proposals: result.proposals, dropped: result.dropped, known_refs: refs.map, ai_call_id: logged?.id ?? null,
  });
  await admin.from("pm_notification").insert({
    owner, kind: "ai_suggestion", title, body: `${result.proposals.length} proposal${result.proposals.length === 1 ? "" : "s"} to review`,
    entity_type: "ai_suggestion", entity_id: logged?.id ?? crypto.randomUUID(), url: "/inbox",
  });
  return "ok";
}

async function inboxTriage(p: Profile): Promise<string> {
  const { data: last } = await admin.from("pm_ai_suggestion").select("created_at").eq("owner", p.owner).eq("action", "inbox_split")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const since = [p.ai_background_state?.inbox_until, last?.created_at].filter((x): x is string => !!x)
    .sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? new Date(Date.now() - 86_400_000).toISOString();
  const { data: inbox } = await admin.from("pm_inbox_item").select("id, text, captured_at").eq("owner", p.owner).is("deleted_at", null)
    .is("triaged_at", null).gt("captured_at", since).order("captured_at").limit(50);
  if (!inbox?.length) return "nothing";
  const refs = new Refs();
  const { data: spaces } = await admin.from("pm_space").select("id, name, kind, goal").eq("owner", p.owner).is("deleted_at", null).is("archived_at", null);
  const { data: people } = await admin.from("pm_person").select("id, name").eq("owner", p.owner).is("deleted_at", null).limit(200);
  const items: ContextItem[] = [
    ...(spaces ?? []).map((s: { id: string; name: string; kind: string; goal: string | null }) =>
      clean({ ref: refs.ref("space", "s", s.id)!, type: "space", sid: s.id, name: s.name, kind: s.kind, goal: s.goal?.slice(0, 160) }) as ContextItem),
    ...(people ?? []).map((x: { id: string; name: string }) => ({ ref: refs.ref("person", "p", x.id)!, type: "person", name: x.name })),
  ];
  const source = inbox.map((i: { text: string }) => i.text).join("\n");
  const result = await run(p, "inbox_split", `New Inbox items sorted (${inbox.length})`, items, refs, source, source);
  if (answered(result)) await remember(p, { inbox_until: inbox.at(-1)!.captured_at });
  return result;
}

async function commitmentScan(p: Profile): Promise<string> {
  const { data: last } = await admin.from("pm_ai_suggestion").select("created_at").eq("owner", p.owner).eq("action", "commitments_slip_risk")
    .gt("created_at", new Date(Date.now() - 20 * 3600_000).toISOString()).limit(1).maybeSingle();
  const ran = p.ai_background_state?.commitments_at;
  if (last || (ran && Date.parse(ran) > Date.now() - 20 * 3600_000)) return "done_today";
  const { data: cs } = await admin.from("pm_commitment").select("id, space_id, direction, person_id, what, due_at, status, priority, slip_count, chase_on")
    .eq("owner", p.owner).is("deleted_at", null).in("status", ["open", "at_risk", "renegotiated"]).limit(200);
  if (!cs?.length) return "nothing";
  const refs = new Refs();
  const { data: people } = await admin.from("pm_person").select("id, name").eq("owner", p.owner).is("deleted_at", null);
  const name = (id: string | null) => (people ?? []).find((x: { id: string }) => x.id === id)?.name;
  const items: ContextItem[] = cs.map((c: Record<string, unknown>) => clean({
    ref: refs.ref("commitment", "c", c.id as string)!, type: "commitment", sid: c.space_id as string | null,
    direction: c.direction === "owe" ? "I owe" : "owed to me", person: name(c.person_id as string | null), what: c.what,
    due: c.due_at ? new Date(c.due_at as string).toLocaleDateString("en-CA", { timeZone: p.time_zone }) : undefined,
    status: c.status, priority: c.priority, slipped: (c.slip_count as number) || undefined, chase_on: c.chase_on,
  }) as ContextItem);
  const result = await run(p, "commitments_slip_risk", "Promises that may slip", items, refs, undefined, undefined);
  if (answered(result)) await remember(p, { commitments_at: new Date().toISOString() });
  return result;
}

Deno.serve(async (req) => {
  const auth = req.headers.get("Authorization") ?? "";
  if (auth !== `Bearer ${SERVICE}`) return json(401, { error: "scheduler_only" });
  const { data: profiles } = await admin.from("pm_profile")
    .select("owner, time_zone, ai_redact, ai_log, ai_daily_cap_tokens, ai_background, ai_background_state");
  const results: Record<string, string> = {};
  for (const p of (profiles ?? []) as Profile[]) {
    try {
      if (p.ai_background?.inbox_triage) results[`${p.owner}:inbox`] = await inboxTriage(p);
      if (p.ai_background?.commitment_scan) results[`${p.owner}:commitments`] = await commitmentScan(p);
    } catch (e) {
      results[p.owner] = `error: ${(e as Error).message}`;
    }
  }
  await admin.from("pm_job_run").insert({ job: "ai_background", started_at: new Date().toISOString(), ended_at: new Date().toISOString(),
    rows: Object.values(results).filter((r) => r === "ok").length });
  return json(200, { ran: Object.keys(results).length });
});
