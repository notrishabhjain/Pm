// Supabase Edge Function: reminders
//
// Sends web push and email for notifications pm_collect_reminders() created
// (FR-NTF-1), honouring quiet hours and per-channel switches (FR-NTF-3).
// Also prepares scheduled report drafts (FR-RPT-12) and sends webhook
// deliveries (FR-INT-3).
// Schedule it every minute from Supabase Cron ("Invoke Edge Function").
// The Authorization header must carry the service-role key, as in the guide.
// Rows are claimed with a lock so two runs never send the same reminder.
//
// Secrets (supabase secrets set ...):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com)
//   RESEND_API_KEY, REMINDER_FROM (optional, for email)
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";
import { fromScheduler, hmacHex, isSafeUrl } from "../_shared/net.ts";

const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE);
const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY");
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY");
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com";
const RESEND = Deno.env.get("RESEND_API_KEY");
const FROM = Deno.env.get("REMINDER_FROM");
if (VAPID_PUBLIC && VAPID_PRIVATE) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

function inQuietHours(q: { enabled?: boolean; start?: string; end?: string } | null, tz: string): boolean {
  if (!q?.enabled || !q.start || !q.end) return false;
  const now = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  return q.start <= q.end ? now >= q.start && now < q.end : now >= q.start || now < q.end;
}

Deno.serve(async (req) => {
  if (!fromScheduler(req.headers.get("Authorization"), SERVICE)) return new Response("Only the scheduler may call this", { status: 401 });
  const started = new Date().toISOString();
  await admin.rpc("pm_collect_reminders");
  await admin.rpc("pm_collect_briefs"); // FR-NTF-2 briefs and FR-MTG-4 meeting prompts
  await admin.rpc("pm_collect_report_drafts"); // FR-RPT-12 scheduled drafts, announced below like any notification
  const { data: rows } = await admin
    .from("pm_notification")
    .select("id, owner, title, body, entity_type, entity_id, url")
    .is("pushed_at", null)
    .lte("fire_at", new Date().toISOString())
    .gte("fire_at", new Date(Date.now() - 6 * 3600_000).toISOString())
    .limit(200);
  let sent = 0;
  for (const n of rows ?? []) {
    // claim: only one run gets past this update
    const { data: claimed } = await admin.from("pm_notification").update({ pushed_at: new Date().toISOString() })
      .eq("id", n.id).is("pushed_at", null).select("id");
    if (!claimed?.length) continue;
    const { data: p } = await admin.from("pm_profile").select("notify, quiet_hours, time_zone").eq("owner", n.owner).maybeSingle();
    if (inQuietHours(p?.quiet_hours, p?.time_zone ?? "Asia/Kolkata")) {
      // leave it for after quiet hours
      await admin.from("pm_notification").update({ pushed_at: null }).eq("id", n.id);
      continue;
    }
    const notify = p?.notify ?? { push: true, email: false };
    if (notify.push && VAPID_PUBLIC && VAPID_PRIVATE) {
      const { data: subs } = await admin.from("pm_push_subscription").select("id, endpoint, p256dh, auth").eq("owner", n.owner);
      for (const s of subs ?? []) {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify({ title: n.title, body: n.body ?? "", url: n.url ?? (n.entity_type === "task" ? `/?task=${n.entity_id}` : "/") }),
          );
          sent++;
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await admin.from("pm_push_subscription").delete().eq("id", s.id);
        }
      }
    }
    if (notify.email && RESEND && FROM) {
      const { data: u } = await admin.auth.admin.getUserById(n.owner);
      if (u?.user?.email) {
        await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from: FROM, to: u.user.email, subject: n.title, text: n.body ?? n.title }),
        });
        await admin.from("pm_notification").update({ emailed_at: new Date().toISOString() }).eq("id", n.id);
      }
    }
  }
  // FR-DAT-5: files deleted more than 30 days ago leave Storage, then their rows go
  const { data: old } = await admin.from("pm_attachment").select("id, path")
    .lt("deleted_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).limit(100);
  if (old?.length) {
    const { error } = await admin.storage.from("pm-attachments").remove(old.map((a: { path: string }) => a.path));
    if (!error) await admin.from("pm_attachment").delete().in("id", old.map((a: { id: string }) => a.id));
  }
  // FR-INT-3: webhook deliveries, signed like GitHub's (X-PM-Signature-256: sha256=<HMAC of the body>)
  const { data: due } = await admin.rpc("pm_webhook_claim", { p_limit: 50 });
  for (const d of (due ?? []) as { id: number; url: string; secret: string; event: string; payload: unknown }[]) {
    let status = 0;
    let error: string | null = null;
    if (!isSafeUrl(d.url)) {
      error = "Only public https addresses";
    } else {
      const body = JSON.stringify(d.payload);
      try {
        const res = await fetch(d.url, {
          method: "POST",
          redirect: "manual",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "pm-workspace-webhooks",
            "X-PM-Event": d.event,
            "X-PM-Delivery": String(d.id),
            "X-PM-Signature-256": "sha256=" + (await hmacHex(d.secret, body)),
          },
          body,
          signal: AbortSignal.timeout(10_000),
        });
        status = res.status;
        if (!res.ok) error = `Answered ${res.status}`;
        await res.body?.cancel();
      } catch (e) {
        error = (e as Error).name === "TimeoutError" ? "Timed out after 10 s" : "Could not connect";
      }
    }
    await admin.rpc("pm_webhook_result", { p_id: d.id, p_status: status, p_error: error });
  }

  await admin.from("pm_job_run").insert({ job: "reminders_send", started_at: started, ended_at: new Date().toISOString(), rows: sent });
  return new Response(JSON.stringify({ sent }), { headers: { "Content-Type": "application/json" } });
});
