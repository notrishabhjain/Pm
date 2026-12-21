import { actionById, type AiRequest, type ContextItem, type Proposal } from "@shared/ai";
import { daysBetween, dueToIso, todayIn, toZoned, DEFAULT_TZ } from "../dates";
import type { Data } from "../data/store";
import { KINDS, type Commitment, type Deliverable, type Entity, type Note, type Op, type Person, type RaidItem, type Space, type Sprint, type Task, type WorkKind } from "../types";
import { statusFor } from "../data/select";

/**
 * Builds what an AI action sees (FR-AI-4): short refs instead of ids, only
 * the items the action needs, space ids kept (as `sid`) so never-send spaces
 * can be dropped before anything leaves (FR-AI-7). Also turns accepted
 * proposals back into change-set ops.
 */

const PREFIX: Record<string, string> = {
  task: "t", commitment: "c", deliverable: "d", space: "s", person: "p", sprint: "sp", raid: "r", decision: "de", note: "n", phase: "ph",
};

export class Refs {
  private byRef = new Map<string, { entity: string; id: string }>();
  private byId = new Map<string, string>();
  private n: Record<string, number> = {};
  ref(entity: string, id: string | null | undefined): string | null {
    if (!id) return null;
    const have = this.byId.get(id);
    if (have) return have;
    const p = PREFIX[entity] ?? "x";
    this.n[p] = (this.n[p] ?? 0) + 1;
    const r = `${p}${this.n[p]}`;
    this.byRef.set(r, { entity, id });
    this.byId.set(id, r);
    return r;
  }
  resolve(ref: string): { entity: string; id: string } | undefined {
    return this.byRef.get(ref);
  }
  known(): string[] {
    return [...this.byRef.keys()];
  }
  /** Rebuild from a stored map (background suggestions, FR-AI-9). */
  static from(map: Record<string, { entity: string; id: string }>): Refs {
    const r = new Refs();
    for (const [ref, v] of Object.entries(map ?? {})) {
      if (!v?.id || !v.entity) continue;
      r.byRef.set(ref, v);
      r.byId.set(v.id, ref);
      const m = /^([a-z]+)(\d+)$/.exec(ref);
      if (m) r.n[m[1]] = Math.max(r.n[m[1]] ?? 0, Number(m[2]));
    }
    return r;
  }
}

export interface Focus { entity: string; id: string }
export interface BuildArgs { focus?: Focus | null; focusIds?: string[]; input?: string; source?: string; facts?: Record<string, unknown>; spaceId?: string | null }

const short = (s: string | null | undefined, n = 280) => (s ? (s.length > n ? s.slice(0, n) + "…" : s) : undefined);
const open = (t: Task) => !t.deleted_at && ["todo", "doing", "waiting"].includes(t.category);
const openC = (c: Commitment) => !c.deleted_at && ["open", "at_risk", "renegotiated"].includes(c.status);

function clean(o: Record<string, unknown>): ContextItem {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length))) as ContextItem;
}

export class ContextBuilder {
  refs = new Refs();
  items: ContextItem[] = [];
  private seen = new Set<string>();
  constructor(public data: Data, public tz: string) {}

  private due(iso: string | null, hasTime = false) {
    if (!iso) return undefined;
    const z = toZoned(iso, this.tz);
    return hasTime ? `${z.date} ${z.time}` : z.date;
  }
  private push(id: string, item: ContextItem) {
    if (this.seen.has(id)) return;
    this.seen.add(id);
    this.items.push(item);
  }
  personName(id: string | null) {
    return id ? this.data.people.find((p) => p.id === id)?.name : undefined;
  }
  space(s: Space) {
    this.push(s.id, clean({ ref: this.refs.ref("space", s.id)!, type: "space", sid: s.id, name: s.name, kind: s.kind, methodology: s.methodology, status: s.status, health: s.health, goal: short(s.goal), target: s.target_date }));
  }
  spaces() {
    this.data.spaces.filter((s) => !s.archived_at).forEach((s) => this.space(s));
  }
  person(p: Person) {
    this.push(p.id, clean({ ref: this.refs.ref("person", p.id)!, type: "person", name: p.name, org: p.organisation, role: p.role, importance: p.importance }));
  }
  people(limit = 60) {
    this.data.people.slice(0, limit).forEach((p) => this.person(p));
  }
  task(t: Task) {
    const status = this.data.statuses.find((s) => s.id === t.status_id)?.name;
    this.push(t.id, clean({
      ref: this.refs.ref("task", t.id)!, type: "task", sid: t.space_id, item_type: t.item_type !== "task" ? t.item_type : undefined,
      title: t.title, category: t.category, status, priority: t.priority, due: this.due(t.due_at, t.due_has_time),
      space: this.refs.ref("space", t.space_id), parent: this.refs.ref("task", t.parent_task_id), sprint: this.refs.ref("sprint", t.sprint_id),
      deliverable: this.refs.ref("deliverable", t.deliverable_id), points: t.story_points, estimate_min: t.estimate_min,
      waiting_on: this.personName(t.waiting_person_id), assignee: this.personName(t.assignee_person_id), tags: t.tags,
      from: t.source_type === "taskmind" ? "TaskMind" : undefined, notes: short(t.notes, 140),
      quote: short(t.evidence, 200), kind: t.work_kind !== "task" ? t.work_kind : undefined,
      untouched_days: daysBetween(toZoned(t.last_touched_at, this.tz).date, todayIn(this.tz)) || undefined,
      done_on: t.done_at ? toZoned(t.done_at, this.tz).date : undefined, slipped: t.reschedule_count || undefined,
    }));
  }
  commitment(c: Commitment) {
    this.push(c.id, clean({
      ref: this.refs.ref("commitment", c.id)!, type: "commitment", sid: c.space_id, direction: c.direction, what: c.what,
      person: this.personName(c.person_id), person_ref: this.refs.ref("person", c.person_id), due: this.due(c.due_at), status: c.status,
      priority: c.priority, slips: c.slip_count || undefined, space: this.refs.ref("space", c.space_id),
    }));
  }
  deliverable(d: Deliverable) {
    this.push(d.id, clean({
      ref: this.refs.ref("deliverable", d.id)!, type: "deliverable", sid: d.space_id, name: d.name, kind: d.type, status: d.status,
      due: this.due(d.due_at), priority: d.priority, acceptance: short(d.acceptance, 600), space: this.refs.ref("space", d.space_id),
      owner: this.personName(d.owner_person_id),
    }));
  }
  sprint(s: Sprint) {
    this.push(s.id, clean({
      ref: this.refs.ref("sprint", s.id)!, type: "sprint", sid: s.space_id, name: s.name, goal: s.goal, status: s.status, start: s.start_on,
      end: s.end_on, capacity_points: s.capacity_points, committed: s.committed_points, completed: s.completed_points, retro: short(s.retro, 600),
    }));
  }
  raid(r: RaidItem) {
    this.push(r.id, clean({
      ref: this.refs.ref("raid", r.id)!, type: r.kind, sid: r.space_id, title: r.title, status: r.status, likelihood: r.likelihood,
      impact: r.impact, score: r.score || undefined, severity: r.severity, mitigation: short(r.mitigation),
    }));
  }
  decision(d: { id: string; space_id: string | null; title: string; status: string; needed_by: string | null; decided_on: string | null }) {
    this.push(d.id, clean({ ref: this.refs.ref("decision", d.id)!, type: "decision", sid: d.space_id, title: d.title, status: d.status, needed_by: d.needed_by, decided_on: d.decided_on }));
  }
  note(n: Note) {
    this.push(n.id, clean({ ref: this.refs.ref("note", n.id)!, type: "note", sid: n.space_id, title: n.title, held: n.held_at ? toZoned(n.held_at, this.tz).date : undefined, attendees: n.attendee_ids.map((i) => this.personName(i)).filter(Boolean) }));
  }
  /**
   * Open tasks, the most pressing first: a long list is cut at the limit, and
   * what gets cut should be what matters least. Shorter lists mean faster answers.
   */
  openTasks(limit = 250, filter: (t: Task) => boolean = () => true) {
    const rank = (t: Task) => (t.due_at ? Date.parse(t.due_at) : Number.MAX_SAFE_INTEGER);
    this.data.tasks.filter((t) => open(t) && filter(t))
      .sort((a, b) => a.priority.localeCompare(b.priority) || rank(a) - rank(b))
      .slice(0, limit).forEach((t) => this.task(t));
  }
}

/** The context for one action. */
export function buildRequest(actionId: string, data: Data, args: BuildArgs = {}): { req: AiRequest; refs: Refs } {
  const tz = data.profile?.time_zone ?? DEFAULT_TZ;
  const b = new ContextBuilder(data, tz);
  const today = todayIn(tz);
  const facts: Record<string, unknown> = { today, time_zone: tz, ...args.facts };
  const f = args.focus;
  const sid = args.spaceId ?? null;
  const T = (id?: string) => data.tasks.find((t) => t.id === id);

  if (f) facts.focus = b.refs.ref(f.entity, f.id);

  switch (actionId) {
    case "sync_file_unfiled":
    case "inbox_triage":
      b.spaces();
      b.openTasks(200, (t) => !t.space_id);
      break;
    case "sync_duplicates":
      b.openTasks(300);
      break;
    case "space_draft_structure": {
      const s = data.spaces.find((x) => x.id === f?.id);
      if (s) b.space(s);
      data.tasks.filter((t) => t.space_id === s?.id && !t.parent_task_id && open(t)).slice(0, 60).forEach((t) => b.task(t));
      data.deliverables.filter((d) => d.space_id === s?.id).forEach((d) => b.deliverable(d));
      break;
    }
    case "inbox_split":
    case "commitments_extract":
    case "decision_draft":
      b.spaces();
      b.people();
      // Only enough to spot a duplicate: the text being split is what matters here.
      b.openTasks(40);
      data.commitments.filter(openC).slice(0, 40).forEach((c) => b.commitment(c));
      break;
    case "task_enrich": {
      b.spaces();
      b.people(40);
      (args.focusIds ?? (f ? [f.id] : [])).slice(0, 8).forEach((id) => { const t = T(id); if (t) b.task(t); });
      break;
    }
    case "meeting_extract":
    case "agenda_draft": {
      const n = data.notes.find((x) => x.id === f?.id);
      b.spaces();
      if (n) {
        b.note(n);
        n.attendee_ids.forEach((pid) => { const p = data.people.find((x) => x.id === pid); if (p) b.person(p); });
        if (actionId === "agenda_draft") {
          data.commitments.filter((c) => openC(c) && c.person_id && n.attendee_ids.includes(c.person_id)).forEach((c) => b.commitment(c));
          data.decisions.filter((d) => d.status === "proposed" && (!n.space_id || d.space_id === n.space_id)).forEach((d) => b.decision(d));
          data.tasks.filter((t) => t.category === "waiting" && (!n.space_id || t.space_id === n.space_id)).slice(0, 40).forEach((t) => b.task(t));
          data.raid.filter((r) => r.space_id === n.space_id && ["open", "mitigating"].includes(r.status)).forEach((r) => b.raid(r));
        }
      }
      b.people();
      break;
    }
    case "task_breakdown":
    case "task_improve": {
      const t = T(f?.id);
      if (t) {
        b.task(t);
        data.tasks.filter((x) => x.parent_task_id === t.id && !x.deleted_at).forEach((x) => b.task(x));
        data.tasks.filter((x) => x.space_id === t.space_id && x.id !== t.id && open(x)).slice(0, 40).forEach((x) => b.task(x));
      }
      break;
    }
    case "backlog_refine":
      data.tasks.filter((t) => t.space_id === sid && open(t) && !t.sprint_id).slice(0, 120).forEach((t) => b.task(t));
      break;
    case "sprint_propose": {
      const sp = data.sprints.find((s) => s.id === f?.id);
      if (sp) {
        b.sprint(sp);
        data.tasks.filter((t) => t.space_id === sp.space_id && open(t) && (!t.sprint_id || t.sprint_id === sp.id) && t.item_type !== "epic").slice(0, 150).forEach((t) => b.task(t));
      }
      break;
    }
    case "standup_digest": {
      const since = new Date(Date.now() - 2 * 86400_000).toISOString();
      data.tasks.filter((t) => t.space_id === sid && !t.deleted_at && (t.category === "doing" || t.category === "waiting" || (t.done_at && t.done_at >= since))).slice(0, 120).forEach((t) => b.task(t));
      break;
    }
    case "retro_summary": {
      const sp = data.sprints.find((s) => s.id === f?.id);
      if (sp) {
        b.sprint(sp);
        data.tasks.filter((t) => t.sprint_id === sp.id && !t.deleted_at).forEach((t) => b.task(t));
      }
      break;
    }
    case "dnd_suggest_target": {
      const t = T(f?.id);
      if (t) b.task(t);
      b.spaces();
      data.sprints.filter((s) => s.status !== "closed").forEach((s) => b.sprint(s));
      break;
    }
    case "commitments_slip_risk":
      data.commitments.filter(openC).forEach((c) => b.commitment(c));
      data.links.forEach((l) => { const t = T(l.to_id) ?? T(l.from_id); if (t) b.task(t); });
      break;
    case "commitment_nudge": {
      const c = data.commitments.find((x) => x.id === f?.id);
      if (c) b.commitment(c);
      break;
    }
    case "deliverable_criteria":
    case "deliverable_coverage": {
      const d = data.deliverables.find((x) => x.id === f?.id);
      if (d) {
        b.deliverable(d);
        data.tasks.filter((t) => t.deliverable_id === d.id && !t.deleted_at).forEach((t) => b.task(t));
      }
      break;
    }
    case "plan_day":
    case "morning_brief": {
      const p = data.profile;
      facts.working_hours = p?.working_hours;
      facts.focus_size = p?.focus_size ?? 10;
      const soon = new Date(Date.now() + 7 * 86400_000).toISOString();
      b.openTasks(150, (t) => t.item_type !== "epic" && ((!!t.due_at && t.due_at <= soon) || t.priority === "P0" || t.priority === "P1" || t.focus_on === today || t.planned_for === today || (!!t.chase_on && t.chase_on <= today)));
      data.commitments.filter((c) => openC(c) && c.due_at && c.due_at <= soon).forEach((c) => b.commitment(c));
      break;
    }
    case "portfolio_attention":
      data.spaces.filter((s) => s.kind === "project" && !s.archived_at).forEach((s) => b.space(s));
      data.deliverables.filter((d) => !["delivered", "accepted", "dropped"].includes(d.status)).forEach((d) => b.deliverable(d));
      data.raid.filter((r) => ["open", "mitigating"].includes(r.status) && r.score >= 4).forEach((r) => b.raid(r));
      data.commitments.filter((c) => openC(c) && (c.slip_count >= 1 || (c.due_at && c.due_at < new Date().toISOString()))).forEach((c) => b.commitment(c));
      break;
    case "person_brief": {
      const p = data.people.find((x) => x.id === f?.id);
      if (p) {
        b.person(p);
        data.commitments.filter((c) => c.person_id === p.id && !c.deleted_at).slice(0, 60).forEach((c) => b.commitment(c));
        data.tasks.filter((t) => (t.waiting_person_id === p.id || t.assignee_person_id === p.id) && open(t)).forEach((t) => b.task(t));
        data.notes.filter((n) => n.attendee_ids.includes(p.id)).slice(0, 10).forEach((n) => b.note(n));
      }
      break;
    }
    case "risks_propose": {
      const s = data.spaces.find((x) => x.id === (f?.id ?? sid));
      if (s) {
        b.space(s);
        data.raid.filter((r) => r.space_id === s.id).forEach((r) => b.raid(r));
        data.deliverables.filter((d) => d.space_id === s.id).forEach((d) => b.deliverable(d));
        data.tasks.filter((t) => t.space_id === s.id && open(t)).slice(0, 80).forEach((t) => b.task(t));
      }
      break;
    }
    case "weekly_review_assist": {
      const stale = new Date(Date.now() - 21 * 86400_000).toISOString();
      const now = new Date().toISOString();
      b.openTasks(200, (t) => t.last_touched_at < stale || (!!t.due_at && t.due_at < now));
      data.commitments.filter((c) => openC(c) && c.due_at && c.due_at < now).forEach((c) => b.commitment(c));
      break;
    }
    case "history_explain": {
      const t = T(f?.id);
      if (t) b.task(t);
      break;
    }
    case "setup_check":
    case "report_narrative":
    case "link_summary":
      break;
    default:
      // command bar, search, report Q&A: a broad picture
      b.spaces();
      b.people();
      if (sid) b.openTasks(200, (t) => t.space_id === sid);
      b.openTasks(250);
      data.commitments.filter(openC).slice(0, 80).forEach((c) => b.commitment(c));
      data.deliverables.filter((d) => !["accepted", "dropped"].includes(d.status)).forEach((d) => b.deliverable(d));
      data.sprints.filter((s) => s.status !== "closed").forEach((s) => b.sprint(s));
      data.decisions.slice(0, 30).forEach((d) => b.decision(d));
      data.raid.filter((r) => ["open", "mitigating"].includes(r.status)).forEach((r) => b.raid(r));
      break;
  }

  return { req: { action: actionId, input: args.input, source: args.source, facts, items: b.items }, refs: b.refs };
}

// ---------------------------------------------------------------------------
// Proposals back to ops
// ---------------------------------------------------------------------------

const ENTITY_OF: Record<string, Entity> = {
  task: "task", commitment: "commitment", deliverable: "deliverable", decision: "decision", raid: "raid", sprint: "sprint", space: "space", note: "note", person: "person",
};

export function describeProposal(p: Proposal, refs: Refs, data: Data): string {
  const target = p.ref ? refs.resolve(p.ref) : undefined;
  const name = (() => {
    if (!target) return "";
    const all = [...data.tasks, ...data.commitments, ...data.deliverables, ...data.spaces, ...data.sprints, ...data.raid, ...data.decisions, ...data.people, ...data.notes] as unknown as { id: string; title?: string; name?: string; what?: string }[];
    const r = all.find((x) => x.id === target.id);
    return r?.title ?? r?.name ?? r?.what ?? "";
  })();
  const fields = Object.entries(p.fields)
    .map(([k, v]) => {
      const val = typeof v === "string" && refs.resolve(v) ? describeRef(v, refs, data) : Array.isArray(v) ? v.join(", ") : String(v);
      return `${k.replace(/_id$/, "").replace(/_/g, " ")}: ${val}`;
    })
    .join(" · ");
  if (p.op === "create") return `New ${p.entity}${fields ? ` — ${fields}` : ""}`;
  if (p.op === "delete") return `Remove ${p.entity} “${name}”`;
  return `Change ${p.entity} “${name}” — ${fields}`;
}

function describeRef(ref: string, refs: Refs, data: Data): string {
  const r = refs.resolve(ref);
  if (!r) return ref;
  const all = [...data.tasks, ...data.spaces, ...data.sprints, ...data.people, ...data.deliverables] as unknown as { id: string; title?: string; name?: string }[];
  const x = all.find((y) => y.id === r.id);
  return x?.title ?? x?.name ?? ref;
}

/** Turn accepted proposals into ops for pm_apply_changeset (actor "ai"). */
export function proposalsToOps(proposals: Proposal[], refs: Refs, data: Data): Op[] {
  const tz = data.profile?.time_zone ?? DEFAULT_TZ;
  const ops: Op[] = [];
  const madePeople = new Map<string, string>();
  const createdIds = new Map<string, string>(); // proposal ref (for creates that named one) -> id

  const fix = (entity: string, fields: Record<string, unknown>, quote?: string): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (typeof v === "string" && k.endsWith("_id")) {
        out[k] = refs.resolve(v)?.id ?? createdIds.get(v) ?? null;
      } else if ((k === "due_at" || k === "chase_on" || k === "needed_by" || k === "decided_on" || k === "review_on" || k === "focus_on" || k === "planned_for") && typeof v === "string") {
        if (k === "due_at") {
          const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(v);
          if (m) {
            const x = dueToIso(m[1], m[2] ?? null, tz);
            out.due_at = x.due_at;
            if (entity === "task") out.due_has_time = x.due_has_time;
          }
        } else out[k] = v.slice(0, 10);
      } else if (k === "person_name") {
        // handled below
      } else out[k] = v;
    }
    if (entity === "commitment" && typeof fields.person_name === "string" && !out.person_id) {
      const name = fields.person_name.trim();
      const existing = data.people.find((p) => p.name.toLowerCase() === name.toLowerCase());
      if (existing) out.person_id = existing.id;
      else if (name) {
        let id = madePeople.get(name.toLowerCase());
        if (!id) {
          id = crypto.randomUUID();
          madePeople.set(name.toLowerCase(), id);
          ops.push({ op: "create", entity: "person", id, fields: { name } });
        }
        out.person_id = id;
      }
    }
    if (entity === "task" && "work_kind" in out && !KINDS.includes(out.work_kind as WorkKind)) delete out.work_kind;
    if (entity === "task" && typeof out.category === "string") {
      const t = data.tasks.find((x) => x.id === (out.id as string));
      const sid = statusFor(data, (out.space_id as string) ?? t?.space_id ?? null, out.category as Task["category"]);
      if (sid) { out.status_id = sid; delete out.category; }
    }
    if (quote) {
      if (entity === "task") out.evidence = quote;
      if (entity === "commitment" || entity === "decision") out.source_quote = quote;
    }
    return out;
  };

  for (const p of proposals) {
    const entity = ENTITY_OF[p.entity];
    if (!entity) continue;
    if (p.op === "create") {
      const id = crypto.randomUUID();
      if (p.ref) createdIds.set(p.ref, id);
      const fields = fix(entity, p.fields, p.quote);
      if (entity === "task") {
        fields.source_type = "ai";
        if (typeof fields.work_kind === "string") fields.kind_source = "ai";
        if (fields.space_id && !fields.status_id) fields.status_id = statusFor(data, fields.space_id as string, "todo");
      }
      if (entity === "commitment") fields.source_type = p.quote ? "quote" : "ai";
      ops.push({ op: "create", entity, id, fields });
    } else {
      const target = p.ref ? refs.resolve(p.ref) : undefined;
      if (!target) continue;
      if (p.op === "delete") ops.push({ op: "delete", entity, id: target.id });
      else {
        const fields = fix(entity, { ...p.fields }, undefined);
        if (entity === "task") {
          const t = data.tasks.find((x) => x.id === target.id);
          if (fields.space_id && t && t.space_id !== fields.space_id && !fields.status_id) fields.status_id = statusFor(data, fields.space_id as string, t.category);
          // A type the user chose is theirs: the AI may label what is automatic, never overrule a choice.
          if (t?.kind_source === "user") { delete fields.work_kind; delete fields.kind_source; }
          else if (typeof fields.work_kind === "string") fields.kind_source = "ai";
        }
        ops.push({ op: "update", entity, id: target.id, fields: { ...fields, _reason: p.reason || undefined } });
      }
    }
  }
  return ops;
}

export function actionLabel(id: string): string {
  return actionById(id)?.label ?? id;
}
