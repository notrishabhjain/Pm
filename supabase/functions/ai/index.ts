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
import Anthropic from "npm:@anthropic-ai/sdk";
import {
  actionById, buildMessages, checkReply, extractJson, prepareRequest, type AiRequest,
} from "../_shared/ai.ts";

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

interface Provider { kind: "openai_compatible" | "anthropic"; base_url: string | null; model: string; is_backup: boolean }
interface CallOut { text: string; tokensIn: number; tokensOut: number }

class ProviderError extends Error {
  constructor(message: string, public retryOnBackup: boolean) { super(message); }
}

async function callAnthropic(key: string, model: string, system: string, user: string): Promise<CallOut> {
  const client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: 60_000 });
  try {
    const res = await client.messages.create({
      model,
      max_tokens: 16000,
      system,
      messages: [{ role: "user", content: user }],
    });
    if (res.stop_reason === "refusal") {
      throw new ProviderError("The model declined this request", true);
    }
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    return { text, tokensIn: res.usage.input_tokens, tokensOut: res.usage.output_tokens };
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new ProviderError("The Anthropic key was rejected", true);
    if (e instanceof Anthropic.PermissionDeniedError) throw new ProviderError("The Anthropic key lacks permission", true);
    if (e instanceof Anthropic.RateLimitError) throw new ProviderError("Anthropic rate limit reached", true);
    if (e instanceof Anthropic.BadRequestError) throw new ProviderError(`Anthropic rejected the request: ${e.message}`, false);
    if (e instanceof Anthropic.APIError) throw new ProviderError(`Anthropic error ${e.status ?? ""}`.trim(), (e.status ?? 500) >= 500);
    throw new ProviderError("Could not reach Anthropic", true);
  }
}

async function callOpenAiCompatible(key: string, baseUrl: string, model: string, system: string, user: string): Promise<CallOut> {
  const url = baseUrl.replace(/\/+$/, "") + "/chat/completions";
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new ProviderError("Could not reach the AI endpoint", true);
  }
  if (!res.ok) {
    const retry = res.status === 401 || res.status === 403 || res.status === 429 || res.status >= 500;
    throw new ProviderError(`The AI endpoint answered ${res.status}`, retry);
  }
  const body = await res.json();
  const text = body?.choices?.[0]?.message?.content ?? "";
  return { text, tokensIn: body?.usage?.prompt_tokens ?? 0, tokensOut: body?.usage?.completion_tokens ?? 0 };
}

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

  const { data: providers } = await admin.from("pm_ai_provider").select("kind, base_url, model, is_backup").eq("owner", owner);
  const list = ((providers ?? []) as Provider[]).sort((a, b) => Number(a.is_backup) - Number(b.is_backup));
  // FR-AI-2: no key, no AI. Nothing is sent anywhere.
  if (!list.length) return json(412, { error: "no_key", message: "Add an AI key in Settings, AI." });

  const { data: profile } = await admin.from("pm_profile").select("ai_redact, ai_log, ai_daily_cap_tokens").eq("owner", owner).maybeSingle();
  const { data: usage } = await admin.rpc("pm_ai_usage_today", { p_owner: owner });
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
    const { data: setting } = await admin.from("pm_ai_setting").select("enabled, prompt_override").eq("owner", owner).eq("feature", feature).maybeSingle();
    if (setting && setting.enabled === false) return json(403, { error: "action_off" });
    const { data: blocked } = await admin.from("pm_space").select("id").eq("owner", owner).eq("never_send_ai", true);
    prepared = prepareRequest(body.request, (blocked ?? []).map((s: { id: string }) => s.id), profile?.ai_redact ?? true);
    const m = buildMessages(action, prepared, setting?.prompt_override);
    system = m.system;
    user = m.user;
  }

  let out: CallOut | null = null;
  let used: Provider | null = null;
  const errors: string[] = [];
  for (const p of candidates) {
    const { data: key } = await admin.rpc("pm_ai_get_key", { p_owner: owner, p_is_backup: p.is_backup });
    if (!key) { errors.push("key missing"); continue; }
    try {
      out = p.kind === "anthropic"
        ? await callAnthropic(key, p.model, system, user)
        : await callOpenAiCompatible(key, p.base_url ?? "", p.model, system, user);
      used = p;
      break;
    } catch (e) {
      const pe = e as ProviderError;
      errors.push(pe.message);
      if (!pe.retryOnBackup) break;
    }
  }

  const logRow = {
    owner, feature, provider: used?.kind ?? candidates[0].kind, model: used?.model ?? candidates[0].model,
    text_sent: profile?.ai_log === false ? null : `${system}\n\n---\n\n${user}`,
    raw_reply: profile?.ai_log === false ? null : out?.text ?? null,
    tokens_in: out?.tokensIn ?? 0, tokens_out: out?.tokensOut ?? 0, ok: !!out, error: out ? null : errors.join("; "),
  };
  const { data: logged } = await admin.from("pm_ai_call_log").insert(logRow).select("id").single();
  await admin.rpc("pm_ai_trim_log", { p_owner: owner });

  if (!out) return json(502, { error: "provider", message: errors.join("; ") || "The AI call failed" });
  if (body.op === "test") return json(200, { ok: true, model: used!.model, reply: out.text.slice(0, 200) });

  try {
    const parsed = extractJson(out.text);
    const result = checkReply(action!, parsed, new Set(body.knownRefs ?? []), prepared?.source);
    return json(200, { ...result, call_id: logged?.id ?? null, model: used!.model, tokens: out.tokensIn + out.tokensOut });
  } catch (e) {
    if (action!.kind === "text") {
      return json(200, { answer: out.text, proposals: [], citations: [], dropped: [], call_id: logged?.id ?? null, model: used!.model });
    }
    return json(422, { error: "bad_reply", message: (e as Error).message, raw: out.text.slice(0, 2000) });
  }
});
