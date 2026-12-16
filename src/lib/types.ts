/** Row shapes of the pm_ tables. Kept by hand; the migrations are the source of truth. */

export type Priority = "P0" | "P1" | "P2" | "P3";
export type Category = "todo" | "doing" | "waiting" | "done" | "dropped";
export type Methodology = "scrum" | "kanban" | "scrumban" | "waterfall" | "shapeup" | "custom";
export type Health = "green" | "amber" | "red";
export type ItemType = "epic" | "story" | "task" | "bug" | "spike" | "subtask";
/** What a task is, read from its words by the database (you can override it). */
export type WorkKind = "task" | "commitment" | "deliverable" | "followup";
export type Domain = "work" | "personal";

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
  /** FR-INT-2: the private token in your forward-to-inbox and Slack addresses */
  inbound_token?: string | null;
  inbound_senders?: string[];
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
  /** FR-PRI-4: weights for Today's suggestions; null uses the defaults */
  score_weights: Partial<Record<string, number>> | null;
  /** FR-NTF-2 */
  briefs: { morning: BriefSlot; evening: BriefSlot; weekly: BriefSlot & { day?: number } };
  /** FR-MTG-4 */
  meeting_prompts: { prep: boolean; agreed: boolean };
  /** FR-AI-9 */
  ai_background: { inbox_triage: boolean; commitment_scan: boolean; /** fill in details on new tasks; on unless false */ autofill?: boolean };
  row_version: number;
}

export interface BriefSlot { on: boolean; at?: string }

export interface Space extends Base {
  name: string;
  kind: "project" | "personal";
  /** Work or Personal, for projects and areas alike */
  domain: Domain;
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
  /** FR-MTH-10 retrospective board */
  retro_items: RetroItem[];
  review_notes: string | null;
  /** FR-MTH-11: a Shape Up cycle has a fixed end; cool-down follows it */
  kind: "sprint" | "cycle" | "cooldown";
}

export interface RetroItem { id: string; col: "well" | "improve" | "action"; text: string; task_id?: string | null }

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
  /** task, commitment, deliverable or follow-up; set from the words unless kind_source is "user" */
  work_kind: WorkKind;
  kind_source: "auto" | "ai" | "user";
  /** new from the phone and not decided yet (TaskMind inbox); decide it to take it off the list */
  tm_inbox?: boolean;
  /** set aside on purpose until it is planned or falls due */
  later_at?: string | null;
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
  source_type: "pm" | "taskmind" | "import" | "ai" | "note" | "recurrence" | "routine" | "template";
  source_label: string | null;
  evidence: string | null;
  /** when the AI last filled in this task's details */
  ai_enriched_at?: string | null;
  tm_recurrence: string | null;
  tm_matter_id: string | null;
  started_at: string | null;
  done_at: string | null;
  last_touched_at: string;
  reschedule_count: number;
  /** FR-SRC-3: custom field values keyed by field id */
  custom: Record<string, string | number | null>;
  /** FR-PLN-2: a time block for this task */
  block_start: string | null;
  block_min: number | null;
  routine_id: string | null;
  /** FR-MTH-11: the Shape Up bet or the key result this task moves */
  bet_id: string | null;
  key_result_id: string | null;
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
  /** FR-CMT-6: when you last nudged them */
  nudged_at: string | null;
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
  calendar_event_id: string | null;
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
  source: "quick" | "share" | "email" | "import" | "taskmind" | "brain_dump" | "system" | "slack" | "api";
  source_ref: string | null;
  /** FR-INT-2: a link back to the email or Slack message */
  source_url: string | null;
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
  /** which list: active, waiting, later, to confirm or done (see taskLists.ts) */
  list?: import("./taskLists").TaskListId;
  /** only these labels (task, commitment, deliverable, follow-up) */
  kinds?: WorkKind[];
  /** only spaces that are Work or Personal; tasks with no space count as both */
  domain?: Domain;
  person_id?: string;
  tag?: string;
  due_from?: string;
  due_to?: string;
  text?: string;
  group_by?: "none" | "space" | "deliverable" | "due" | "person" | "status" | `field:${string}`;
  /** FR-SRC-3: custom field filters keyed by field id */
  custom?: Record<string, string>;
}

export interface ReportTemplate extends Base {
  name: string;
  scope: unknown;
  sections: string[];
  relative_period: string | null;
  options: Record<string, unknown>;
  /** FR-RPT-12: prepare a draft on a schedule */
  schedule: ReportSchedule | null;
}

export interface ReportSchedule {
  on: boolean;
  freq: "weekly" | "monthly" | "daily";
  /** weekly: 0 Sunday .. 6 Saturday */
  day?: number;
  /** monthly: 1..28 */
  dom?: number;
  /** HH:MM, your time zone */
  at: string;
  /** a period preset, e.g. this_week */
  period: string;
}

export interface ReportDraft {
  id: string;
  owner: string;
  template_id: string;
  name: string;
  preset: string;
  as_of_day: string;
  content_md: string | null;
  built_at: string | null;
  reviewed_at: string | null;
  created_at: string;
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
  url: string | null;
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
  | "saved_view" | "report_template" | "custom_field" | "routine" | "deliverable_review" | "deliverable_version"
  | "weekly_plan" | "calendar_source" | "attachment" | "bet" | "objective" | "key_result";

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
  report_template: "pm_report_template", custom_field: "pm_custom_field", routine: "pm_routine",
  deliverable_review: "pm_deliverable_review", deliverable_version: "pm_deliverable_version",
  weekly_plan: "pm_weekly_plan", calendar_source: "pm_calendar_source", attachment: "pm_attachment",
  bet: "pm_bet", objective: "pm_objective", key_result: "pm_key_result",
};

export const PRIORITIES: Priority[] = ["P0", "P1", "P2", "P3"];
export const CATEGORIES: Category[] = ["todo", "doing", "waiting", "done", "dropped"];
export const KINDS: WorkKind[] = ["task", "commitment", "deliverable", "followup"];
export const KIND_LABEL: Record<WorkKind, string> = { task: "Task", commitment: "Commitment", deliverable: "Deliverable", followup: "Follow-up" };
export const KIND_PLURAL: Record<WorkKind, string> = { task: "Tasks", commitment: "Commitments", deliverable: "Deliverables", followup: "Follow-ups" };
export const CATEGORY_LABEL: Record<Category, string> = {
  todo: "To do", doing: "Doing", waiting: "Waiting", done: "Done", dropped: "Dropped",
};

// ---------------------------------------------------------------------------
// Release 2
// ---------------------------------------------------------------------------

export interface CustomField extends Base {
  space_id: string;
  name: string;
  kind: "text" | "select" | "date" | "number";
  options: string[];
  position: number;
}

export interface RoutineItem { title: string; offset_days?: number; priority?: Priority; estimate_min?: number | null; notes?: string }
export interface Routine extends Base {
  space_id: string | null;
  name: string;
  rule: string;
  next_on: string;
  items: RoutineItem[];
  active: boolean;
  last_run_on: string | null;
}

export interface DeliverableReview extends Base {
  deliverable_id: string;
  person_id: string;
  status: "pending" | "approved" | "changes";
  review_by: string | null;
  decided_on: string | null;
  note: string | null;
  commitment_id: string | null;
}

export interface DeliverableVersion extends Base {
  deliverable_id: string;
  version: number;
  note: string | null;
  link: string | null;
}

export interface WeeklyOutcome { text: string; task_id?: string | null; done?: boolean }
export interface WeeklyPlan extends Base {
  week_start: string;
  space_id: string | null;
  outcomes: WeeklyOutcome[];
}

export interface CalendarSource extends Base {
  name: string;
  ics_url: string;
  colour: string | null;
  last_synced_at: string | null;
  last_error: string | null;
}

export interface CalendarEvent extends Base {
  source_id: string;
  uid: string;
  title: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  location: string | null;
  attendees: string[];
  prep_prompt: boolean;
  agreed_prompt: boolean;
}

export interface Attachment extends Base {
  entity_type: string;
  entity_id: string;
  name: string;
  size_bytes: number;
  mime: string | null;
  path: string;
}

export interface AiSuggestion {
  id: string;
  owner: string;
  action: string;
  title: string;
  proposals: { op: "create" | "update" | "delete"; entity: string; ref?: string; fields: Record<string, unknown>; reason: string; quote?: string }[];
  dropped: { proposal: unknown; why: string }[];
  known_refs: Record<string, { entity: string; id: string }>;
  status: "pending" | "applied" | "dismissed";
  ai_call_id: string | null;
  created_at: string;
  decided_at: string | null;
}

/** A TaskMind maybe (review item), as pm_tm_maybes() returns it */
export interface TmMaybe {
  id: string;
  title: string;
  notes: string | null;
  due_at: string | null;
  priority: string;
  evidence: string | null;
  confidence: number | null;
  reasoning: string | null;
  source_type: string;
  source_label: string | null;
  occurred_at: string;
}

// ---------------------------------------------------------------------------
// Release 3
// ---------------------------------------------------------------------------

/** FR-MTH-11: a shaped pitch, and once bet on, the work of one cycle */
export interface Bet extends Base {
  space_id: string;
  cycle_id: string | null;
  title: string;
  problem: string | null;
  solution: string | null;
  rabbit_holes: string | null;
  no_gos: string | null;
  appetite_weeks: number;
  status: "shaped" | "bet" | "building" | "shipped" | "dropped";
  /** 0-50 figuring it out, 50-100 making it happen */
  hill: number;
  rank: string;
  breaker_note: string | null;
}

export interface Objective extends Base {
  space_id: string | null;
  title: string;
  why: string | null;
  period_start: string;
  period_end: string;
  status: "draft" | "active" | "closed";
  score: number | null;
  rank: string;
}

export interface KeyResult extends Base {
  objective_id: string;
  title: string;
  measure: "tasks" | "number";
  start_value: number;
  target_value: number | null;
  current_value: number | null;
  unit: string | null;
  rank: string;
}

export interface LinkPreview {
  url: string;
  provider: "github" | "linear" | "jira" | "gdocs" | "web";
  ok: boolean;
  title?: string;
  state?: string;
  detail?: string;
  error?: string;
}

export interface IntegrationRow {
  owner: string;
  kind: "github" | "linear" | "jira" | "slack";
  config: Record<string, string>;
  secret_last4: string | null;
  updated_at: string;
}

export interface ApiToken {
  id: string;
  name: string;
  prefix: string;
  scopes: ("read" | "write")[];
  expires_at: string | null;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

export interface Webhook {
  id: string;
  name: string;
  url: string;
  events: string[];
  active: boolean;
  failures: number;
  last_status: number | null;
  last_error: string | null;
  last_sent_at: string | null;
  created_at: string;
}

export interface WebhookDelivery {
  id: number;
  webhook_id: string;
  event: string;
  state: "pending" | "sending" | "sent" | "failed";
  attempts: number;
  status_code: number | null;
  error: string | null;
  created_at: string;
  sent_at: string | null;
}
