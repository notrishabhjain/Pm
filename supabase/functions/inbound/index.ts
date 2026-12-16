// Supabase Edge Function: inbound (FR-INT-2)
//
// Two doors into your Inbox, each identified by the private token in its
// address (Settings, Integrations):
//
//   POST /functions/v1/inbound/email?t=<token>
//     Point your email provider's inbound webhook here (Postmark, SendGrid,
//     Mailgun, Resend, or a Cloudflare Email Worker). Only mail from your own
//     sign-in address or an address on your allow list is accepted.
//
//   POST /functions/v1/inbound/slack?t=<token>
//     The Request URL of a Slack app you install in your own workspace, with a
//     message shortcut. Each request is checked against that app's signing
//     secret, saved in Settings, Integrations.
//
// Each creates an Inbox item that links back to the source. Nothing else is
// stored: no headers, attachments or other messages.
//
// Deploy without JWT checking (the token and signature are checked here):
//   supabase functions deploy inbound --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";
import { emailToInboxText, parseEmail, parseSlackShortcut, verifySlack } from "../_shared/inbound.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const MAX_BYTES = 2 * 1024 * 1024;

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function formOrJson(req: Request, raw: string): Promise<Record<string, unknown>> {
  const type = req.headers.get("Content-Type") ?? "";
  if (type.includes("application/json")) return JSON.parse(raw);
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(raw));
  if (type.includes("multipart/form-data")) {
    const fd = await new Request(req.url, { method: "POST", headers: { "Content-Type": type }, body: raw }).formData();
    const out: Record<string, unknown> = {};
    for (const [k, v] of fd.entries()) if (typeof v === "string") out[k] = v;
    return out;
  }
  return JSON.parse(raw);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  const url = new URL(req.url);
  const token = url.searchParams.get("t") ?? "";
  const kind = url.pathname.endsWith("/slack") ? "slack" : url.pathname.endsWith("/email") ? "email" : null;
  if (!kind || token.length < 32) return reply(404, { error: "unknown address" });
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return reply(413, { error: "too large" });

  const { data: owner } = await admin.rpc("pm_inbound_owner", { p_token: token });
  if (!owner) return reply(404, { error: "unknown address" });

  if (kind === "email") {
    let email;
    try {
      email = parseEmail(await formOrJson(req, raw));
    } catch {
      return reply(400, { error: "could not read the message" });
    }
    if (!email) return reply(400, { error: "no sender" });
    const { data, error } = await admin.rpc("pm_inbound_add", {
      p_token: token, p_kind: "email", p_sender: email.from, p_text: emailToInboxText(email),
      p_url: null, p_ref: email.messageId ?? null,
    });
    if (error) return reply(500, { error: "could not save" });
    // 200 even when refused, so the provider does not retry a message we will never accept
    return reply(200, data);
  }

  // Slack: verify the signature against this user's app before reading anything
  const { data: sec } = await admin.rpc("pm_integration_secret", { p_owner: owner, p_kind: "slack" });
  const signing = (sec as { secret: string | null }[] | null)?.[0]?.secret;
  if (!signing) return reply(401, { error: "add the Slack signing secret in Settings, Integrations" });
  const ok = await verifySlack(signing, req.headers.get("X-Slack-Request-Timestamp"), raw, req.headers.get("X-Slack-Signature"));
  if (!ok) return reply(401, { error: "bad signature" });

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(new URLSearchParams(raw).get("payload") ?? "{}");
  } catch {
    return reply(400, { error: "bad payload" });
  }
  if (payload.type === "url_verification") return reply(200, { challenge: payload.challenge });
  const cap = parseSlackShortcut(payload);
  if (!cap) return new Response("", { status: 200 });   // other interactions: nothing to do
  const { data } = await admin.rpc("pm_inbound_add", {
    p_token: token, p_kind: "slack", p_sender: cap.user ?? null, p_text: cap.text, p_url: cap.url ?? null, p_ref: cap.ref,
  });
  if (cap.responseUrl) {
    const added = (data as { ok?: boolean; duplicate?: boolean } | null);
    await fetch(cap.responseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        response_type: "ephemeral",
        text: added?.ok ? (added.duplicate ? "Already in your PM Inbox." : "Added to your PM Inbox.") : "Could not add that to your PM Inbox.",
      }),
      signal: AbortSignal.timeout(5000),
    }).catch(() => undefined);
  }
  return new Response("", { status: 200 });
});
