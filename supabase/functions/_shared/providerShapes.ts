// The parts of the provider calls that need no network, kept apart so tests can import them.

/** What one call may spend: how much it may write, how long it may take, whether the reply must be JSON. */
export interface CallOpts { maxTokens: number; timeoutMs: number; json: boolean }

/**
 * Models that think before they answer. Left alone they can spend the whole
 * budget on thinking, which is the usual reason an answer is slow or empty.
 */
export const REASONING = /gpt-oss|gpt-5|\bo[1-9](?:-|\b)|deepseek-r1|\br1\b|qwq|qwen3|nemotron|thinking|reason/i;

/** Thinking is switched off through the chat template on these (NVIDIA Nemotron, Qwen3, QwQ). */
const TEMPLATE_THINKING = /nemotron|qwen3|qwq/i;

/** The most room a retry gives a thinking model that used its whole budget on thinking. */
export const RETRY_CEILING = 8192;

/** What to send to keep a thinking model short: switch thinking off where the template allows it, else turn effort down. */
export function thinkingExtras(model: string): Record<string, unknown> {
  if (TEMPLATE_THINKING.test(model)) return { chat_template_kwargs: { enable_thinking: false } };
  if (REASONING.test(model)) return { reasoning_effort: "low" };
  return {};
}

/**
 * Request shapes to try, most helpful first. OpenAI-compatible servers differ
 * on what they accept (`max_tokens` or `max_completion_tokens`, JSON mode,
 * `reasoning_effort`, `chat_template_kwargs`), and the only way to know is to be told no.
 */
export function shapes(model: string, o: CallOpts): Record<string, unknown>[] {
  const fmt = o.json ? { response_format: { type: "json_object" } } : {};
  const extras = thinkingExtras(model);
  const list: Record<string, unknown>[] = [];
  if (Object.keys(extras).length) list.push({ max_tokens: o.maxTokens, ...fmt, ...extras });
  if (o.json && Object.keys(extras).length) list.push({ max_tokens: o.maxTokens, ...extras });
  list.push({ max_tokens: o.maxTokens, ...fmt }, { max_completion_tokens: o.maxTokens, ...fmt }, {});
  return list;
}

/** One chat completion's answer, read tolerantly. */
export interface Reply { text: string; finishReason: string | null; thought: boolean }

/**
 * The answer text of a chat completion. `content` may be null (a thinking
 * model that never got to answer), a string, or a list of parts. When it is
 * empty but the model put a JSON object in its reasoning, that object is the
 * answer; thinking prose never is.
 */
export function readReply(body: unknown): Reply {
  // deno-lint-ignore no-explicit-any
  const choice = (body as any)?.choices?.[0];
  const msg = choice?.message ?? {};
  let text = "";
  if (typeof msg.content === "string") text = msg.content;
  else if (Array.isArray(msg.content)) text = msg.content.map((p: { text?: unknown }) => (typeof p?.text === "string" ? p.text : "")).join("");
  const reasoning = typeof msg.reasoning_content === "string" ? msg.reasoning_content : typeof msg.reasoning === "string" ? msg.reasoning : "";
  if (!text.trim() && reasoning.trim().startsWith("{")) {
    try { JSON.parse(reasoning.trim()); text = reasoning.trim(); } catch { /* prose, not an answer */ }
  }
  return { text, finishReason: typeof choice?.finish_reason === "string" ? choice.finish_reason : null, thought: !!reasoning.trim() };
}

/** A short, readable reason from an error body. */
export function errorSnippet(raw: string): string {
  try {
    const j = JSON.parse(raw);
    const m = j?.error?.message ?? j?.message ?? j?.error;
    if (typeof m === "string" && m) return m.replace(/\s+/g, " ").slice(0, 160);
  } catch { /* not JSON */ }
  return raw.replace(/\s+/g, " ").trim().slice(0, 160);
}

/**
 * A JSON answer the output limit cut short: the provider stopped for length
 * (or did not say why), the reply starts as JSON and does not parse. A long
 * "reasoning" field can eat the limit before the closing brace.
 */
export function cutOff(text: string, finishReason: string | null | undefined): boolean {
  if (finishReason && finishReason !== "length" && finishReason !== "max_tokens") return false;
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  if (!t.startsWith("{")) return false;
  try { JSON.parse(t); return false; } catch { return true; }
}
