// Calls to the user's AI provider, shared by the ai and ai-background functions.
// The key is read from Vault with the service role and never leaves this code.
import Anthropic from "npm:@anthropic-ai/sdk";
import { cutOff, errorSnippet, readReply, RETRY_CEILING, shapes, type CallOpts } from "./providerShapes.ts";
export { errorSnippet, shapes };
export type { CallOpts };
// deno-lint-ignore no-explicit-any
type Admin = any;

export interface Provider { kind: "openai_compatible" | "anthropic"; base_url: string | null; model: string; is_backup: boolean }
export interface CallOut { text: string; tokensIn: number; tokensOut: number; ms: number }

export const DEFAULT_OPTS: CallOpts = { maxTokens: 4000, timeoutMs: 45_000, json: true };

export class ProviderError extends Error {
  constructor(message: string, public retryOnBackup: boolean) { super(message); }
}

async function callAnthropic(key: string, model: string, system: string, user: string, o: CallOpts): Promise<CallOut> {
  const started = Date.now();
  // No automatic retry: a slow or failing main provider should hand over to the
  // backup quickly, not make the person wait for the same failure twice.
  const client = new Anthropic({ apiKey: key, maxRetries: 0, timeout: o.timeoutMs });
  try {
    const res = await client.messages.create({
      model,
      max_tokens: o.maxTokens,
      system,
      messages: [{ role: "user", content: user }],
    });
    if (res.stop_reason === "refusal") {
      throw new ProviderError("The model declined this request", true);
    }
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    return { text, tokensIn: res.usage.input_tokens, tokensOut: res.usage.output_tokens, ms: Date.now() - started };
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new ProviderError("The Anthropic key was rejected", true);
    if (e instanceof Anthropic.PermissionDeniedError) throw new ProviderError("The Anthropic key lacks permission", true);
    if (e instanceof Anthropic.RateLimitError) throw new ProviderError("Anthropic rate limit reached", true);
    if (e instanceof Anthropic.BadRequestError) throw new ProviderError(`Anthropic rejected the request: ${e.message}`, false);
    if (e instanceof Anthropic.APIConnectionTimeoutError) throw new ProviderError(`Anthropic took longer than ${Math.round(o.timeoutMs / 1000)} s`, true);
    if (e instanceof Anthropic.APIError) throw new ProviderError(`Anthropic error ${e.status ?? ""}`.trim(), (e.status ?? 500) >= 500);
    throw new ProviderError("Could not reach Anthropic", true);
  }
}

/** Which shape worked last time for a base URL and model, so the next call does not pay to find out again. */
const worked = new Map<string, number>();

async function callOpenAiCompatible(key: string, baseUrl: string, model: string, system: string, user: string, o: CallOpts): Promise<CallOut> {
  const url = baseUrl.replace(/\/+$/, "") + "/chat/completions";
  const slot = `${url}|${model}|${o.json}`;
  let tokens = o.maxTokens;
  let list = shapes(model, o);
  let retried = false;
  const started = Date.now();
  let i = worked.get(slot) ?? 0;
  for (;;) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: [{ role: "system", content: system }, { role: "user", content: user }], ...list[i] }),
        signal: AbortSignal.timeout(Math.max(5_000, o.timeoutMs - (Date.now() - started))),
      });
    } catch (e) {
      const timedOut = (e as Error)?.name === "TimeoutError" || (e as Error)?.name === "AbortError";
      throw new ProviderError(timedOut ? `The AI endpoint took longer than ${Math.round(o.timeoutMs / 1000)} s. Try a faster model in Settings, AI.` : "Could not reach the AI endpoint", true);
    }
    if (!res.ok) {
      const detail = errorSnippet(await res.text().catch(() => ""));
      // The server did not like an optional setting: take the next, plainer shape.
      if ((res.status === 400 || res.status === 422) && i < list.length - 1) { i++; continue; }
      const retry = res.status === 401 || res.status === 403 || res.status === 404 || res.status === 429 || res.status >= 500;
      const hint = res.status === 429 ? " (rate limited)" : res.status === 404 ? " (check the model name)" : res.status === 401 ? " (key rejected)" : "";
      throw new ProviderError(`The AI endpoint answered ${res.status}${hint}${detail ? `: ${detail}` : ""}`, retry);
    }
    worked.set(slot, i);
    const body = await res.json();
    const reply = readReply(body);
    if (!reply.text.trim()) {
      // A thinking model that spent its whole budget thinking. Once, with more
      // room, if there is time left; otherwise say so plainly.
      const room = Math.min(Math.max(tokens * 3, 4096), RETRY_CEILING);
      const left = o.timeoutMs - (Date.now() - started);
      if (!retried && room > tokens && left > 10_000) {
        retried = true;
        tokens = room;
        list = shapes(model, { ...o, maxTokens: tokens });
        continue;
      }
      throw new ProviderError(
        reply.finishReason === "length" || reply.thought
          ? "The model sent no answer: it used its whole limit thinking. Choose a non-reasoning model in Settings, AI, or one that lets thinking be switched off."
          : "The model sent an empty answer.",
        true,
      );
    }
    if (o.json && cutOff(reply.text, reply.finishReason)) {
      // The answer ran into the limit mid-way. Once more with room, if there is time.
      const room = Math.min(Math.max(tokens * 2, 4096), RETRY_CEILING);
      const left = o.timeoutMs - (Date.now() - started);
      if (!retried && room > tokens && left > 10_000) {
        retried = true;
        tokens = room;
        list = shapes(model, { ...o, maxTokens: tokens });
        continue;
      }
      throw new ProviderError("The model's answer was cut off at its output limit. Try again, or pick a model that answers more briefly.", true);
    }
    return { text: reply.text, tokensIn: body?.usage?.prompt_tokens ?? 0, tokensOut: body?.usage?.completion_tokens ?? 0, ms: Date.now() - started };
  }
}

/** Try the primary key, then the backup when the failure allows it. */
export async function callWithFallback(admin: Admin, owner: string, candidates: Provider[], system: string, user: string, opts: CallOpts = DEFAULT_OPTS):
  Promise<{ out: CallOut | null; used: Provider | null; errors: string[] }> {
  let out: CallOut | null = null;
  let used: Provider | null = null;
  const errors: string[] = [];
  // Both keys are read at once: it is one round trip instead of two in the slow case.
  const keys = await Promise.all(candidates.map((p) => admin.rpc("pm_ai_get_key", { p_owner: owner, p_is_backup: p.is_backup })));
  for (let n = 0; n < candidates.length; n++) {
    const p = candidates[n];
    const key = keys[n]?.data;
    if (!key) { errors.push(`${p.is_backup ? "backup " : ""}key missing`); continue; }
    try {
      out = p.kind === "anthropic"
        ? await callAnthropic(key, p.model, system, user, opts)
        : await callOpenAiCompatible(key, p.base_url ?? "", p.model, system, user, opts);
      used = p;
      break;
    } catch (e) {
      const pe = e as ProviderError;
      errors.push(`${p.is_backup ? "Backup: " : ""}${pe.message}`);
      if (!pe.retryOnBackup) break;
    }
  }
  return { out, used, errors };
}
