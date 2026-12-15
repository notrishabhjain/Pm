/** Row shapes of the pm_ tables. Kept by hand; the migrations are the source of truth. */

export type Priority = "P0" | "P1" | "P2" | "P3";
export type Category = "todo" | "doing" | "waiting" | "done" | "dropped";
export type Methodology = "scrum" | "kanban" | "scrumban" | "waterfall" | "custom";
export type Health = "green" | "amber" | "red";
export type ItemType = "epic" | "story" | "task" | "bug" | "spike" | "subtask";

interface Base {
  id: string;
  owner: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  row_version: number;
}

export interface Profile {
  owner: string;
  display_name: string | null;
  time_zone: string;
  week_start: number;
  working_hours: { start: string; end: string; days: number[] };
  quiet_hours: { enabled: boolean; start: string; end: string };
  focus_size: number;
  priority_labels: Record<Priority, string>;
  theme: "system" | "light" | "dark";
  clock24: boolean;
  closeout_time: string;
  notify: { in_app: boolean; push: boolean; email: boolean; before_due_min: number };
  tm_sync_paused: boolean;
  tm_paused_at: string | null;
  ai_redact: boolean;
  ai_log: boolean;
  ai_daily_cap_tokens: number;
  onboarded_at: string | null;
  row_version: number;
}

export interface Space extends Base {
  name: string;
  kind: "project" | "personal";
  methodology: Methodology;
  status: "idea" | "planned" | "active" | "on_hold" | "done" | "cancelled";
  health: Health;
  goal: string | null;
  start_date: string | null;
  target_date: string | null;
  rank: string;
  colour: string;
  icon: string | null;
  tm_sync: boolean;
  never_send_ai: boolean;
  archived_at: string | null;
}

export interface WorkflowStatus extends Base {
  space_id: string;
  name: string;
  category: Category;
  position: number;
  wip_limit: number | null;
}

export interface Person extends Base {
  name: string;
  organisation: string | null;
  role: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  importance: "key" | "normal";
}

export interface ProjectPerson extends Base {
  space_id: string;
  person_id: string;
  role: "sponsor" | "approver" | "contributor" | "informed";
  cadence_days: number | null;
  last_contact_at: string | null;
}

export interface Sprint extends Base {
  space_id: string;
  name: string;
  goal: string | null;
  start_on: string | null;
  end_on: string | null;
  capacity_points: number | null;
  status: "planned" | "active" | "closed";
  committed_points: number | null;
  completed_points: number | null;
  closed_at: string | null;
  retro: string | null;
}

export interface SprintSnapshot {
  sprint_id: string;
  day: string;
  remaining_points: number;
  done_points: number;
}

export interface Phase extends Base {
  space_id: string;
  name: string;
  position: number;
  start_on: string | null;
  end_on: string | null;
  entry_criteria: { text: string; done: boolean; mandatory?: boolean }[];
  exit_criteria: { text: string; done: boolean; mandatory?: boolean }[];
  gate_state: "open" | "passed" | "failed";
  override_note: string | null;
}

export type DeliverableStatus = "not_started" | "in_progress" | "in_review" | "delivered" | "accepted" | "rework" | "dropped";

export interface Deliverable extends Base {
  space_id: string;
  phase_id: string | null;
  name: string;
  type: "document" | "release" | "decision" | "report" | "milestone" | "other";
  status: DeliverableStatus;
  priority: Priority;
  start_on: string | null;
  due_at: string | null;
  owner_person_id: string | null;
  acceptance: string | null;
  reviewers: string | null;
  notes: string | null;
  link: string | null;
  version: number;
  progress_override: number | null;
  delivered_at: string | null;
  accepted_at: string | null;
  rank: string;
}

export interface Task extends Base {
  space_id: string | null;
  parent_task_id: string | null;
  item_type: ItemType;
  title: string;
  notes: string | null;
  status_id: string | null;
  category: Category;
  priority: Priority;
  due_at: string | null;
  due_has_time: boolean;
  start_at: string | null;
  reminder_at: string | null;
  estimate_min: number | null;
  story_points: number | null;
  rank: string;
  sprint_id: string | null;
  deliverable_id: string | null;
  phase_id: string | null;
  assignee_person_id: string | null;
  waiting_person_id: string | null;
  waiting_reason: string | null;
  chase_on: string | null;
  recurrence_rule: string | null;
  recurrence_spawned_id: string | null;
  tags: string[];
  area: string | null;
  planned_for: string | null;
  focus_on: string | null;
  focus_rank: string | null;
  source_type: "pm" | "taskmind" | "import" | "ai" | "note" | "recurrence";
  source_label: string | null;
  evidence: string | null;
  tm_recurrence: string | null;
  tm_matter_id: string | null;
  started_at: string | null;
  done_at: string | null;
  last_touched_at: string;
  reschedule_count: number;
  /** UI-only: a one-line reason shown under the title (suggestions) */
  reason_line?: string;
}

export type CommitmentStatus = "open" | "at_risk" | "kept" | "broken" | "renegotiated" | "cancelled";

export interface Commitment extends Base {
  space_id: string | null;
  direction: "owe" | "owed";
  person_id: string | null;
  what: string;
  due_at: string | null;
  status: CommitmentStatus;
  priority: Priority;
  slip_count: number;
  source_type: "manual" | "quote" | "meeting" | "link" | "ai" | "taskmind";
  source_quote: string | null;
  source_ref: string | null;
  notes: string | null;
  chase_on: string | null;
  closed_at: string | null;
}

export interface CommitmentChange {
  id: string;
  commitment_id: string;
  old_due: string | null;
  new_due: string | null;
  reason: string | null;
  requested_by: string | null;
  at: string;
}

export interface Link extends Base {
  from_type: string;
  from_id: string;
  to_type: string;
  to_id: string;
  kind: "relates" | "blocks" | "delivers";
}

export interface RaidItem extends Base {
  space_id: string;
  kind: "risk" | "issue" | "assumption";
  title: string;
  description: string | null;
  likelihood: number | null;
  impact: number | null;
  score: number;
  severity: "low" | "medium" | "high" | "critical" | null;
  owner_person_id: string | null;
  status: "open" | "mitigating" | "closed" | "occurred" | "resolved" | "validated" | "invalid";
  due_at: string | null;
  review_on: string | null;
  validate_by: string | null;
  mitigation: string | null;
}

export interface Decision extends Base {
  space_id: string | null;
  title: string;
  context: string | null;
  options: string | null;
  decider: string | null;
  decided_on: string | null;
  status: "proposed" | "decided" | "reversed";
  needed_by: string | null;
  source_quote: string | null;
}

export interface Note extends Base {
  space_id: string | null;
  kind: "meeting" | "general";
  title: string;
  agenda: string | null;
  body: string;
  held_at: string | null;
  attendee_ids: string[];
}

export interface StatusUpdate extends Base {
  space_id: string;
  week_of: string;
  health: Health;
  summary: string | null;
  next_steps: string | null;
  blockers: string | null;
  asks: string | null;
}

export interface InboxItem extends Base {
  text: string;
  source: "quick" | "share" | "email" | "import" | "taskmind" | "brain_dump" | "system";
  source_ref: string | null;
  captured_at: string;
  triaged_at: string | null;
  outcome: string | null;
}

export interface Review extends Base {
  kind: "daily" | "weekly";
  period_start: string;
  completed_at: string | null;
  notes: Record<string, unknown>;
}

export interface SavedView extends Base {
  name: string;
  entity: string;
  filters: TaskFilters;
  pinned: boolean;
  position: number;
}

export interface TaskFilters {
  space_ids?: string[];
  priorities?: Priority[];
  categories?: Category[];
  person_id?: string;
  tag?: string;
  due_from?: string;
  due_to?: string;
  text?: string;
  group_by?: "none" | "space" | "deliverable" | "due" | "person" | "status";
}

export interface ReportTemplate extends Base {
  name: string;
  scope: unknown;
  sections: string[];
  relative_period: string | null;
  options: Record<string, unknown>;
}

export interface NotificationRow {
  id: string;
  owner: string;
  kind: string;
  title: string;
  body: string | null;
  entity_type: string | null;
  entity_id: string | null;
  fire_at: string;
  read_at: string | null;
}

export interface HistoryRow {
  id: number;
  entity_type: string;
  entity_id: string;
  at: string;
  actor: "user" | "ai" | "import" | "rule" | "taskmind";
  changeset_id: string | null;
  action: string;
  changes: Record<string, unknown>;
}

export interface Changeset {
  id: string;
  source: string;
  actor: string;
  label: string | null;
  ops: Op[];
  created_at: string;
  undone_at: string | null;
}

export interface TmLink {
  id: string;
  pm_task_id: string;
  tm_task_id: string | null;
  state: "pending" | "linked" | "paused" | "unlinked";
  last_pm_edit_at: string | null;
  last_tm_updated_at: string | null;
  updated_at: string;
}

export interface TmMapping {
  id: string;
  kind: "matter" | "area";
  tm_value: string;
  tm_label: string | null;
  space_id: string | null;
  ignored: boolean;
}

export interface SyncLogRow {
  id: number;
  at: string;
  direction: "in" | "out";
  pm_task_id: string | null;
  tm_task_id: string | null;
  outcome: string;
  detail: string | null;
  lost_value: Record<string, unknown> | null;
  seen: boolean;
}

export interface AiProvider {
  id: string;
  kind: "openai_compatible" | "anthropic";
  base_url: string | null;
  model: string;
  key_last4: string | null;
  is_backup: boolean;
}

export interface AiCallLog {
  id: string;
  at: string;
  feature: string;
  provider: string | null;
  model: string | null;
  text_sent: string | null;
  raw_reply: string | null;
  tokens_in: number;
  tokens_out: number;
  ok: boolean;
  error: string | null;
}

/** Entities the one door (pm_apply_changeset) accepts. */
export type Entity =
  | "task" | "space" | "status" | "person" | "project_person" | "sprint" | "phase" | "deliverable"
  | "commitment" | "link" | "raid" | "decision" | "note" | "update" | "inbox" | "review"
  | "saved_view" | "report_template";

export type Op =
  | { op: "create"; entity: Entity; id?: string; fields: Record<string, unknown> }
  | { op: "update"; entity: Entity; id: string; fields: Record<string, unknown>; base_version?: number }
  | { op: "delete"; entity: Entity; id: string; base_version?: number }
  | { op: "restore"; entity: Entity; id: string };

export const ENTITY_TABLE: Record<Entity, string> = {
  task: "pm_task", space: "pm_space", status: "pm_workflow_status", person: "pm_person",
  project_person: "pm_project_person", sprint: "pm_sprint", phase: "pm_phase", deliverable: "pm_deliverable",
  commitment: "pm_commitment", link: "pm_link", raid: "pm_raid_item", decision: "pm_decision", note: "pm_note",
  update: "pm_status_update", inbox: "pm_inbox_item", review: "pm_review", saved_view: "pm_saved_view",
  report_template: "pm_report_template",
};

export const PRIORITIES: Priority[] = ["P0", "P1", "P2", "P3"];
export const CATEGORIES: Category[] = ["todo", "doing", "waiting", "done", "dropped"];
export const CATEGORY_LABEL: Record<Category, string> = {
  todo: "To do", doing: "Doing", waiting: "Waiting", done: "Done", dropped: "Dropped",
};
