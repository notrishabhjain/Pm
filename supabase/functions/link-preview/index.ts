// Supabase Edge Function: link-preview (FR-INT-1)
//
// Title and status for pasted Jira, Linear, GitHub and Google Docs links,
// read with your own read-only tokens from Settings, Integrations (GitHub
// works for public repositories without one). Answers are cached for six
// hours. It only reads; nothing is ever written to those tools. A link that
// cannot be read comes back with ok:false and the app shows the plain link.
//
// Called by the app with your session: POST { urls: string[], refresh?: boolean }
// Deploy: supabase functions deploy link-preview
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  fromGithub, fromJira, fromLinear, isSafeUrl, isSignInTitle, parseLink, titleFromHtml, type ParsedLink, type Preview,
} from "../_shared/links.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const admin = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const FRESH_MS = 6 * 3600_000;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Secrets = Partial<Record<"github" | "linear" | "jira", { secret: string | null; config: Record<string, string> }>>;

async function secretsFor(owner: string): Promise<Secrets> {
  const out: Secrets = {};
  for (const kind of ["github", "linear", "jira"] as const) {
    const { data } = await admin.rpc("pm_integration_secret", { p_owner: owner, p_kind: kind });
    const row = (data as { secret: string | null; config: Record<string, string> }[] | null)?.[0];
    if (row) out[kind] = row;
  }
  return out;
}

/** Follows up to three redirects, checking each hop is still a public https address. */
async function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  let next = url;
  for (let hop = 0; hop < 4; hop++) {
    if (!isSafeUrl(next)) throw new Error("unsafe redirect");
    const res = await fetch(next, { headers: { "User-Agent": "pm-workspace-link-preview", ...headers }, redirect: "manual", signal: AbortSignal.timeout(8000) });
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get("Location") : null;
    if (!loc) return res;
    next = new URL(loc, next).toString();
  }
  throw new Error("too many redirects");
}

async function preview(link: ParsedLink, s: Secrets): Promise<Preview> {
  const fail = (error: string): Preview => ({ url: link.url, provider: link.provider, ok: false, error });
  try {
    if (link.provider === "github") {
      const path = link.kind === "repo" ? `repos/${link.owner}/${link.repo}`
        : link.kind === "pull" ? `repos/${link.owner}/${link.repo}/pulls/${link.number}`
        : `repos/${link.owner}/${link.repo}/issues/${link.number}`;
      const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
      if (s.github?.secret) headers.Authorization = `Bearer ${s.github.secret}`;
      const res = await get(`https://api.github.com/${path}`, headers);
      if (!res.ok) return fail(res.status === 404 ? "Not found, or private (add a GitHub token)" : `GitHub answered ${res.status}`);
      return fromGithub(link, await res.json());
    }
    if (link.provider === "linear") {
      if (!s.linear?.secret) return fail("Add a Linear API key to see this");
      const res = await fetch("https://api.linear.app/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: s.linear.secret },
        body: JSON.stringify({ query: "query($id:String!){issue(id:$id){title state{name} assignee{name}}}", variables: { id: link.key } }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return fail(`Linear answered ${res.status}`);
      return fromLinear(link, await res.json());
    }
    if (link.provider === "jira") {
      const site = (s.jira?.config?.site ?? "").replace(/\/+$/, "");
      if (!s.jira?.secret || !s.jira.config?.email) return fail("Add a Jira email and API token to see this");
      const base = site || `https://${link.host}`;
      if (!isSafeUrl(base)) return fail("The Jira site must be an https address");
      const res = await get(`${base}/rest/api/3/issue/${encodeURIComponent(link.key!)}?fields=summary,status,assignee`, {
        Accept: "application/json",
        Authorization: "Basic " + btoa(`${s.jira.config.email}:${s.jira.secret}`),
      });
      if (!res.ok) return fail(res.status === 404 ? "Not found, or the token cannot see it" : `Jira answered ${res.status}`);
      return fromJira(link, await res.json());
    }
    // Google Docs and any other page: the page title, if it is public
    const res = await get(link.url, { Accept: "text/html" });
    if (!res.ok) return fail(`The page answered ${res.status}`);
    const type = res.headers.get("Content-Type") ?? "";
    if (!type.includes("html")) return fail("Not a web page");
    const reader = res.body?.getReader();
    let html = "";
    if (reader) {
      const dec = new TextDecoder();
      while (html.length < 200_000) {
        const { value, done } = await reader.read();
        if (done) break;
        html += dec.decode(value, { stream: true });
        if (/<\/head>/i.test(html)) break;
      }
      reader.cancel().catch(() => undefined);
    }
    const title = titleFromHtml(html);
    if (link.provider === "gdocs" && isSignInTitle(title)) return fail("Shared privately; open it in Google");
    return title ? { url: link.url, provider: link.provider, ok: true, title, detail: new URL(link.url).hostname } : fail("No title");
  } catch (e) {
    return fail((e as Error).name === "TimeoutError" ? "Timed out" : "Could not reach it");
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method" });
  const userClient = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: who } = await userClient.auth.getUser();
  if (!who?.user) return json(401, { error: "not_signed_in" });
  const owner = who.user.id;

  let body: { urls?: unknown; refresh?: boolean };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "send { urls: [...] }" });
  }
  const urls = (Array.isArray(body.urls) ? body.urls : []).filter((u): u is string => typeof u === "string").slice(0, 10);
  const { data: cached } = await admin.from("pm_link_preview").select("*").eq("owner", owner).in("url", urls.length ? urls : [""]);
  const byUrl = new Map((cached ?? []).map((c) => [c.url as string, c]));
  let secrets: Secrets | null = null;

  const out: Preview[] = [];
  for (const url of urls) {
    const hit = byUrl.get(url);
    if (hit && !body.refresh && Date.now() - Date.parse(hit.fetched_at) < FRESH_MS) {
      out.push({ url, provider: hit.provider, ok: hit.ok, title: hit.title ?? undefined, state: hit.state ?? undefined, detail: hit.detail ?? undefined, error: hit.error ?? undefined });
      continue;
    }
    if (!isSafeUrl(url)) {
      out.push({ url, provider: "web", ok: false, error: "Only public https links" });
      continue;
    }
    secrets ??= await secretsFor(owner);
    const p = await preview(parseLink(url), secrets);
    await admin.rpc("pm_save_link_preview", {
      p_owner: owner, p_url: url, p_provider: p.provider, p_title: p.title ?? null, p_state: p.state ?? null,
      p_detail: p.detail ?? null, p_ok: p.ok, p_error: p.error ?? null,
    });
    out.push(p);
  }
  return json(200, { previews: out });
});
