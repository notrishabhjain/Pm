// The parts of the provider calls that need no network, kept apart so tests can import them.

/** What one call may spend: how much it may write, how long it may take, whether the reply must be JSON. */
export interface CallOpts { maxTokens: number; timeoutMs: number; json: boolean }

/**
 * Models that think before they answer. Left alone they can spend the whole
 * budget on thinking, which is the usual reason an answer is slow or empty.
 */
export const REASONING = /gpt-oss|gpt-5|\bo[1-9](?:-|\b)|deepseek-r1|\br1\b|qwq|qwen3|thinking|reason/i;

/**
 * Request shapes to try, most helpful first. OpenAI-compatible servers differ
 * on what they accept (`max_tokens` or `max_completion_tokens`, JSON mode,
 * `reasoning_effort`), and the only way to know is to be told no.
 */
export function shapes(model: string, o: CallOpts): Record<string, unknown>[] {
  const fmt = o.json ? { response_format: { type: "json_object" } } : {};
  const effort = REASONING.test(model) ? { reasoning_effort: "low" } : {};
  return [
    { max_tokens: o.maxTokens, ...fmt, ...effort },
    { max_tokens: o.maxTokens, ...fmt },
    { max_completion_tokens: o.maxTokens, ...fmt },
    {},
  ];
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
