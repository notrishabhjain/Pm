// Calls to the user's AI provider, shared by the ai and ai-background functions.
// The key is read from Vault with the service role and never leaves this code.
import Anthropic from "npm:@anthropic-ai/sdk";
// deno-lint-ignore no-explicit-any
type Admin = any;

export interface Provider { kind: "openai_compatible" | "anthropic"; base_url: string | null; model: string; is_backup: boolean }
export interface CallOut { text: string; tokensIn: number; tokensOut: number }

export class ProviderError extends Error {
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


/** Try the primary key, then the backup when the failure allows it. */
export async function callWithFallback(admin: Admin, owner: string, candidates: Provider[], system: string, user: string):
  Promise<{ out: CallOut | null; used: Provider | null; errors: string[] }> {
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
  return { out, used, errors };
}
