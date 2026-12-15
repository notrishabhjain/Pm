import { addDays, formatDate, todayIn, toZoned, DEFAULT_TZ } from "../dates";
import { deliverableProgress } from "../health";
import type {
  Commitment, Decision, Deliverable, Person, RaidItem, Space, Sprint, StatusUpdate, Task, WorkflowStatus,
} from "../types";
import { previousPeriod, type Period } from "./periods";

/**
 * Report builder (FR-RPT-1..7, FR-RPT-10). Runs in the browser over data
 * already loaded; nothing is sent anywhere (FR-RPT-5).
 */

export type ScopeKind = "project" | "projects" | "all_projects" | "my_tasks" | "space" | "person" | "sprint";
export interface Scope { kind: ScopeKind; ids: string[] }

export type SectionId =
  | "summary" | "completed" | "in_progress" | "upcoming" | "overdue" | "commitments" | "deliverables"
  | "sprints" | "risks" | "decisions" | "updates" | "by_space" | "compare" | "narrative";

export const SECTION_LABEL: Record<SectionId, string> = {
  summary: "Summary counts", completed: "Completed work", in_progress: "In progress", upcoming: "Upcoming (next 14 days)",
  overdue: "Overdue", commitments: "Commitments", deliverables: "Deliverables and sign-offs", sprints: "Sprint outcomes",
  risks: "Risks and issues", decisions: "Decisions", updates: "Project updates", by_space: "By space",
  compare: "Compared with the previous period", narrative: "Narrative (AI)",
};

export const TEMPLATES: Record<"project_status" | "my_tasks", { name: string; scope: ScopeKind; sections: SectionId[] }> = {
  project_status: {
    name: "Project status",
    scope: "project",
    sections: ["summary", "updates", "deliverables", "completed", "upcoming", "overdue", "risks", "decisions", "commitments", "sprints"],
  },
  my_tasks: {
    name: "My tasks summary",
    scope: "my_tasks",
    sections: ["summary", "completed", "in_progress", "overdue", "upcoming", "commitments", "by_space", "compare"],
  },
};

export interface ReportData {
  spaces: Space[];
  statuses: WorkflowStatus[];
  tasks: Task[];
  commitments: Commitment[];
  deliverables: Deliverable[];
  sprints: Sprint[];
  risks: RaidItem[];
  decisions: Decision[];
  updates: StatusUpdate[];
  people: Person[];
}

export type Cell = string | number;
export interface Section {
  id: SectionId;
  title: string;
  kind: "stats" | "table" | "text";
  stats?: { label: string; value: Cell }[];
  columns?: string[];
  rows?: Cell[][];
  text?: string;
  empty?: string;
}

export interface Report {
  title: string;
  subtitle: string;
  generatedAt: string;
  period: Period;
  sections: Section[];
}

export interface BuildOptions {
  title?: string;
  scope: Scope;
  period: Period;
  sections: SectionId[];
  tz?: string;
  now?: Date;
  narrative?: string;
}

const inRange = (iso: string | null | undefined, p: Period, tz: string) => {
  if (!iso) return false;
  const d = toZoned(iso, tz).date;
  return d >= p.from && d <= p.to;
};
const dateIn = (d: string | null | undefined, p: Period) => !!d && d.slice(0, 10) >= p.from && d.slice(0, 10) <= p.to;

export function scopeFilter(scope: Scope, data: ReportData): {
  spaceOk: (id: string | null) => boolean;
  personOk: (ids: (string | null)[]) => boolean;
  sprintOk: (t: Task) => boolean;
  label: string;
} {
  const projects = data.spaces.filter((s) => s.kind === "project" && !s.deleted_at);
  const name = (id: string) => data.spaces.find((s) => s.id === id)?.name ?? "?";
  switch (scope.kind) {
    case "project":
    case "space":
    case "projects": {
      const ids = new Set(scope.ids);
      return { spaceOk: (id) => !!id && ids.has(id), personOk: () => true, sprintOk: () => true, label: scope.ids.map(name).join(", ") };
    }
    case "all_projects": {
      const ids = new Set(projects.map((p) => p.id));
      return { spaceOk: (id) => !!id && ids.has(id), personOk: () => true, sprintOk: () => true, label: "All projects" };
    }
    case "person": {
      const pid = scope.ids[0];
      return {
        spaceOk: () => true,
        personOk: (ids) => ids.includes(pid),
        sprintOk: () => true,
        label: data.people.find((p) => p.id === pid)?.name ?? "Person",
      };
    }
    case "sprint": {
      const sp = data.sprints.find((s) => s.id === scope.ids[0]);
      return {
        spaceOk: (id) => !!sp && id === sp.space_id,
        personOk: () => true,
        sprintOk: (t) => !!sp && t.sprint_id === sp.id,
        label: sp ? `${name(sp.space_id)}: ${sp.name}` : "Sprint",
      };
    }
    case "my_tasks":
    default:
      return { spaceOk: () => true, personOk: () => true, sprintOk: () => true, label: "My tasks" };
  }
}

export function buildReport(data: ReportData, opts: BuildOptions): Report {
  const tz = opts.tz ?? DEFAULT_TZ;
  const now = opts.now ?? new Date();
  const today = todayIn(tz, now);
  const p = opts.period;
  const f = scopeFilter(opts.scope, data);
  const spaceName = (id: string | null) => (id ? data.spaces.find((s) => s.id === id)?.name ?? "" : "Inbox");
  const personName = (id: string | null) => (id ? data.people.find((x) => x.id === id)?.name ?? "" : "");
  const statusName = (t: Task) => data.statuses.find((s) => s.id === t.status_id)?.name ?? t.category;
  const due = (iso: string | null) => (iso ? formatDate(toZoned(iso, tz).date) : "");

  const tasks = data.tasks.filter((t) => !t.deleted_at && f.spaceOk(t.space_id) && f.sprintOk(t)
    && f.personOk([t.assignee_person_id, t.waiting_person_id]) && t.item_type !== "epic");
  const commitments = data.commitments.filter((c) => !c.deleted_at && (opts.scope.kind === "sprint" ? false : f.spaceOk(c.space_id) || (opts.scope.kind === "person" && f.personOk([c.person_id])))
    && f.personOk([c.person_id]));
  const deliverables = data.deliverables.filter((d) => !d.deleted_at && f.spaceOk(d.space_id) && f.personOk([d.owner_person_id]));
  const risks = data.risks.filter((r) => !r.deleted_at && f.spaceOk(r.space_id));
  const decisions = data.decisions.filter((d) => !d.deleted_at && f.spaceOk(d.space_id));
  const updates = data.updates.filter((u) => !u.deleted_at && f.spaceOk(u.space_id));
  const sprints = data.sprints.filter((s) => !s.deleted_at && f.spaceOk(s.space_id) && (opts.scope.kind !== "sprint" || s.id === opts.scope.ids[0]));

  const isOpen = (t: Task) => t.category === "todo" || t.category === "doing" || t.category === "waiting";
  const overdueTask = (t: Task) => isOpen(t) && !!t.due_at && toZoned(t.due_at, tz).date < today;
  const completed = tasks.filter((t) => t.category === "done" && inRange(t.done_at, p, tz));
  const created = tasks.filter((t) => inRange(t.created_at, p, tz));
  const open = tasks.filter(isOpen);
  const overdue = open.filter(overdueTask);
  const horizon = addDays(today, 14);
  const upcoming = open.filter((t) => t.due_at && toZoned(t.due_at, tz).date >= today && toZoned(t.due_at, tz).date <= horizon);
  const cKept = commitments.filter((c) => c.status === "kept" && inRange(c.closed_at, p, tz));
  const cBroken = commitments.filter((c) => c.status === "broken" && inRange(c.closed_at, p, tz));
  const cOpen = commitments.filter((c) => ["open", "at_risk", "renegotiated"].includes(c.status));
  const delivered = deliverables.filter((d) => inRange(d.delivered_at, p, tz));
  const onTime = completed.filter((t) => t.due_at && t.done_at && new Date(t.done_at) <= new Date(t.due_at)).length;
  const withDue = completed.filter((t) => t.due_at).length;

  const sections: Section[] = [];
  for (const id of opts.sections) {
    switch (id) {
      case "summary":
        sections.push({
          id, title: SECTION_LABEL[id], kind: "stats",
          stats: [
            { label: "Completed", value: completed.length },
            { label: "Created", value: created.length },
            { label: "Open now", value: open.length },
            { label: "Overdue now", value: overdue.length },
            { label: "On time", value: withDue ? `${Math.round((100 * onTime) / withDue)}%` : "n/a" },
            { label: "Commitments kept", value: cKept.length },
            { label: "Commitments broken", value: cBroken.length },
            { label: "Commitments open", value: cOpen.length },
            { label: "Deliverables delivered", value: delivered.length },
            { label: "Story points done", value: completed.reduce((s, t) => s + Number(t.story_points ?? 0), 0) },
          ],
        });
        break;
      case "completed":
        sections.push({
          id, title: SECTION_LABEL[id], kind: "table", empty: "Nothing completed in this period.",
          columns: ["Task", "Space", "Done", "Priority", "Points"],
          rows: completed.sort((a, b) => (a.done_at! < b.done_at! ? -1 : 1)).map((t) => [t.title, spaceName(t.space_id), due(t.done_at), t.priority, t.story_points ?? ""]),
        });
        break;
      case "in_progress":
        sections.push({
          id, title: SECTION_LABEL[id], kind: "table", empty: "Nothing in progress.",
          columns: ["Task", "Space", "Status", "Due", "Waiting on"],
          rows: open.filter((t) => t.category !== "todo").map((t) => [t.title, spaceName(t.space_id), statusName(t), due(t.due_at), t.category === "waiting" ? personName(t.waiting_person_id) || t.waiting_reason || "" : ""]),
        });
        break;
      case "upcoming":
        sections.push({
          id, title: SECTION_LABEL[id], kind: "table", empty: "Nothing due in the next 14 days.",
          columns: ["Task", "Space", "Due", "Priority"],
          rows: upcoming.sort((a, b) => a.due_at!.localeCompare(b.due_at!)).map((t) => [t.title, spaceName(t.space_id), due(t.due_at), t.priority]),
        });
        break;
      case "overdue":
        sections.push({
          id, title: SECTION_LABEL[id], kind: "table", empty: "Nothing overdue.",
          columns: ["Task", "Space", "Was due", "Priority"],
          rows: overdue.sort((a, b) => a.due_at!.localeCompare(b.due_at!)).map((t) => [t.title, spaceName(t.space_id), due(t.due_at), t.priority]),
        });
        break;
      case "commitments": {
        const rel = commitments.filter((c) => cOpen.includes(c) || inRange(c.closed_at, p, tz) || inRange(c.created_at, p, tz));
        sections.push({
          id, title: SECTION_LABEL[id], kind: "table", empty: "No commitments in this period.",
          columns: ["Commitment", "Direction", "Person", "Due", "Status", "Slips"],
          rows: rel.map((c) => [c.what, c.direction === "owe" ? "I owe" : "Owed to me", personName(c.person_id), due(c.due_at), c.status.replace("_", " "), c.slip_count]),
        });
        break;
      }
      case "deliverables":
        sections.push({
          id, title: SECTION_LABEL[id], kind: "table", empty: "No deliverables.",
          columns: ["Deliverable", "Space", "Status", "Due", "Progress", "Delivered"],
          rows: deliverables
            .filter((d) => !["accepted", "dropped"].includes(d.status) || inRange(d.accepted_at, p, tz) || inRange(d.delivered_at, p, tz))
            .map((d) => [d.name, spaceName(d.space_id), d.status.replace("_", " "), due(d.due_at),
              `${deliverableProgress(d, data.tasks.filter((t) => t.deliverable_id === d.id))}%`, due(d.delivered_at)]),
        });
        break;
      case "sprints":
        sections.push({
          id, title: SECTION_LABEL[id], kind: "table", empty: "No sprints in this period.",
          columns: ["Sprint", "Space", "Dates", "Committed", "Completed", "Goal"],
          rows: sprints
            .filter((s) => (s.start_on && s.start_on <= p.to) && (!s.end_on || s.end_on >= p.from))
            .map((s) => {
              const its = data.tasks.filter((t) => !t.deleted_at && t.sprint_id === s.id);
              const done = its.filter((t) => t.category === "done").reduce((a, t) => a + Number(t.story_points ?? 0), 0);
              const committed = s.committed_points ?? its.reduce((a, t) => a + Number(t.story_points ?? 0), 0);
              return [s.name, spaceName(s.space_id), `${formatDate(s.start_on)} to ${formatDate(s.end_on)}`, committed, s.completed_points ?? done, s.goal ?? ""];
            }),
        });
        break;
      case "risks":
        sections.push({
          id, title: SECTION_LABEL[id], kind: "table", empty: "No open risks or issues.",
          columns: ["Kind", "Title", "Space", "Score/Severity", "Status", "Mitigation"],
          rows: risks
            .filter((r) => ["open", "mitigating", "occurred"].includes(r.status) || inRange(r.updated_at, p, tz))
            .sort((a, b) => b.score - a.score)
            .map((r) => [r.kind, r.title, spaceName(r.space_id), r.kind === "risk" ? r.score : r.severity ?? "", r.status, r.mitigation ?? ""]),
        });
        break;
      case "decisions":
        sections.push({
          id, title: SECTION_LABEL[id], kind: "table", empty: "No decisions in this period.",
          columns: ["Decision", "Space", "Status", "Decider", "Date"],
          rows: decisions
            .filter((d) => dateIn(d.decided_on, p) || inRange(d.created_at, p, tz) || (d.status === "proposed"))
            .map((d) => [d.title, spaceName(d.space_id), d.status, d.decider ?? "", d.decided_on ? formatDate(d.decided_on) : d.needed_by ? `needed by ${formatDate(d.needed_by)}` : ""]),
        });
        break;
      case "updates": {
        const us = updates.filter((u) => dateIn(u.week_of, p)).sort((a, b) => b.week_of.localeCompare(a.week_of));
        sections.push({
          id, title: SECTION_LABEL[id], kind: "text", empty: "No project updates in this period.",
          text: us.map((u) => [
            `**${spaceName(u.space_id)}, week of ${formatDate(u.week_of)}: ${u.health.toUpperCase()}**`,
            u.summary ? u.summary : "",
            u.next_steps ? `Next steps: ${u.next_steps}` : "",
            u.blockers ? `Blockers: ${u.blockers}` : "",
            u.asks ? `Asks: ${u.asks}` : "",
          ].filter(Boolean).join("\n")).join("\n\n"),
        });
        break;
      }
      case "by_space": {
        const ids = Array.from(new Set(tasks.map((t) => t.space_id)));
        sections.push({
          id, title: SECTION_LABEL[id], kind: "table", empty: "No tasks.",
          columns: ["Space", "Completed", "Open", "Overdue"],
          rows: ids.map((sid) => [spaceName(sid), completed.filter((t) => t.space_id === sid).length, open.filter((t) => t.space_id === sid).length, overdue.filter((t) => t.space_id === sid).length])
            .sort((a, b) => Number(b[1]) - Number(a[1])),
        });
        break;
      }
      case "compare": {
        const prev = previousPeriod(p);
        const pc = tasks.filter((t) => t.category === "done" && inRange(t.done_at, prev, tz)).length;
        const pk = commitments.filter((c) => c.status === "kept" && inRange(c.closed_at, prev, tz)).length;
        const pb = commitments.filter((c) => c.status === "broken" && inRange(c.closed_at, prev, tz)).length;
        const pcr = tasks.filter((t) => inRange(t.created_at, prev, tz)).length;
        const delta = (a: number, b: number) => (a === b ? "same" : a > b ? `+${a - b}` : `${a - b}`);
        sections.push({
          id, title: SECTION_LABEL[id], kind: "table",
          columns: ["Measure", "This period", `Previous (${formatDate(prev.from)} to ${formatDate(prev.to)})`, "Change"],
          rows: [
            ["Completed", completed.length, pc, delta(completed.length, pc)],
            ["Created", created.length, pcr, delta(created.length, pcr)],
            ["Commitments kept", cKept.length, pk, delta(cKept.length, pk)],
            ["Commitments broken", cBroken.length, pb, delta(cBroken.length, pb)],
          ],
        });
        break;
      }
      case "narrative":
        sections.push({ id, title: SECTION_LABEL[id], kind: "text", text: opts.narrative ?? "", empty: "Ask AI to write the narrative, or type it in." });
        break;
    }
  }

  return {
    title: opts.title ?? `${f.label}: report`,
    subtitle: `${p.label} (${formatDate(p.from)} to ${formatDate(p.to)})`,
    generatedAt: now.toISOString(),
    period: p,
    sections,
  };
}
