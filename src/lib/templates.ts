import { addDays, dueToIso, formatDate, toZoned, DEFAULT_TZ } from "./dates";
import type { Commitment, Op, Person, Priority, RoutineItem } from "./types";

/** FR-MTG-3: headings plus an action section; inserted, never replacing what is there. */
export const MEETING_TEMPLATES: Record<string, { agenda: string; body: string }> = {
  "1:1": {
    agenda: "- How are things?\n- Progress since last time\n- Blockers\n- Growth and feedback",
    body: "## Updates\n- \n\n## Blockers\n- \n\n## Feedback\n- \n\n## Actions\n- ",
  },
  "Stand-up": {
    agenda: "- Done since last\n- Doing today\n- Blocked",
    body: "## Done\n- \n\n## Doing\n- \n\n## Blocked\n- \n\n## Actions\n- ",
  },
  "Steering committee": {
    agenda: "- Status and health\n- Milestones and deliverables\n- Top risks and issues\n- Decisions needed",
    body: "## Status\n- \n\n## Risks and issues\n- \n\n## Decisions\n- Decided: \n\n## Actions\n- ",
  },
  Retro: {
    agenda: "- What went well\n- What didn't\n- What we'll try next",
    body: "## Went well\n- \n\n## Didn't go well\n- \n\n## Try next\n- \n\n## Actions\n- ",
  },
};

// ---------------------------------------------------------------------------
// FR-SPC-5: space templates. Applying one with a start date creates its items
// with dates offset from that date; everything stays editable afterwards.
// ---------------------------------------------------------------------------

export interface SpaceTemplate {
  id: string;
  name: string;
  about: string;
  deliverables: { name: string; type?: string; due: number; start?: number }[];
  tasks: { title: string; due?: number; priority?: Priority; deliverable?: number; estimate_min?: number }[];
  routines: { name: string; rule: string; first: number; items: RoutineItem[] }[];
}

export const SPACE_TEMPLATES: SpaceTemplate[] = [
  {
    id: "product_launch", name: "Product launch", about: "From PRD to launch review in about ten weeks.",
    deliverables: [
      { name: "PRD", type: "document", start: 0, due: 10 },
      { name: "Design sign-off", type: "decision", start: 10, due: 21 },
      { name: "Beta release", type: "release", start: 21, due: 49 },
      { name: "Go-to-market plan", type: "document", start: 35, due: 56 },
      { name: "Launch", type: "milestone", due: 63 },
      { name: "Launch review", type: "report", start: 63, due: 70 },
    ],
    tasks: [
      { title: "Write the problem statement and goals", due: 3, priority: "P1", deliverable: 0, estimate_min: 90 },
      { title: "Agree success metrics", due: 5, priority: "P1", deliverable: 0, estimate_min: 60 },
      { title: "Review PRD with engineering", due: 9, deliverable: 0, estimate_min: 60 },
      { title: "Plan beta cohort and feedback channel", due: 40, deliverable: 2, estimate_min: 60 },
      { title: "Draft launch announcement", due: 55, deliverable: 3, estimate_min: 90 },
      { title: "Launch-day checklist and owners", due: 60, priority: "P1", deliverable: 4, estimate_min: 45 },
    ],
    routines: [
      { name: "Weekly launch status", rule: "WEEKLY", first: 4, items: [{ title: "Collect updates from leads" }, { title: "Send launch status", offset_days: 0, priority: "P1" }] },
    ],
  },
  {
    id: "discovery", name: "Discovery", about: "Four weeks of research ending in a decision.",
    deliverables: [
      { name: "Research plan", type: "document", start: 0, due: 4 },
      { name: "Interview synthesis", type: "report", start: 5, due: 21 },
      { name: "Go / no-go decision", type: "decision", due: 28 },
    ],
    tasks: [
      { title: "List assumptions to test", due: 2, priority: "P1", deliverable: 0, estimate_min: 45 },
      { title: "Recruit interviewees", due: 6, deliverable: 1, estimate_min: 60 },
      { title: "Run interviews", due: 17, deliverable: 1, estimate_min: 300 },
      { title: "Write up findings", due: 21, priority: "P1", deliverable: 1, estimate_min: 120 },
      { title: "Prepare decision memo", due: 26, priority: "P1", deliverable: 2, estimate_min: 90 },
    ],
    routines: [],
  },
  {
    id: "monthly_reporting", name: "Monthly reporting", about: "A recurring status pack and planning prep.",
    deliverables: [],
    tasks: [],
    routines: [
      { name: "Monthly status pack", rule: "MONTHLY", first: 0, items: [
        { title: "Pull metrics" }, { title: "Draft status pack", offset_days: 1 }, { title: "Send status pack", offset_days: 2, priority: "P1" }] },
      { name: "Quarterly planning prep", rule: "CUSTOM:3M", first: 0, items: [
        { title: "Review last quarter's outcomes" }, { title: "Draft next quarter's goals", offset_days: 3, priority: "P1" }] },
    ],
  },
];

/** The ops that apply a template to a space, dated from `start` (YYYY-MM-DD). */
export function templateOps(
  tpl: SpaceTemplate, spaceId: string, start: string, tz: string = DEFAULT_TZ,
  statusFor: (category: "todo") => string | null = () => null, newId: () => string = () => crypto.randomUUID(),
): Op[] {
  const dIds = tpl.deliverables.map(() => newId());
  const ops: Op[] = [];
  tpl.deliverables.forEach((d, i) => ops.push({ op: "create", entity: "deliverable", id: dIds[i], fields: {
    space_id: spaceId, name: d.name, type: d.type ?? "document", rank: `a${String(i).padStart(2, "0")}1`,
    start_on: d.start == null ? null : addDays(start, d.start), due_at: dueToIso(addDays(start, d.due), null, tz).due_at,
  } }));
  tpl.tasks.forEach((t, i) => ops.push({ op: "create", entity: "task", id: newId(), fields: {
    space_id: spaceId, title: t.title, priority: t.priority ?? "P2", status_id: statusFor("todo"), source_type: "template",
    source_label: tpl.name, estimate_min: t.estimate_min ?? null, rank: `a${String(i).padStart(2, "0")}1`,
    deliverable_id: t.deliverable == null ? null : dIds[t.deliverable],
    ...(t.due == null ? {} : dueToIso(addDays(start, t.due), null, tz)),
  } }));
  tpl.routines.forEach((r) => ops.push({ op: "create", entity: "routine", id: newId(), fields: {
    space_id: spaceId, name: r.name, rule: r.rule, next_on: addDays(start, r.first), items: r.items, active: true,
  } }));
  return ops;
}

// ---------------------------------------------------------------------------
// FR-CMT-6: nudge drafts. Copied, never sent.
// ---------------------------------------------------------------------------
export type NudgeTone = "friendly" | "firm";

export function nudgeDraft(c: Pick<Commitment, "what" | "due_at">, person: Pick<Person, "name"> | null, tone: NudgeTone, tz: string = DEFAULT_TZ, now = new Date()): string {
  const first = person?.name.split(/\s+/)[0] ?? "there";
  const due = c.due_at ? formatDate(toZoned(c.due_at, tz).date) : null;
  const late = c.due_at ? new Date(c.due_at).getTime() < now.getTime() : false;
  if (tone === "friendly") {
    return `Hi ${first}, a quick check on ${c.what}${due ? ` (${late ? "it was due" : "due"} ${due})` : ""}. How is it going? Let me know if anything is blocking it.`;
  }
  return `Hi ${first}, I need ${c.what}${due ? ` - it ${late ? "was due" : "is due"} ${due}` : ""}. Can you confirm when I'll have it? If the date has to move, tell me the new one today so I can plan around it.`;
}
