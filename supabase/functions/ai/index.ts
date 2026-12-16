// Supabase Edge Function: ai
//
// The only code that can reach an AI provider. It runs with the caller's
// session, reads the user's own key from Vault (service role), drops items
// from never-send spaces, redacts phone numbers and email addresses, calls
// the provider, checks the reply against the action's contract (quotes
// verified verbatim), logs the call, and returns proposals. It writes nothing
// to the data tables: the browser applies accepted proposals through
// pm_apply_changeset with actor "ai".
//
// Deploy: supabase functions deploy ai
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  actionById, budgetFor, buildMessages, checkReply, extractJson, prepareRequest, type AiRequest,
} from "../_shared/ai.ts";
import { callWithFallback, type Provider } from "../_shared/providers.ts";

// Work that need not hold the reply up (the Edge runtime keeps it alive after responding).
// deno-lint-ignore no-explicit-any
const later = (p: Promise<any>) => {
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(p.catch(() => {})); else void p.catch(() => {});
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });

  const auth = req.headers.get("Authorization") ?? "";
  const userClient = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } });
  const { data: who } = await userClient.auth.getUser();
  if (!who?.user) return json(401, { error: "not_signed_in" });
  const owner = who.user.id;
  const admin = createClient(SUPABASE_URL, SERVICE);

  let body: { op?: string; request?: AiRequest; knownRefs?: string[]; is_backup?: boolean; prompt_override?: string };
  try { body = await req.json(); } catch { return json(400, { error: "bad_json" }); }

  const started = Date.now();
  // Everything the call needs is read at once, not one query after another.
  const feature0 = body.op === "test" ? null : body.request?.action ?? null;
  const [provRes, profRes, usage0, settingRes, blockedRes] = await Promise.all([
    admin.from("pm_ai_provider").select("kind, base_url, model, is_backup").eq("owner", owner),
    admin.from("pm_profile").select("ai_redact, ai_log, ai_daily_cap_tokens").eq("owner", owner).maybeSingle(),
    admin.rpc("pm_ai_usage_today", { p_owner: owner }),
    feature0 ? admin.from("pm_ai_setting").select("enabled, prompt_override").eq("owner", owner).eq("feature", feature0).maybeSingle() : Promise.resolve({ data: null }),
    body.op === "test" ? Promise.resolve({ data: [] }) : admin.from("pm_space").select("id").eq("owner", owner).eq("never_send_ai", true),
  ]);
  const list = ((provRes.data ?? []) as Provider[]).sort((a, b) => Number(a.is_backup) - Number(b.is_backup));
  // FR-AI-2: no key, no AI. Nothing is sent anywhere.
  if (!list.length) return json(412, { error: "no_key", message: "Add an AI key in Settings, AI." });

  const profile = profRes.data;
  const usage = usage0.data;
  const cap = profile?.ai_daily_cap_tokens ?? 200000;
  if ((usage?.tokens ?? 0) >= cap) {
    return json(429, { error: "daily_cap", message: "Today's AI token cap is used up. AI resumes tomorrow, or raise the cap in Settings." });
  }

  let feature = "test";
  let system = "Reply with the single word OK.";
  let user = "Test";
  let action = null as ReturnType<typeof actionById> | null;
  let prepared: AiRequest | null = null;
  const candidates = body.op === "test" ? list.filter((p) => p.is_backup === Boolean(body.is_backup)) : list;
  if (!candidates.length) return json(412, { error: "no_key" });

  if (body.op !== "test") {
    if (!body.request) return json(400, { error: "no_request" });
    action = actionById(body.request.action) ?? null;
    if (!action) return json(400, { error: "unknown_action" });
    feature = action.id;
    const setting = settingRes.data;
    if (setting && setting.enabled === false) return json(403, { error: "action_off" });
    prepared = prepareRequest(body.request, ((blockedRes.data ?? []) as { id: string }[]).map((s) => s.id), profile?.ai_redact ?? true);
    const m = buildMessages(action, prepared, setting?.prompt_override);
    system = m.system;
    user = m.user;
  }

  const b = budgetFor(action);
  const { out, used, errors } = await callWithFallback(admin, owner, candidates, system, user, { maxTokens: b.maxTokens, timeoutMs: b.timeoutMs, json: body.op !== "test" });
  const ms = Date.now() - started;

  const logRow = {
    owner, feature, provider: used?.kind ?? candidates[0].kind, model: used?.model ?? candidates[0].model,
    text_sent: profile?.ai_log === false ? null : `${system}\n\n---\n\n${user}`,
    raw_reply: profile?.ai_log === false ? null : out?.text ?? null,
    tokens_in: out?.tokensIn ?? 0, tokens_out: out?.tokensOut ?? 0, ok: !!out, error: out ? null : errors.join("; "),
  };
  const { data: logged } = await admin.from("pm_ai_call_log").insert(logRow).select("id").single();
  later(admin.rpc("pm_ai_trim_log", { p_owner: owner }));

  if (!out) return json(502, { error: "provider", message: errors.join("; ") || "The AI call failed" });
  if (body.op === "test") return json(200, { ok: true, model: used!.model, reply: out.text.slice(0, 200), ms: out.ms });

  try {
    const parsed = extractJson(out.text);
    const result = checkReply(action!, parsed, new Set(body.knownRefs ?? []), prepared?.source);
    return json(200, { ...result, call_id: logged?.id ?? null, model: used!.model, tokens: out.tokensIn + out.tokensOut, ms });
  } catch (e) {
    if (action!.kind === "text") {
      return json(200, { answer: out.text, proposals: [], citations: [], dropped: [], call_id: logged?.id ?? null, model: used!.model });
    }
    return json(422, { error: "bad_reply", message: (e as Error).message, raw: out.text.slice(0, 2000) });
  }
});
