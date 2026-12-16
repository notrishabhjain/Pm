// Inbound capture (FR-INT-2): read a forwarded email from whichever inbound
// provider posts it, and a Slack message shortcut. Pure functions, used by
// the inbound Edge Function and unit-tested in the app.

export interface InboundEmail { from: string; subject: string; text: string; messageId?: string }

type Dict = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : "");

/** A display "Name <a@b>" or a bare address, from whatever shape the provider used. */
function address(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") {
    const o = v as Dict;
    if (typeof o.email === "string") return o.name ? `${o.name} <${o.email}>` : (o.email as string);
    if (typeof o.Email === "string") return o.Email as string;
    if (Array.isArray(o.value) && o.value[0]) return address(o.value[0]);
  }
  if (Array.isArray(v) && v[0]) return address(v[0]);
  return "";
}

/**
 * Postmark (From, Subject, TextBody, MessageID), SendGrid and Mailgun form
 * posts (from / sender, subject, text / body-plain, Message-Id), Resend
 * ({type:"email.received", data:{...}}), Cloudflare Email Workers and plain
 * JSON ({from, subject, text}).
 */
export function parseEmail(fields: Dict): InboundEmail | null {
  const d = (fields.type === "email.received" && fields.data && typeof fields.data === "object") ? (fields.data as Dict) : fields;
  const from = address(d.From ?? d.from ?? d.sender ?? d.Sender);
  const subject = str(d.Subject ?? d.subject);
  let text = str(d.TextBody ?? d.text ?? d["body-plain"] ?? d["stripped-text"] ?? d.plain);
  if (!text) {
    const html = str(d.HtmlBody ?? d.html ?? d["body-html"]);
    text = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ");
  }
  let messageId = str(d.MessageID ?? d["Message-Id"] ?? d["message-id"] ?? d.message_id ?? d.messageId) || undefined;
  if (!messageId && Array.isArray(d.Headers)) {
    const h = (d.Headers as { Name?: string; Value?: string }[]).find((x) => x.Name?.toLowerCase() === "message-id");
    messageId = h?.Value;
  }
  if (!messageId && typeof d.headers === "string") messageId = d.headers.match(/^message-id:\s*(.+)$/im)?.[1]?.trim();
  if (!from) return null;
  return { from, subject: subject.trim(), text, messageId: messageId?.trim() };
}

/** Drop the quoted thread and signature below what was written. */
export function stripReply(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^-- ?$/.test(line)) break;                                         // signature
    if (/^On .+ wrote:$/.test(line.trim())) break;                           // Gmail, Apple Mail
    if (/^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}/i.test(line.trim()) && out.join("").trim()) break;
    if (/^>/.test(line) && out.join("").trim()) continue;                     // quoted lines after the new text
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The Inbox item's text: the subject, then what was written, at most 5,000 characters. */
export function emailToInboxText(e: InboundEmail): string {
  const subject = e.subject.replace(/^((re|fwd?|fw)\s*:\s*)+/i, "").trim();
  const body = stripReply(e.text);
  const text = subject && body ? `${subject}\n\n${body}` : subject || body;
  return text.slice(0, 5000);
}

// ---------------------------------------------------------------------------
// Slack
// ---------------------------------------------------------------------------

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

export async function sha256Hex(message: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(message)));
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** Slack's v0 signature over "v0:{timestamp}:{raw body}", refused when older than 5 minutes. */
export async function verifySlack(signingSecret: string, timestamp: string | null, rawBody: string, signature: string | null, now = Date.now()): Promise<boolean> {
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const expected = "v0=" + (await hmacHex(signingSecret, `v0:${timestamp}:${rawBody}`));
  return sameText(expected, signature);
}

export interface SlackCapture { text: string; url?: string; ref: string; user?: string; responseUrl?: string }

/** A message shortcut ("message_action") -> the Inbox item. */
export function parseSlackShortcut(payload: Dict): SlackCapture | null {
  if (payload.type !== "message_action") return null;
  const msg = (payload.message ?? {}) as Dict;
  const channel = ((payload.channel ?? {}) as Dict).id as string | undefined;
  const team = (payload.team ?? {}) as Dict;
  const ts = typeof msg.ts === "string" ? msg.ts : undefined;
  const text = typeof msg.text === "string" ? msg.text : "";
  if (!ts || !channel) return null;
  const domain = typeof team.domain === "string" ? team.domain : undefined;
  const url = domain ? `https://${domain}.slack.com/archives/${channel}/p${ts.replace(".", "")}` : undefined;
  const user = ((payload.user ?? {}) as Dict).name as string | undefined;
  const clean = text
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2 ($1)")
    .replace(/<(https?:[^>]+)>/g, "$1")
    .replace(/<@([A-Z0-9]+)(\|[^>]+)?>/g, (_, id, name) => (name ? "@" + String(name).slice(1) : "@" + id))
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, "#$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .trim();
  return {
    text: (clean || "(Slack message with no text)").slice(0, 5000),
    url,
    ref: `${channel}:${ts}`,
    user,
    responseUrl: typeof payload.response_url === "string" ? payload.response_url : undefined,
  };
}
