// Supabase Edge Function: calendar (FR-PLN-2, FR-MTG-4)
//
// Read-only calendar sync. Fetches each private iCal address saved in
// Settings, Calendar, expands its events from 30 days back to 60 days ahead
// and stores them in pm_calendar_event. Nothing is ever written to the
// external calendar.
//
// Called two ways:
//   * by Supabase Cron every 5 minutes, with the service-role key: every feed;
//   * by the app ("Sync now"), with the user's session: that user's feeds.
// Deploy: supabase functions deploy calendar
import { createClient } from "npm:@supabase/supabase-js@2";
import { parseIcs } from "../_shared/ics.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE);
const DAY = 86_400_000;
const MAX_BYTES = 5 * 1024 * 1024;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

interface Source { id: string; owner: string; ics_url: string }

/** Only public https hosts: no plain http, no addresses on this network. */
function safeUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.replace(/^webcal:/i, "https:"));
    if (u.protocol !== "https:") return null;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^[\d.]+$/.test(h) || h.includes(":")) return null;
    return u;
  } catch {
    return null;
  }
}

async function syncSource(s: Source): Promise<string> {
  const url = safeUrl(s.ics_url);
  if (!url) return "Use the https iCal address your calendar gives you.";
  let text: string;
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20_000), headers: { Accept: "text/calendar" } });
    if (!res.ok) return `The calendar answered ${res.status}.`;
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_BYTES) return "The calendar feed is larger than 5 MB.";
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return "The calendar feed is larger than 5 MB.";
    text = new TextDecoder().decode(buf);
  } catch {
    return "Could not reach the calendar.";
  }
  if (!text.includes("BEGIN:VCALENDAR")) return "That address did not return a calendar.";

  const from = Date.now() - 30 * DAY;
  const to = Date.now() + 60 * DAY;
  const started = new Date().toISOString();
  const events = parseIcs(text, from, to).slice(0, 5000);
  for (let i = 0; i < events.length; i += 500) {
    const rows = events.slice(i, i + 500).map((e) => ({
      owner: s.owner, source_id: s.id, uid: e.uid, title: e.title, starts_at: e.start, ends_at: e.end, all_day: e.allDay,
      location: e.location, attendees: e.attendees, seen_at: started, deleted_at: null,
    }));
    const { error } = await admin.from("pm_calendar_event").upsert(rows, { onConflict: "source_id,uid,starts_at", ignoreDuplicates: false });
    if (error) return `Could not save events: ${error.message}`;
  }
  // events that left the feed (moved or cancelled) go away
  await admin.from("pm_calendar_event").delete().eq("source_id", s.id).lt("seen_at", started)
    .gte("ends_at", new Date(from).toISOString());
  return "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") ?? "";
  let owner: string | null = null;
  if (auth !== `Bearer ${SERVICE}`) {
    const userClient = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } });
    const { data: who } = await userClient.auth.getUser();
    if (!who?.user) return json(401, { error: "not_signed_in" });
    owner = who.user.id;
  }
  let q = admin.from("pm_calendar_source").select("id, owner, ics_url").is("deleted_at", null);
  if (owner) q = q.eq("owner", owner);
  const { data: sources } = await q;
  let ok = 0;
  const failed: { id: string; error: string }[] = [];
  for (const s of (sources ?? []) as Source[]) {
    const err = await syncSource(s);
    await admin.from("pm_calendar_source").update({ last_synced_at: new Date().toISOString(), last_error: err || null }).eq("id", s.id);
    if (err) failed.push({ id: s.id, error: err }); else ok++;
  }
  if (!owner) await admin.from("pm_job_run").insert({ job: "calendar_sync", ended_at: new Date().toISOString(), rows: ok });
  return json(200, { ok, failed });
});
