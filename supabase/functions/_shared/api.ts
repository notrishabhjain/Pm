// Public REST API (FR-INT-3): routes and request checking. Pure functions,
// used by the api Edge Function and unit-tested in the app.
//
//   GET    /v1/me
//   GET    /v1/spaces
//   GET    /v1/tasks?space_id=&category=&updated_since=&due_before=&limit=
//   GET    /v1/tasks/:id
//   POST   /v1/tasks                 {title, notes?, due_at?, priority?, space_id?, category?, ...}
//   PATCH  /v1/tasks/:id             {any writable field}
//   DELETE /v1/tasks/:id             (to Trash, restorable for 30 days)
//   GET    /v1/commitments?status=&direction=
//   POST   /v1/commitments           {direction, what, due_at?, person_id?, space_id?}
//   PATCH  /v1/commitments/:id
//   GET    /v1/deliverables?space_id=
//   GET    /v1/objectives            (with key results and progress)
//   POST   /v1/inbox                 {text}

export type Scope = "read" | "write";

export interface Route {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  resource: "me" | "spaces" | "tasks" | "commitments" | "deliverables" | "objectives" | "inbox";
  id?: string;
  scope: Scope;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ALLOWED: Record<Route["resource"], { list?: boolean; item?: boolean; create?: boolean; update?: boolean; remove?: boolean }> = {
  me: { list: true },
  spaces: { list: true },
  tasks: { list: true, item: true, create: true, update: true, remove: true },
  commitments: { list: true, item: true, create: true, update: true },
  deliverables: { list: true, item: true },
  objectives: { list: true },
  inbox: { create: true },
};

export type RouteResult = { ok: true; route: Route } | { ok: false; status: number; error: string };

/** "/functions/v1/api/v1/tasks/<id>" or "/api/v1/tasks" or "/v1/tasks" -> a route. */
export function route(method: string, pathname: string): RouteResult {
  const m = pathname.match(/\/v1\/([a-z]+)(?:\/([^/]+))?\/?$/);
  if (!m) return { ok: false, status: 404, error: "unknown path; see /v1/me" };
  const resource = m[1] as Route["resource"];
  const id = m[2];
  const allowed = ALLOWED[resource];
  if (!allowed) return { ok: false, status: 404, error: `unknown resource ${m[1]}` };
  if (id !== undefined && !UUID.test(id)) return { ok: false, status: 400, error: "ids are UUIDs" };
  const verb = method.toUpperCase();
  const fits =
    (verb === "GET" && (id ? allowed.item : allowed.list)) ||
    (verb === "POST" && !id && allowed.create) ||
    (verb === "PATCH" && id && allowed.update) ||
    (verb === "DELETE" && id && allowed.remove);
  if (!fits) return { ok: false, status: 405, error: `${verb} is not supported here` };
  return { ok: true, route: { method: verb as Route["method"], resource, id, scope: verb === "GET" ? "read" : "write" } };
}

export function allowedByScopes(scopes: string[], need: Scope): boolean {
  return need === "read" ? scopes.includes("read") || scopes.includes("write") : scopes.includes("write");
}

// Fields a client may write. Everything else is refused by name, so a typo is an error, not silence.
const TASK_FIELDS = new Set([
  "title", "notes", "space_id", "category", "status_id", "priority", "due_at", "due_has_time", "start_at", "reminder_at",
  "estimate_min", "story_points", "sprint_id", "deliverable_id", "assignee_person_id", "waiting_person_id", "waiting_reason",
  "chase_on", "tags", "area", "planned_for", "item_type", "parent_task_id", "bet_id", "key_result_id",
]);
const COMMITMENT_FIELDS = new Set(["direction", "what", "due_at", "person_id", "space_id", "status", "priority", "notes", "chase_on", "source_quote"]);
const INBOX_FIELDS = new Set(["text"]);

export type Body = Record<string, unknown>;
export type CheckResult = { ok: true; fields: Body } | { ok: false; error: string };

const isIso = (v: unknown) => v === null || (typeof v === "string" && !Number.isNaN(Date.parse(v)));
const isDay = (v: unknown) => v === null || (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v));
const isId = (v: unknown) => v === null || (typeof v === "string" && UUID.test(v));

function check(body: unknown, allowed: Set<string>, required: string[]): CheckResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "send a JSON object" };
  const b = body as Body;
  const unknown = Object.keys(b).filter((k) => !allowed.has(k));
  if (unknown.length) return { ok: false, error: `not writable: ${unknown.join(", ")}` };
  for (const r of required) if (b[r] === undefined || b[r] === null || b[r] === "") return { ok: false, error: `${r} is required` };
  for (const [k, v] of Object.entries(b)) {
    if (k.endsWith("_at") && !isIso(v)) return { ok: false, error: `${k} must be an ISO date-time` };
    if ((k.endsWith("_on") || k === "planned_for") && !isDay(v)) return { ok: false, error: `${k} must be YYYY-MM-DD` };
    if ((k.endsWith("_id")) && !isId(v)) return { ok: false, error: `${k} must be a UUID` };
    if (k === "priority" && !["P0", "P1", "P2", "P3"].includes(String(v))) return { ok: false, error: "priority is P0, P1, P2 or P3" };
    if (k === "tags" && !(Array.isArray(v) && v.every((t) => typeof t === "string"))) return { ok: false, error: "tags is a list of strings" };
  }
  return { ok: true, fields: b };
}

export function checkTask(body: unknown, creating: boolean): CheckResult {
  const r = check(body, TASK_FIELDS, creating ? ["title"] : []);
  if (!r.ok) return r;
  const c = r.fields.category;
  if (c !== undefined && !["todo", "doing", "waiting", "done", "dropped"].includes(String(c))) {
    return { ok: false, error: "category is todo, doing, waiting, done or dropped" };
  }
  if (r.fields.title !== undefined && (typeof r.fields.title !== "string" || !r.fields.title.trim() || r.fields.title.length > 500)) {
    return { ok: false, error: "title is 1 to 500 characters" };
  }
  if (!creating && Object.keys(r.fields).length === 0) return { ok: false, error: "nothing to change" };
  return r;
}

export function checkCommitment(body: unknown, creating: boolean): CheckResult {
  const r = check(body, COMMITMENT_FIELDS, creating ? ["direction", "what"] : []);
  if (!r.ok) return r;
  if (r.fields.direction !== undefined && !["owe", "owed"].includes(String(r.fields.direction))) {
    return { ok: false, error: "direction is owe (you owe it) or owed (owed to you)" };
  }
  if (r.fields.status !== undefined && !["open", "at_risk", "kept", "broken", "renegotiated", "cancelled"].includes(String(r.fields.status))) {
    return { ok: false, error: "unknown status" };
  }
  if (!creating && Object.keys(r.fields).length === 0) return { ok: false, error: "nothing to change" };
  return r;
}

export function checkInbox(body: unknown): CheckResult {
  const r = check(body, INBOX_FIELDS, ["text"]);
  if (!r.ok) return r;
  const t = String(r.fields.text).trim();
  if (!t || t.length > 5000) return { ok: false, error: "text is 1 to 5000 characters" };
  return { ok: true, fields: { text: t, source: "api" } };
}

/** Clamp a ?limit= to 1..500, default 100. */
export function limitParam(v: string | null): number {
  const n = Number(v ?? 100);
  return Number.isFinite(n) ? Math.min(500, Math.max(1, Math.floor(n))) : 100;
}

/** Columns returned for each resource; never owner, search vectors or sync internals. */
export const COLUMNS: Record<"spaces" | "tasks" | "commitments" | "deliverables", string> = {
  spaces: "id, name, kind, methodology, status, health, goal, start_date, target_date, colour, archived_at, created_at, updated_at",
  tasks: "id, space_id, parent_task_id, item_type, title, notes, status_id, category, priority, due_at, due_has_time, start_at, reminder_at, estimate_min, story_points, sprint_id, deliverable_id, bet_id, key_result_id, assignee_person_id, waiting_person_id, waiting_reason, chase_on, tags, area, planned_for, source_type, done_at, created_at, updated_at",
  commitments: "id, space_id, direction, person_id, what, due_at, status, priority, slip_count, notes, chase_on, closed_at, created_at, updated_at",
  deliverables: "id, space_id, phase_id, name, type, status, priority, start_on, due_at, owner_person_id, acceptance, link, version, delivered_at, accepted_at, created_at, updated_at",
};
