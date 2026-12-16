// Supabase Edge Function: api (FR-INT-3)
//
// A small REST API for your own automations, authorised by a personal access
// token from Settings, Integrations ("Authorization: Bearer pmw_..."). Tokens
// are scoped (read, write), revocable, limited to 120 calls a minute, and
// every call is logged. Writes go through pm_apply_changeset as you, so they
// get history and undo like anything done in the app.
//
// Deploy without JWT checking (the token is checked here):
//   supabase functions deploy api --no-verify-jwt
// Base URL: https://<project>.supabase.co/functions/v1/api/v1/...
import { createClient } from "npm:@supabase/supabase-js@2";
import { allowedByScopes, checkCommitment, checkInbox, checkTask, COLUMNS, limitParam, route, type Body } from "../_shared/api.ts";
import { sha256Hex } from "../_shared/inbound.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const ENTITY = { tasks: "task", commitments: "commitment", inbox: "inbox" } as const;

async function apply(owner: string, ops: unknown[], label: string) {
  const { data, error } = await admin.rpc("pm_api_apply", { p_owner: owner, p_ops: ops, p_label: label });
  if (error) {
    const status = error.code === "P0002" ? 404 : error.code === "22023" || error.code === "23514" || error.code === "42501" ? 400 : 500;
    return { status, body: { error: error.message } };
  }
  return { status: 200, body: data as { results: { id: string }[] } };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token.startsWith("pmw_")) return json(401, { error: "send Authorization: Bearer <personal access token>" });

  const r = route(req.method, url.pathname);
  const { data: begin, error: beginErr } = await admin.rpc("pm_api_begin", {
    p_hash: await sha256Hex(token), p_method: req.method, p_path: url.pathname,
  });
  if (beginErr) return json(500, { error: "could not check the token" });
  if (begin?.error === "invalid_token") return json(401, { error: "token is wrong, expired or revoked" });
  if (begin?.error === "rate_limited") return json(429, { error: "120 calls a minute; wait a little" });
  const owner: string = begin.owner;
  const scopes: string[] = begin.scopes ?? [];
  const done = async (status: number, body: unknown) => {
    await admin.rpc("pm_api_end", { p_call: begin.call_id, p_status: status });
    return json(status, body);
  };

  if (!r.ok) return done(r.status, { error: r.error });
  const { resource, id, method } = r.route;
  if (!allowedByScopes(scopes, r.route.scope)) return done(403, { error: `this token needs the ${r.route.scope} scope` });

  let body: unknown = undefined;
  if (method === "POST" || method === "PATCH") {
    try {
      body = await req.json();
    } catch {
      return done(400, { error: "send a JSON body" });
    }
  }

  try {
    if (resource === "me") return done(200, { owner, scopes });

    if (resource === "objectives") {
      const { data: objs } = await admin.from("pm_objective")
        .select("id, space_id, title, why, period_start, period_end, status, score")
        .eq("owner", owner).is("deleted_at", null).order("period_start", { ascending: false });
      const { data: krs } = await admin.from("pm_key_result")
        .select("id, objective_id, title, measure, start_value, target_value, current_value, unit")
        .eq("owner", owner).is("deleted_at", null);
      const withProgress = await Promise.all((krs ?? []).map(async (k) => {
        const { data: p } = await admin.rpc("pm_kr_progress", { p_kr: k.id });
        return { ...k, progress: Number(p ?? 0) };
      }));
      return done(200, { data: (objs ?? []).map((o) => ({ ...o, key_results: withProgress.filter((k) => k.objective_id === o.id) })) });
    }

    if (method === "GET") {
      const table = { spaces: "pm_space", tasks: "pm_task", commitments: "pm_commitment", deliverables: "pm_deliverable" }[resource as "spaces"];
      let q = admin.from(table).select(COLUMNS[resource as "spaces"]).eq("owner", owner).is("deleted_at", null);
      if (id) {
        const { data } = await q.eq("id", id).maybeSingle();
        return data ? done(200, { data }) : done(404, { error: "not found" });
      }
      const p = url.searchParams;
      if (p.get("space_id")) q = q.eq("space_id", p.get("space_id")!);
      if (resource === "tasks") {
        if (p.get("category")) q = q.in("category", p.get("category")!.split(","));
        if (p.get("due_before")) q = q.lte("due_at", p.get("due_before")!);
      }
      if (resource === "commitments") {
        if (p.get("status")) q = q.in("status", p.get("status")!.split(","));
        if (p.get("direction")) q = q.eq("direction", p.get("direction")!);
      }
      if (p.get("updated_since")) q = q.gte("updated_at", p.get("updated_since")!);
      const { data, error } = await q.order("updated_at", { ascending: false }).limit(limitParam(p.get("limit")));
      if (error) return done(400, { error: error.message });
      return done(200, { data });
    }

    const entity = ENTITY[resource as keyof typeof ENTITY];
    if (method === "DELETE") {
      const res = await apply(owner, [{ op: "delete", entity, id }], "API: delete");
      return done(res.status === 200 ? 200 : res.status, res.status === 200 ? { deleted: id } : res.body);
    }

    const checked = resource === "tasks" ? checkTask(body, method === "POST")
      : resource === "commitments" ? checkCommitment(body, method === "POST")
      : checkInbox(body);
    if (!checked.ok) return done(400, { error: checked.error });
    const fields: Body = checked.fields;
    const op = method === "POST" ? { op: "create", entity, fields } : { op: "update", entity, id, fields };
    const res = await apply(owner, [op], `API: ${method === "POST" ? "create" : "update"} ${entity}`);
    if (res.status !== 200) return done(res.status, res.body);
    const newId = (res.body as { results: { id: string }[] }).results?.[0]?.id ?? id;
    if (resource === "inbox") return done(201, { data: { id: newId } });
    const table = resource === "tasks" ? "pm_task" : "pm_commitment";
    const { data } = await admin.from(table).select(COLUMNS[resource as "tasks"]).eq("id", newId).maybeSingle();
    return done(method === "POST" ? 201 : 200, { data });
  } catch (e) {
    return done(500, { error: (e as Error).message ?? "error" });
  }
});
