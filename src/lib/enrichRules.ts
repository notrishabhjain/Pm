import type { Task } from "./types";

/**
 * What the AI may fill in on its own (the "Fill in details" action).
 *
 * The rule is simple and strict: it fills blanks and labels what was automatic.
 * It never rewrites a title, never overwrites notes you wrote, never overrules a
 * type, priority, date, area or person you set. Everything it does is one
 * change you can undo.
 */

const OPEN = ["todo", "doing", "waiting"];

/** A task worth asking about: open, not asked before, and with nothing written about it yet. */
export function isThin(t: Task): boolean {
  return !t.deleted_at && !t.ai_enriched_at && OPEN.includes(t.category) && !(t.notes ?? "").trim() && t.item_type !== "epic";
}

/** The part of a proposed update that this task can take. An empty result means nothing to apply. */
export function onlyBlanks(t: Task, fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const has = (k: string) => fields[k] !== undefined && fields[k] !== null && fields[k] !== "";
  if (has("notes") && !(t.notes ?? "").trim()) out.notes = String(fields.notes).trim();
  if (has("work_kind") && t.kind_source !== "user" && fields.work_kind !== t.work_kind) { out.work_kind = fields.work_kind; out.kind_source = "ai"; }
  // P2 is what a task gets when nobody chose; anything else was a choice.
  if (has("priority") && t.priority === "P2" && fields.priority !== "P2") out.priority = fields.priority;
  if (has("due_at") && !t.due_at) { out.due_at = fields.due_at; if ("due_has_time" in fields) out.due_has_time = fields.due_has_time; }
  if (has("space_id") && !t.space_id) { out.space_id = fields.space_id; if (has("status_id")) out.status_id = fields.status_id; }
  if (has("assignee_person_id") && !t.assignee_person_id) out.assignee_person_id = fields.assignee_person_id;
  if (has("waiting_person_id") && !t.waiting_person_id) out.waiting_person_id = fields.waiting_person_id;
  if (Array.isArray(fields.tags) && fields.tags.length && !t.tags.length) out.tags = fields.tags.slice(0, 3).map((x) => String(x).toLowerCase().trim()).filter(Boolean);
  if (typeof fields.estimate_min === "number" && fields.estimate_min > 0 && t.estimate_min == null) out.estimate_min = Math.round(fields.estimate_min);
  return out;
}

const LABEL: Record<string, string> = {
  notes: "description", work_kind: "type", priority: "priority", due_at: "due date", space_id: "area",
  assignee_person_id: "person", waiting_person_id: "person", tags: "tags", estimate_min: "estimate",
};

/** "description, type and priority" for a toast. */
export function describeFilled(fieldNames: string[]): string {
  const names = [...new Set(fieldNames.map((k) => LABEL[k]).filter(Boolean))];
  if (!names.length) return "nothing new";
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
